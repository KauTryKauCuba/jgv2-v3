import { jobseekerProfile, member, user } from "@jobgiga-app/db/schema/auth";
import { conversation, conversationParticipant } from "@jobgiga-app/db/schema/chat";
import { EMAIL_STATUS, emailOutbox } from "@jobgiga-app/db/schema/email";
import { emailBlast, emailBlastRecipient, preRegister } from "@jobgiga-app/db/schema/pre-register";
import { and, asc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import type { NotificationParams } from "../../shared/notifications";
import { type EmailConfig, type EmailLanguage, toEmailLanguage } from "./config";
import { renderOutboxEmail } from "./kinds";
import { renderBlastEmail } from "./layout";
import { sendEmail } from "./send";

// The email outbox (schema/email.ts). Anything that has the database can
// queue an email; flushOutbox sends what's due — straight after the request
// that queued it (apps/server app.ts), and on the scheduled run, which also
// retries failures and sends the delayed chat reminders.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export type QueuedEmail = {
	userId?: string | null;
	toEmail?: string | null;
	kind: string;
	params?: NotificationParams | null;
	link?: string | null;
	language?: EmailLanguage | null;
	notificationId?: string | null;
	/** Wait this many minutes before sending. */
	delayMinutes?: number;
};

const MAX_ATTEMPTS = 3;
const RETRY_MINUTES = 10;
// ~13 values a row; D1 allows 100 per statement, so one row per statement, in batches.
const ROWS_PER_BATCH = 50;

/** SQLite's datetime('now') format (UTC), so text comparisons line up. */
export const sqliteTime = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 19);

// Set when something is queued, so the server knows to flush after the
// request (a hint only — the flush reads the table either way).
let queuedSinceFlush = false;
export const outboxHasNew = () => queuedSinceFlush;

/** Queues emails. Never throws: an email failing must not fail the action. */
export async function queueEmails(db: AnyDb, emails: QueuedEmail[]) {
	const rows = emails.filter((e) => e.userId || e.toEmail);
	if (rows.length === 0) return;
	try {
		const now = Date.now();
		const inserts = rows.map((e) =>
			db.insert(emailOutbox).values({
				id: crypto.randomUUID(),
				userId: e.userId ?? null,
				toEmail: e.toEmail ?? null,
				kind: e.kind,
				params: e.params ?? {},
				link: e.link ?? null,
				language: e.language ?? null,
				notificationId: e.notificationId ?? null,
				sendAfter: sqliteTime(now + (e.delayMinutes ?? 0) * 60_000),
			}),
		);
		for (let i = 0; i < inserts.length; i += ROWS_PER_BATCH) await db.batch(inserts.slice(i, i + ROWS_PER_BATCH));
		queuedSinceFlush = true;
	} catch (err) {
		console.error("[email] couldn't queue", err);
	}
}

/** The platform admins (v1's admin-email.ts: everyone with the admin role). */
export async function queueAdminEmail(db: AnyDb, kind: string, params: NotificationParams, link: string) {
	try {
		const admins = (await db
			.select({ id: user.id })
			.from(user)
			.where(and(eq(user.role, "admin"), sql`${user.deletedAt} is null`))) as { id: string }[];
		await queueEmails(
			db,
			admins.map((a) => ({ userId: a.id, kind, params, link })),
		);
	} catch (err) {
		console.error("[email] couldn't queue admin email", kind, err);
	}
}

type Row = typeof emailOutbox.$inferSelect;

/** An email blast to the pre-registration list (params: blastId, recipientId). */
export const BLAST_KIND = "blast";

