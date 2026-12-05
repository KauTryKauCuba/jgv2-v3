// Job closing dates (v1's job.closing_date / validity), read the same way
// everywhere. No local imports, so the posting shape and the live-job
// filter can use them without an import loop.

import { job } from "@jobgiga-app/db/schema/jobs";
import { type SQL, sql } from "drizzle-orm";

/** A stored closing date as ISO, or null when there's none (or it can't be read). */
export function expiryIso(value: string | null | undefined): string | null {
	if (!value) return null;
	const v = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? `${value.replace(" ", "T")}Z` : value;
	const d = new Date(v);
	return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** When the job closes: the earlier of its closing date and validity (v1 expired on either). */
export function jobExpiresAt(closingDate: string | null | undefined, validity: string | null | undefined): string | null {
	const dates = [expiryIso(closingDate), expiryIso(validity)].filter((d): d is string => !!d).sort();
	return dates[0] ?? null;
}

/** True once the job's closing date has passed (the scheduler then marks it expired). */
export function isPastExpiry(closingDate: string | null | undefined, validity: string | null | undefined, now = new Date()): boolean {
	const at = jobExpiresAt(closingDate, validity);
	return !!at && at <= now.toISOString();
}

/**
 * "YYYY-MM-DD" → the end of that day in Malaysia (23:59:59.999 +08:00),
 * so a job set to close on the 20th takes applications all that day.
 */
export function endOfMalaysiaDay(date: string): string | null {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
	const d = new Date(`${date}T23:59:59.999+08:00`);
	return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** The job's closing date or validity is at or before `nowIso` (v1 checked both). */
export function pastExpirySql(nowIso: string | null = null): SQL {
	const now = nowIso ? sql`julianday(${nowIso})` : sql`julianday('now')`;
	return sql`(julianday(${job.closingDate}) <= ${now} or julianday(${job.validity}) <= ${now})`;
}

/** Live jobs leave the site the moment their date passes, even before the scheduler marks them expired. */
export function notPastExpirySql(): SQL {
	return sql`not coalesce(${pastExpirySql()}, 0)`;
}
