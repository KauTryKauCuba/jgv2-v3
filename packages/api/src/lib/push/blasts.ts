import { jobseekerProfile, user } from "@jobgiga-app/db/schema/auth";
import { BLAST_AUDIENCE, BLAST_STATUS, pushNotificationBlasts } from "@jobgiga-app/db/schema/push-notification-blasts";
import { userPushTokens } from "@jobgiga-app/db/schema/user-push-tokens";
import { and, eq, inArray, isNull, lte, or, type SQL, sql } from "drizzle-orm";
import { inChunks } from "../jobs/queries";
import { sendPushNotification } from "./firebase";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

type Blast = typeof pushNotificationBlasts.$inferSelect;

/** The devices a blast goes to (v1's resolveBlastTokens). "Jobseeker" = has a jobseeker profile in v3. */
export async function resolveBlastTokens(db: AnyDb, audience: string, specificUserIds: string[]): Promise<string[]> {
	const tokensWhere = (where: SQL | undefined) =>
		db
			.selectDistinct({ token: userPushTokens.token })
			.from(userPushTokens)
			.innerJoin(jobseekerProfile, eq(jobseekerProfile.userId, userPushTokens.userId))
			.innerJoin(user, eq(user.id, userPushTokens.userId))
			.where(and(isNull(user.deletedAt), sql`coalesce(${user.banned}, 0) = 0`, where)) as Promise<{ token: string }[]>;
	let rows: { token: string }[] = [];
	if (audience === BLAST_AUDIENCE.JOBSEEKERS) rows = await tokensWhere(undefined);
	if (audience === BLAST_AUDIENCE.NO_RESUME) rows = await tokensWhere(isNull(jobseekerProfile.resumeUrl));
	if (audience === BLAST_AUDIENCE.INCOMPLETE_PROFILE) {
		// v1: no job title, experience or availability. v3's profile has years
		// of experience and notice period for the last two.
		rows = await tokensWhere(
			or(isNull(jobseekerProfile.jobTitle), isNull(jobseekerProfile.yearsExperience), isNull(jobseekerProfile.noticePeriod)),
		);
	}
	if (audience === BLAST_AUDIENCE.SPECIFIC_USERS) {
		rows = await inChunks(specificUserIds, (chunk) => tokensWhere(inArray(userPushTokens.userId, chunk)));
	}
	return [...new Set(rows.map((r) => r.token))];
}

function idsOf(json: string | null): string[] {
	try {
		const value = JSON.parse(json ?? "[]");
		return Array.isArray(value) ? value.map(String) : [];
	} catch {
		return [];
	}
}

/** Sends one blast, records how it went, and forgets devices that are gone. */
export async function sendBlast(db: AnyDb, serviceAccount: string | null | undefined, blast: Blast) {
	try {
		const tokens = await resolveBlastTokens(db, blast.targetAudience, idsOf(blast.specificUserIds));
		const results = await sendPushNotification(serviceAccount, tokens, {
			title: blast.title,
			body: blast.body,
			// v1's data the app reads: the screen to open.
			data: { type: "general", ...(blast.deepLink ? { route: blast.deepLink } : {}) },
		});
		const successCount = results.filter((r) => r.success).length;
		await db
			.update(pushNotificationBlasts)
			.set({ status: BLAST_STATUS.SENT, sentAt: new Date().toISOString(), recipientCount: tokens.length, successCount })
			.where(eq(pushNotificationBlasts.id, blast.id));
		await inChunks(
			results.filter((r) => r.gone).map((r) => r.token),
			async (chunk) => {
				await db.delete(userPushTokens).where(inArray(userPushTokens.token, chunk));
				return [];
			},
		);
		return { recipientCount: tokens.length, successCount };
	} catch (err) {
		await db.update(pushNotificationBlasts).set({ status: BLAST_STATUS.FAILED }).where(eq(pushNotificationBlasts.id, blast.id));
		throw err;
	}
}

/** The scheduler: blasts whose time has come. Each is claimed first, so it's never sent twice. */
export async function sendDueBlasts(db: AnyDb, serviceAccount: string | null | undefined, now: Date): Promise<number> {
	const due = (await db
		.select()
		.from(pushNotificationBlasts)
		.where(and(eq(pushNotificationBlasts.status, BLAST_STATUS.PENDING), lte(pushNotificationBlasts.scheduledAt, now.toISOString())))) as Blast[];
	let sent = 0;
	for (const blast of due) {
		const claimed = (await db
			.update(pushNotificationBlasts)
			.set({ status: BLAST_STATUS.SENDING })
			.where(and(eq(pushNotificationBlasts.id, blast.id), eq(pushNotificationBlasts.status, BLAST_STATUS.PENDING)))
			.returning({ id: pushNotificationBlasts.id })) as unknown[];
		if (claimed.length === 0) continue;
		try {
			await sendBlast(db, serviceAccount, blast);
			sent++;
		} catch (err) {
			console.error("[push] blast failed", blast.id, err);
		}
	}
	return sent;
}