/** One person's copy of a blast; null once they've unsubscribed (or it's gone). */
async function renderBlast(db: AnyDb, config: EmailConfig, row: Row) {
	const [found] = (await db
		.select({ subject: emailBlast.subject, content: emailBlast.content, unsubscribed: preRegister.unsubscribed })
		.from(emailBlast)
		.innerJoin(preRegister, eq(preRegister.id, String(row.params?.recipientId ?? "")))
		.where(eq(emailBlast.id, String(row.params?.blastId ?? "")))
		.limit(1)) as { subject: string; content: string; unsubscribed: boolean }[];
	if (!found || found.unsubscribed) return null;
	const unsubscribeUrl = `${config.webOrigin}${row.link ?? "/unsubscribe"}`;
	return {
		...renderBlastEmail({ subject: found.subject, contentHtml: found.content, unsubscribeUrl }),
		from: config.blastFrom,
		// Gmail and Yahoo's own "Unsubscribe" button posts to the API (RFC 8058).
		headers: (config.apiOrigin
			? {
					"List-Unsubscribe": `<${config.apiOrigin}${row.link ?? "/unsubscribe"}>`,
					"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
				}
			: { "List-Unsubscribe": `<${unsubscribeUrl}>` }) as Record<string, string>,
	};
}

/** Still worth sending? A chat reminder isn't once its message has been read. */
async function stillRelevant(db: AnyDb, row: Row): Promise<boolean> {
	const conversationId = Number(row.params?.conversationId);
	if (!row.kind.startsWith("chat_message_") || !row.userId || !conversationId) return true;
	const [seat] = (await db
		.select({ lastRead: conversationParticipant.lastReadMessageId, lastMessage: conversation.lastMessageId })
		.from(conversationParticipant)
		.innerJoin(conversation, eq(conversation.id, conversationParticipant.conversationId))
		.where(and(eq(conversationParticipant.conversationId, conversationId), eq(conversationParticipant.userId, row.userId)))
		.limit(1)) as { lastRead: number | null; lastMessage: number | null }[];
	if (!seat) return false;
	const messageId = Number(row.params?.messageId) || (seat.lastMessage ?? 0);
	return (seat.lastRead ?? 0) < messageId;
}

/**
 * Sends the emails that are due (oldest first, up to `limit`). Each row is
 * claimed first, so two flushes running at once never send it twice.
 */
