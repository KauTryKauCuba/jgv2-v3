import { user } from "@jobgiga-app/db/schema/auth";
import { emailBlast, emailBlastRecipient, preRegister } from "@jobgiga-app/db/schema/pre-register";
import { ORPCError } from "@orpc/server";
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure, publicProcedure } from "../index";
import { DISPOSABLE_EMAIL_MESSAGE, isDisposableEmail } from "../lib/disposable-email";
import { BLAST_KIND, queueEmails } from "../lib/email/outbox";
import { assertIpRateLimit } from "../lib/rate-limit";
import { sanitizeDescriptionHtml } from "../lib/sanitize-html";
import { toIso } from "../shared/application-status";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's preRegister router (packages/api/src/routers/preRegister.ts): the
// pre-registration list, and email blasts to it. Without v1's ZUS guide
// (no ZUS promo in v3). Different from v1: blasts go out through v3's email
// outbox, so a failed send is retried.

// v1: people at AFED are counted apart.
const INTERNAL_DOMAIN = "@afed.com.my";
const MAX_BLAST_CONTENT = 50_000;

export async function unsubscribeFromBlasts(db: unknown, id: string) {
	await (db as AnyDb).update(preRegister).set({ unsubscribed: true }).where(eq(preRegister.id, id));
}

export const preRegisterRouter = {
	/** The public pre-register form. Says the same either way, so it can't be used to look people up. */
	subscribe: publicProcedure.input(z.object({ email: z.string().trim().email().max(254) })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		assertIpRateLimit("pre-register", context.headers, 10);
		const email = input.email.toLowerCase();
		if (isDisposableEmail(email)) throw new ORPCError("BAD_REQUEST", { message: DISPOSABLE_EMAIL_MESSAGE });
		await db
			.insert(preRegister)
			.values({ id: crypto.randomUUID(), email, isInternal: email.endsWith(INTERNAL_DOMAIN) })
			// Back after unsubscribing.
			.onConflictDoUpdate({ target: preRegister.email, set: { unsubscribed: false } });
		return { success: true };
	}),

	/** The link at the bottom of a blast. */
	unsubscribe: publicProcedure.input(z.object({ id: z.string().min(1).max(100) })).handler(async ({ input, context }) => {
		await unsubscribeFromBlasts(context.db, input.id);
		return { success: true };
	}),

	list: adminProcedure.handler(async ({ context }) => {
		const rows = (await (context.db as AnyDb)
			.select({ row: preRegister, userId: user.id, userCreatedAt: user.createdAt })
			.from(preRegister)
			// v1 marked them "registered" when they signed up; v3 looks for the account.
			.leftJoin(user, eq(user.email, preRegister.email))
			.orderBy(desc(preRegister.createdAt))
			.limit(20_000)) as AnyDb[];
		return rows.map(({ row, userId, userCreatedAt }) => ({
			id: row.id as string,
			email: row.email as string,
			registered: row.status === "registered" || !!userId,
			registeredAt: userCreatedAt ? toIso(userCreatedAt) : null,
			internal: Boolean(row.isInternal),
			unsubscribed: Boolean(row.unsubscribed),
			createdAt: toIso(row.createdAt),
		}));
	}),

	/** Blasts sent so far, with how each went. */
	listBlasts: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const [blasts, counts] = (await Promise.all([
			db.select().from(emailBlast).orderBy(desc(emailBlast.createdAt)).limit(100),
			db
				.select({ blastId: emailBlastRecipient.blastId, status: emailBlastRecipient.status, n: sql<number>`count(*)` })
				.from(emailBlastRecipient)
				.groupBy(emailBlastRecipient.blastId, emailBlastRecipient.status),
		])) as [(typeof emailBlast.$inferSelect)[], { blastId: string; status: string; n: number }[]];
		const countOf = (blastId: string, status: string) =>
			Number(counts.find((c) => c.blastId === blastId && c.status === status)?.n ?? 0);
		return blasts.map((b) => ({
			id: b.id,
			subject: b.subject,
			content: b.content,
			createdAt: toIso(b.createdAt),
			sent: countOf(b.id, "sent"),
			pending: countOf(b.id, "pending"),
			failed: countOf(b.id, "failed"),
		}));
	}),

	/** Email everyone picked (or everyone), leaving out those who unsubscribed. */
	blastEmail: adminProcedure
		.input(
			z.object({
				ids: z.array(z.string()).max(20_000).optional(),
				subject: z.string().trim().min(1).max(200),
				content: z.string().min(1).max(MAX_BLAST_CONTENT),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const subject = input.subject.replace(/[\r\n\0]/g, " ").trim();
			const content = sanitizeDescriptionHtml(input.content).trim();
			if (!content.replace(/<[^>]*>/g, "").trim()) throw new ORPCError("BAD_REQUEST", { message: "Write the email first." });
			const rows = (await db
				.select({ id: preRegister.id, email: preRegister.email })
				.from(preRegister)
				.where(eq(preRegister.unsubscribed, false))) as { id: string; email: string }[];
			const picked = input.ids ? new Set(input.ids) : null;
			const recipients = picked ? rows.filter((r) => picked.has(r.id)) : rows;
			if (recipients.length === 0) throw new ORPCError("BAD_REQUEST", { message: "Nobody to email." });

			const blastId = crypto.randomUUID();
			context.audit.set({ resourceId: blastId, newValues: { subject, recipients: recipients.length } });
			await db.insert(emailBlast).values({
				id: blastId,
				subject,
				content,
				sender: context.email.blastFrom ?? context.email.from ?? "",
			});
			const inserts = recipients.map((r) => db.insert(emailBlastRecipient).values({ id: crypto.randomUUID(), blastId, recipientId: r.id }));
			for (let i = 0; i < inserts.length; i += 50) await db.batch(inserts.slice(i, i + 50));
			await queueEmails(
				db,
				recipients.map((r) => ({
					toEmail: r.email,
					kind: BLAST_KIND,
					params: { blastId, recipientId: r.id },
					link: `/unsubscribe?id=${r.id}`,
				})),
			);
			return { success: true, count: recipients.length };
		}),
};
