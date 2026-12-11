import { jobseekerProfile, user } from "@jobgiga-app/db/schema/auth";
import {
	jobseekerReferralCodes,
	jobseekerReferralRedemptions,
	jobseekerReferralTiers,
	referralCodes,
} from "@jobgiga-app/db/schema/referrals";
import { ORPCError } from "@orpc/server";
import { and, asc, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { ReferralRejectReason } from "../../shared/referrals";
import { toIso } from "../../shared/application-status";
import { inChunks } from "../jobs/queries";
import { fileUrl } from "../uploads";

// v1's lib/jobseeker-referral.ts. Its rules, kept:
// - One code per jobseeker ("JS-" + 6 letters), made on first use and
//   switched off until a platform admin switches it on.
// - Someone new can use a code within 7 days of signing up, once, and not
//   their own.
// - Milestones are targets only: rewards are handled by hand.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

/** A referral code can only be added this many days after signing up. */
export const REFERRAL_ENTRY_WINDOW_DAYS = 7;

export type Milestone = { id: string; target: number };
export type JobseekerCodeRow = typeof jobseekerReferralCodes.$inferSelect;

// No 0/O or 1/I so codes are easy to read out and type.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizeReferralCode(code: string) {
	return code.trim().toUpperCase();
}

function randomCode() {
	const bytes = crypto.getRandomValues(new Uint8Array(6));
	return `JS-${Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("")}`;
}

/** Names and photos: the jobseeker profile's, else the account's. */
export async function loadPeople(db: AnyDb, origin: string, userIds: string[]) {
	const rows = (await inChunks(userIds, (chunk) =>
		db
			.select({
				id: user.id,
				accountName: user.name,
				email: user.email,
				image: user.image,
				fullName: jobseekerProfile.fullName,
				avatarKey: jobseekerProfile.avatarKey,
			})
			.from(user)
			.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, user.id))
			.where(inArray(user.id, chunk)),
	)) as AnyDb[];
	return new Map(
		rows.map((r) => [
			r.id as string,
			{
				name: ((r.fullName as string | null) || (r.accountName as string | null) || "") as string,
				email: r.email as string,
				avatarUrl: fileUrl(origin, (r.avatarKey as string | null) || (r.image as string | null)),
			},
		]),
	);
}

export async function getReferralCodeRow(db: AnyDb, userId: string): Promise<JobseekerCodeRow | null> {
	const [row] = await db.select().from(jobseekerReferralCodes).where(eq(jobseekerReferralCodes.userId, userId)).limit(1);
	return row ?? null;
}

/** The jobseeker's code row, created (switched off) on first use. */
export async function ensureReferralCodeRow(db: AnyDb, userId: string): Promise<JobseekerCodeRow> {
	const existing = await getReferralCodeRow(db, userId);
	if (existing) return existing;
	for (let attempt = 0; attempt < 5; attempt++) {
		const code = randomCode();
		// Employer and jobseeker codes share the /ref/<code> link, so avoid both.
		const [clash] = await db
			.select({ id: referralCodes.id })
			.from(referralCodes)
			.where(sql`upper(${referralCodes.code}) = ${code}`)
			.limit(1);
		if (clash) continue;
		const inserted = await db
			.insert(jobseekerReferralCodes)
			.values({ id: crypto.randomUUID(), code, userId })
			.onConflictDoNothing()
			.returning();
		if (inserted[0]) return inserted[0];
		// Either the code clashed or another request created this user's row first.
		const raced = await getReferralCodeRow(db, userId);
		if (raced) return raced;
	}
	throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "Couldn't make a referral code. Please try again." });
}

async function findCode(db: AnyDb, rawCode: string): Promise<JobseekerCodeRow | null> {
	const code = normalizeReferralCode(rawCode);
	if (!code) return null;
	const [row] = await db.select().from(jobseekerReferralCodes).where(eq(jobseekerReferralCodes.code, code)).limit(1);
	return row ?? null;
}

export async function isWithinReferralEntryWindow(db: AnyDb, userId: string) {
	const [row] = await db
		.select({ ok: sql<number>`julianday('now') - julianday(${user.createdAt}) <= ${REFERRAL_ENTRY_WINDOW_DAYS}` })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	return !!row?.ok;
}

export async function getRedemptionFor(db: AnyDb, referredUserId: string) {
	const [row] = await db
		.select()
		.from(jobseekerReferralRedemptions)
		.where(eq(jobseekerReferralRedemptions.referredUserId, referredUserId))
		.limit(1);
	return (row ?? null) as typeof jobseekerReferralRedemptions.$inferSelect | null;
}

/** Whether `userId` may use `rawCode` right now (nothing is saved). */
export async function checkReferralCodeFor(
	db: AnyDb,
	userId: string,
	rawCode: string,
): Promise<{ valid: true; codeRow: JobseekerCodeRow } | { valid: false; reason: ReferralRejectReason }> {
	const codeRow = await findCode(db, rawCode);
	if (!codeRow) return { valid: false, reason: "invalid_code" };
	if (codeRow.userId === userId) return { valid: false, reason: "self_referral" };
	if (!codeRow.isActive) return { valid: false, reason: "inactive_code" };
	if (await getRedemptionFor(db, userId)) return { valid: false, reason: "already_referred" };
	if (!(await isWithinReferralEntryWindow(db, userId))) return { valid: false, reason: "too_late" };
	return { valid: true, codeRow };
}

