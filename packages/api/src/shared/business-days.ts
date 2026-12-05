// Copied unchanged from v1 (apps/server/src/lib/business-days.ts): Malaysian
// business days, for the scheduled screening reminders and auto-reject.

// Malaysia (Asia/Kuala_Lumpur) — weekends and federal public holidays excluded. 
const TIMEZONE = "Asia/Kuala_Lumpur";

// Federal public holidays by year (YYYY-MM-DD). Extend when new years are published.
const MALAYSIA_PUBLIC_HOLIDAYS_BY_YEAR: Record<number, readonly string[]> = {
	2024: [
		"2024-01-01",
		"2024-01-25",
		"2024-02-01",
		"2024-02-10",
		"2024-02-11",
		"2024-04-10",
		"2024-04-11",
		"2024-05-01",
		"2024-05-22",
		"2024-06-03",
		"2024-06-17",
		"2024-07-07",
		"2024-08-31",
		"2024-09-16",
		"2024-10-31",
		"2024-12-25",
	],
	2025: [
		"2025-01-01",
		"2025-01-29",
		"2025-02-01",
		"2025-02-10",
		"2025-02-11",
		"2025-03-31",
		"2025-04-01",
		"2025-05-01",
		"2025-05-12",
		"2025-06-02",
		"2025-06-07",
		"2025-06-27",
		"2025-08-31",
		"2025-09-05",
		"2025-09-16",
		"2025-10-20",
		"2025-12-25",
	],
	2026: [
		"2026-01-01",
		"2026-01-17",
		"2026-02-01",
		"2026-02-17",
		"2026-02-18",
		"2026-03-21",
		"2026-03-22",
		"2026-05-01",
		"2026-05-27",
		"2026-06-01",
		"2026-06-16",
		"2026-06-17",
		"2026-08-24",
		"2026-08-31",
		"2026-09-16",
		"2026-11-08",
		"2026-12-25",
	],
	2027: [
		"2027-01-01",
		"2027-01-07",
		"2027-02-01",
		"2027-02-06",
		"2027-02-07",
		"2027-03-11",
		"2027-03-12",
		"2027-05-01",
		"2027-05-15",
		"2027-05-31",
		"2027-06-06",
		"2027-06-07",
		"2027-08-13",
		"2027-08-31",
		"2027-09-16",
		"2027-10-28",
		"2027-12-25",
	],
	2028: [
		"2028-01-01",
		"2028-01-26",
		"2028-01-27",
		"2028-02-01",
		"2028-02-27",
		"2028-02-28",
		"2028-05-01",
		"2028-05-05",
		"2028-05-09",
		"2028-05-25",
		"2028-06-05",
		"2028-08-03",
		"2028-08-31",
		"2028-09-16",
		"2028-10-17",
		"2028-12-25",
	],
	2029: [
		"2029-01-01",
		"2029-02-01",
		"2029-02-13",
		"2029-02-14",
		"2029-02-15",
		"2029-02-16",
		"2029-04-24",
		"2029-05-01",
		"2029-05-15",
		"2029-05-28",
		"2029-06-04",
		"2029-07-24",
		"2029-08-31",
		"2029-09-16",
		"2029-11-05",
		"2029-12-25",
	],
	2030: [
		"2030-01-01",
		"2030-02-01",
		"2030-02-03",
		"2030-02-04",
		"2030-02-05",
		"2030-02-06",
		"2030-04-14",
		"2030-05-01",
		"2030-05-02",
		"2030-05-04",
		"2030-06-03",
		"2030-07-13",
		"2030-08-31",
		"2030-09-16",
		"2030-10-26",
		"2030-12-25",
	],
};

const publicHolidaySet = new Set<string>(
	Object.values(MALAYSIA_PUBLIC_HOLIDAYS_BY_YEAR).flat(),
);

const WEEKDAY_SHORT: Record<string, number> = {
	Sun: 0,
	Mon: 1,
	Tue: 2,
	Wed: 3,
	Thu: 4,
	Fri: 5,
	Sat: 6,
};

export function formatDateKeyInMalaysia(date: Date): string {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone: TIMEZONE,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(date);
}

function getWeekdayInMalaysia(date: Date): number {
	const weekday = new Intl.DateTimeFormat("en-US", {
		timeZone: TIMEZONE,
		weekday: "short",
	}).format(date);
	return WEEKDAY_SHORT[weekday] ?? 0;
}

export function isWeekendInMalaysia(date: Date): boolean {
	const day = getWeekdayInMalaysia(date);
	return day === 0 || day === 6;
}

export function isPublicHolidayInMalaysia(date: Date): boolean {
	return publicHolidaySet.has(formatDateKeyInMalaysia(date));
}

export function isBusinessDayInMalaysia(date: Date): boolean {
	return !isWeekendInMalaysia(date) && !isPublicHolidayInMalaysia(date);
}

function addCalendarDays(date: Date, days: number): Date {
	const next = new Date(date.getTime());
	next.setUTCDate(next.getUTCDate() + days);
	return next;
}

/**
 * Business days elapsed since `fromIso`, counting from the calendar day after
 * submission through today (Malaysia time). Weekends and public holidays are skipped.
 */
export function countBusinessDaysElapsed(
	fromIso: string,
	asOf: Date = new Date(),
): number {
	const from = new Date(fromIso);
	if (Number.isNaN(from.getTime())) return 0;

	const endKey = formatDateKeyInMalaysia(asOf);
	let cursor = addCalendarDays(from, 1);
	let count = 0;

	while (formatDateKeyInMalaysia(cursor) <= endKey) {
		if (isBusinessDayInMalaysia(cursor)) count++;
		cursor = addCalendarDays(cursor, 1);
	}

	return count;
}