export async function flushOutbox(db: AnyDb, config: EmailConfig, opts: { limit?: number } = {}) {
	queuedSinceFlush = false;
	const result = { sent: 0, failed: 0, skipped: 0 };
	try {
		const now = Date.now();
		const due = (await db
			.select()
			.from(emailOutbox)
			.where(and(eq(emailOutbox.status, EMAIL_STATUS.PENDING), lte(emailOutbox.sendAfter, sqliteTime(now))))
			.orderBy(asc(emailOutbox.sendAfter))
			.limit(opts.limit ?? 50)) as Row[];
		if (due.length === 0) return result;

		const userIds = [...new Set(due.map((r) => r.userId).filter((id): id is string => !!id))];
		const people = new Map<string, { email: string; name: string | null; language: string | null; gone: boolean }>();
		for (let i = 0; i < userIds.length; i += 90) {
			const chunk = userIds.slice(i, i + 90);
			const rows = (await db
				.select({
					id: user.id,
					email: user.email,
					name: user.name,
					profileName: jobseekerProfile.fullName,
					language: user.language,
					deletedAt: user.deletedAt,
					banned: user.banned,
				})
				.from(user)
				.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, user.id))
				.where(inArray(user.id, chunk))) as AnyDb[];
			// Employers' names are on their team membership (the account's is often blank).
			const memberNames = new Map(
				(
					(await db
						.select({ userId: member.userId, name: member.name })
						.from(member)
						.where(inArray(member.userId, chunk))) as { userId: string; name: string | null }[]
				).map((m) => [m.userId, m.name]),
			);
			for (const p of rows) {
				people.set(p.id, {
					email: p.email,
					name: p.name?.trim() || p.profileName?.trim() || memberNames.get(p.id)?.trim() || null,
					language: p.language,
					gone: !!p.deletedAt || !!p.banned,
				});
			}
		}

		for (const row of due) {
			const claimed = (await db
				.update(emailOutbox)
				.set({ status: EMAIL_STATUS.SENDING, attempts: row.attempts + 1 })
				.where(and(eq(emailOutbox.id, row.id), eq(emailOutbox.status, EMAIL_STATUS.PENDING)))
				.returning({ id: emailOutbox.id })) as unknown[];
			if (claimed.length === 0) continue;

			const person = row.userId ? people.get(row.userId) : undefined;
			const to = person?.email ?? row.toEmail;
			const finish = async (status: string, extra: Record<string, unknown> = {}) => {
				await db.update(emailOutbox).set({ status, ...extra }).where(eq(emailOutbox.id, row.id));
				// A blast keeps v1's own record of who got it.
				if (row.kind !== BLAST_KIND || status === EMAIL_STATUS.PENDING) return;
				await db
					.update(emailBlastRecipient)
					.set({
						status: status === EMAIL_STATUS.SENT ? "sent" : "failed",
						sentAt: (extra.sentAt as string | undefined) ?? null,
						errorMessage: (extra.error as string | undefined) ?? (status === EMAIL_STATUS.SKIPPED ? "Not sent (unsubscribed)" : null),
					})
					.where(
						and(
							eq(emailBlastRecipient.blastId, String(row.params?.blastId ?? "")),
							eq(emailBlastRecipient.recipientId, String(row.params?.recipientId ?? "")),
						),
					);
			};

			// Reserved test domains (sample/dummy accounts) never get real mail —
			// in dev mode (nothing really sent) they're still printed.
			const undeliverable = !to || (!!config.apiKey && /\.(test|example|invalid|localhost)$/i.test(to.trim()));
			if (undeliverable || person?.gone || !(await stillRelevant(db, row))) {
				await finish(EMAIL_STATUS.SKIPPED);
				result.skipped++;
				continue;
			}
			const blast = row.kind === BLAST_KIND ? await renderBlast(db, config, row) : null;
			if (row.kind === BLAST_KIND && !blast) {
				await finish(EMAIL_STATUS.SKIPPED);
				result.skipped++;
				continue;
			}
			const email = blast ?? renderOutboxEmail({
				kind: row.kind,
				params: row.params ?? {},
				link: row.link,
				language: toEmailLanguage(row.language) ?? toEmailLanguage(person?.language) ?? "en",
				recipientName: person?.name ?? null,
				recipientEmail: to,
				webOrigin: config.webOrigin,
			});
			if (!email) {
				await finish(EMAIL_STATUS.FAILED, { error: `Unknown email kind "${row.kind}".` });
				result.failed++;
				continue;
			}
			const sent = await sendEmail(config, { to, ...email });
			if (sent.ok) {
				await finish(EMAIL_STATUS.SENT, { sentAt: sqliteTime(Date.now()), error: null });
				result.sent++;
			} else if (row.attempts + 1 < MAX_ATTEMPTS) {
				// Try again a little later.
				await finish(EMAIL_STATUS.PENDING, { error: sent.error, sendAfter: sqliteTime(Date.now() + RETRY_MINUTES * 60_000) });
				result.failed++;
			} else {
				await finish(EMAIL_STATUS.FAILED, { error: sent.error });
				result.failed++;
			}
		}
	} catch (err) {
		console.error("[email] flush failed", err);
	}
	return result;
}

/** A send that was cut off (the server stopped mid-way) goes back in the queue. */
export async function requeueStuckEmails(db: AnyDb) {
	await db
		.update(emailOutbox)
		.set({ status: EMAIL_STATUS.PENDING })
		.where(and(eq(emailOutbox.status, EMAIL_STATUS.SENDING), lt(emailOutbox.updatedAt, sqliteTime(Date.now() - 15 * 60_000))));
}

/** The language on the account with this email, for the sign-in code. */
export async function storedLanguageForEmail(db: AnyDb, email: string): Promise<EmailLanguage | null> {
	const [row] = (await db.select({ language: user.language }).from(user).where(eq(user.email, email.toLowerCase())).limit(1)) as {
		language: string | null;
	}[];
	return toEmailLanguage(row?.language);
}
