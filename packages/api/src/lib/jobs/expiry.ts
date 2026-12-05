import { job, JOB_STATUS } from "@jobgiga-app/db/schema/jobs";
import { and, eq, isNull } from "drizzle-orm";
import { jobNotificationRecipients, notify } from "../notifications/notify";
import { SAMPLE_ID_PREFIX } from "../sample-data";
import { readSetting, writeSetting } from "../site/settings";
import { endOfMalaysiaDay, expiryIso, jobExpiresAt, notPastExpirySql, pastExpirySql } from "./expiry-dates";

export { endOfMalaysiaDay, expiryIso, jobExpiresAt, notPastExpirySql, pastExpirySql };

// v1's job expiry (runExpirePublishedJobs): a published job whose
// closing_date or validity has passed becomes "expired". v1 set both to
// published_at + the plan's visibility_days; v3 has no plans, so a
// superadmin sets the default number of days (app_settings), and can move
// one job's date on the Job postings page. Dates are stored as ISO times.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export const JOB_DAYS_KEY = "job_posting.visibility_days";
/** v1's basic plan: 30 days. */
export const DEFAULT_JOB_DAYS = 30;
export const MIN_JOB_DAYS = 1;
export const MAX_JOB_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function getJobDays(db: AnyDb): Promise<number> {
	const stored = await readSetting<number>(db, JOB_DAYS_KEY);
	const days = stored?.value;
	return typeof days === "number" && Number.isInteger(days) && days >= MIN_JOB_DAYS && days <= MAX_JOB_DAYS ? days : DEFAULT_JOB_DAYS;
}

export async function setJobDays(db: AnyDb, days: number) {
	await writeSetting(db, JOB_DAYS_KEY, days);
}

export function expiryAfter(from: Date, days: number): string {
	return new Date(from.getTime() + days * DAY_MS).toISOString();
}

/**
 * Jobs already live before expiry came to v3 (no date at all) get the
 * default counted from now, so nothing expires all at once.
 */
export async function backfillJobExpiry(db: AnyDb, now: Date): Promise<number> {
	const at = expiryAfter(now, await getJobDays(db));
	const rows = (await db
		.update(job)
		.set({ closingDate: at, validity: at })
		.where(and(eq(job.status, JOB_STATUS.PUBLISHED), isNull(job.closingDate), isNull(job.validity)))
		.returning({ id: job.id })) as unknown[];
	return rows.length;
}

/** v1's runExpirePublishedJobs, plus a bell (and email) to the job's hiring team. */
export async function expirePublishedJobs(db: AnyDb, now: Date): Promise<number> {
	const stamp = now.toISOString().replace("T", " ").slice(0, 19);
	const expired = (await db
		.update(job)
		.set({ status: JOB_STATUS.EXPIRED, updatedAt: stamp })
		.where(and(eq(job.status, JOB_STATUS.PUBLISHED), pastExpirySql(now.toISOString())))
		.returning({ id: job.id, title: job.title, organizationId: job.organizationId })) as {
		id: string;
		title: string;
		organizationId: string;
	}[];
	for (const j of expired) {
		if (j.id.startsWith(SAMPLE_ID_PREFIX)) continue;
		await notify(db, await jobNotificationRecipients(db, j.organizationId, j.id), "employer", {
			type: "job_expired",
			params: { job: j.title },
			link: "/employer/jobs",
			jobId: j.id,
		});
	}
	return expired.length;
}
