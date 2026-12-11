// GigaLearn (v1's learn-mock-api.ts shapes).

export const LEARN_LEVELS = ["beginner", "intermediate", "advanced"] as const;
export type LearnLevel = (typeof LEARN_LEVELS)[number];

export const LEARN_AFFILIATIONS = ["petronas", "non-petronas"] as const;
export type LearnAffiliation = (typeof LEARN_AFFILIATIONS)[number];

export type LearnJoinStatus = "pending" | "approved" | "declined";

export const LEARN_PROFILE_BANNER_KEY = "learn.profile_banner";

export const LEARN_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const LEARN_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const LEARN_MAX_SPEAKERS = 10;

/** Letters and digits that can't be mixed up when read out (no 0/O, 1/I/L). */
export const TICKET_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** "jgl-7k3qx9", " JGL 7K3QX9 " or "7K3QX9" → "JGL-7K3QX9". */
export function normalizeTicketId(value: string) {
	const code = value
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, "")
		.replace(/^JGL/, "");
	return code ? `JGL-${code}` : "";
}

/** A class's start or end as a moment ("2026-12-18T20:00", Malaysia time), or null. */
export function learnTime(value: string | null | undefined): Date | null {
	if (!value) return null;
	const at = new Date(`${value}:00+08:00`);
	return Number.isNaN(at.getTime()) ? null : at;
}

/** Over: past its end (or, with no end, the day after it starts). */
export function isLearnClassOver(startsAt: string | null, endsAt: string | null, now = Date.now()): boolean {
	const end = learnTime(endsAt);
	if (end) return end.getTime() < now;
	const start = learnTime(startsAt);
	return start ? start.getTime() + 24 * 60 * 60 * 1000 < now : false;
}