/** Records that `userId` joined with `rawCode`. */
export async function redeemJobseekerReferral(
	db: AnyDb,
	userId: string,
	rawCode: string,
): Promise<{ applied: true } | { applied: false; reason: ReferralRejectReason }> {
	const check = await checkReferralCodeFor(db, userId, rawCode);
	if (!check.valid) return { applied: false, reason: check.reason };
	// The unique referred_user_id makes a second, concurrent apply a no-op.
	const inserted = await db
		.insert(jobseekerReferralRedemptions)
		.values({
			id: crypto.randomUUID(),
			referralCodeId: check.codeRow.id,
			referralCode: check.codeRow.code,
			referrerUserId: check.codeRow.userId,
			referredUserId: userId,
		})
		.onConflictDoNothing()
		.returning({ id: jobseekerReferralRedemptions.id });
	return inserted[0] ? { applied: true } : { applied: false, reason: "already_referred" };
}

/** userId → their milestones, lowest target first. */
export async function getTiersByUser(db: AnyDb, userIds: string[]) {
	const rows = (await inChunks(userIds, (chunk) =>
		db.select().from(jobseekerReferralTiers).where(inArray(jobseekerReferralTiers.userId, chunk)).orderBy(asc(jobseekerReferralTiers.target)),
	)) as (typeof jobseekerReferralTiers.$inferSelect)[];
	const byUser = new Map<string, Milestone[]>();
	for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), { id: row.id, target: row.target }]);
	return byUser;
}

async function assertTargetFree(db: AnyDb, userId: string, target: number, exceptId?: string) {
	const [clash] = await db
		.select({ id: jobseekerReferralTiers.id })
		.from(jobseekerReferralTiers)
		.where(
			and(
				eq(jobseekerReferralTiers.userId, userId),
				eq(jobseekerReferralTiers.target, target),
				exceptId ? ne(jobseekerReferralTiers.id, exceptId) : undefined,
			),
		)
		.limit(1);
	if (clash) throw new ORPCError("CONFLICT", { message: `There's already a milestone for ${target} referrals.` });
}

export async function insertTier(db: AnyDb, userId: string, target: number) {
	await assertTargetFree(db, userId, target);
	await db.insert(jobseekerReferralTiers).values({ id: crypto.randomUUID(), userId, target }).onConflictDoNothing();
}

export async function updateTier(db: AnyDb, id: string, target: number) {
	const [tier] = await db.select().from(jobseekerReferralTiers).where(eq(jobseekerReferralTiers.id, id)).limit(1);
	if (!tier) throw new ORPCError("NOT_FOUND", { message: "Milestone not found." });
	await assertTargetFree(db, tier.userId, target, id);
	await db.update(jobseekerReferralTiers).set({ target }).where(eq(jobseekerReferralTiers.id, id));
}

/** Referral codes and milestones are for jobseekers only (v3: has a jobseeker profile). */
export async function requireJobseeker(db: AnyDb, userId: string) {
	const [row] = await db
		.select({ id: jobseekerProfile.id })
		.from(jobseekerProfile)
		.where(eq(jobseekerProfile.userId, userId))
		.limit(1);
	if (!row) throw new ORPCError("NOT_FOUND", { message: "Jobseeker not found." });
}

const MALAYSIA_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Start of today / this week (Monday) / this month in Malaysia time, as a UTC database timestamp. */
export function referralPeriodStart(period: "all" | "month" | "week" | "today", now = new Date()) {
	if (period === "all") return null;
	// Shift so the UTC getters read Malaysia wall-clock time.
	const local = new Date(now.getTime() + MALAYSIA_OFFSET_MS);
	let start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
	if (period === "week") start -= ((local.getUTCDay() + 6) % 7) * 24 * 60 * 60 * 1000;
	if (period === "month") start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1);
	return new Date(start - MALAYSIA_OFFSET_MS).toISOString().slice(0, 19).replace("T", " ");
}

/** userId → how many people joined with their code (optionally since a database timestamp). */
export async function countJoinsByReferrer(db: AnyDb, since?: string | null) {
	const rows = (await db
		.select({
			userId: jobseekerReferralRedemptions.referrerUserId,
			joined: count(),
			last: sql<string>`max(${jobseekerReferralRedemptions.registeredAt})`,
		})
		.from(jobseekerReferralRedemptions)
		.where(since ? sql`${jobseekerReferralRedemptions.registeredAt} >= ${since}` : undefined)
		.groupBy(jobseekerReferralRedemptions.referrerUserId)) as { userId: string; joined: number; last: string }[];
	return new Map(rows.map((r) => [r.userId, { joined: Number(r.joined), last: r.last }]));
}

/** People who joined with `referrerId`'s code, newest first. */
export async function listJoins(db: AnyDb, origin: string, referrerId: string) {
	const rows = (await db
		.select({ userId: jobseekerReferralRedemptions.referredUserId, joinedAt: jobseekerReferralRedemptions.registeredAt })
		.from(jobseekerReferralRedemptions)
		.where(eq(jobseekerReferralRedemptions.referrerUserId, referrerId))
		.orderBy(desc(jobseekerReferralRedemptions.registeredAt))) as { userId: string; joinedAt: string }[];
	const people = await loadPeople(db, origin, rows.map((r) => r.userId));
	return rows.map((r) => ({
		id: r.userId,
		name: people.get(r.userId)?.name ?? "",
		email: people.get(r.userId)?.email ?? "",
		avatarUrl: people.get(r.userId)?.avatarUrl ?? null,
		joinedAt: toIso(r.joinedAt),
	}));
}
