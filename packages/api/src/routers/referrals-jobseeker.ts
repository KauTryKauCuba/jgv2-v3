import { jobseekerReferralRedemptions } from "@jobgiga-app/db/schema/referrals";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import {
	checkReferralCodeFor,
	ensureReferralCodeRow,
	getRedemptionFor,
	getTiersByUser,
	isWithinReferralEntryWindow,
	listJoins,
	redeemJobseekerReferral,
	requireJobseeker,
} from "../lib/referrals/jobseeker";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's jobseeker referral calls (packages/api/src/routers/jobseeker.ts),
// under v1's names. Added to jobseekerRouter.
export const jobseekerReferralProcedures = {
	/** My Referrals: the code (once an admin has switched it on), who joined, and the milestones. */
	getReferralOverview: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		await requireJobseeker(db, userId);
		const codeRow = await ensureReferralCodeRow(db, userId);
		const active = Boolean(codeRow.isActive);
		const [people, tiers] = await Promise.all([
			active ? listJoins(db, context.origin, userId) : [],
			getTiersByUser(db, [userId]),
		]);
		return {
			referralActive: active,
			referralCode: active ? codeRow.code : null,
			totalReferred: people.length,
			// Emails stay out of it: these people didn't share theirs with the referrer.
			referredPeople: people.map(({ id, name, avatarUrl, joinedAt }) => ({ id, name, avatarUrl, joinedAt })),
			tiers: tiers.get(userId) ?? [],
			milestoneProgress: people.length,
		};
	}),

	/** Whether the referral code field shows, and the code already used (if any). */
	getReferralEntryStatus: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const redemption = await getRedemptionFor(db, userId);
		if (redemption) return { canEnterCode: false, referredByCode: redemption.referralCode };
		return { canEnterCode: await isWithinReferralEntryWindow(db, userId), referredByCode: null };
	}),

	/** Live check while typing a code (saves nothing). */
	checkReferralCode: protectedProcedure.input(z.object({ code: z.string().max(100) })).handler(async ({ input, context }) => {
		const result = await checkReferralCodeFor(context.db as AnyDb, context.session.user.id, input.code);
		return result.valid ? { valid: true as const, reason: null } : { valid: false as const, reason: result.reason };
	}),

	applyReferralCode: protectedProcedure
		.input(z.object({ code: z.string().min(1).max(100) }))
		.handler(async ({ input, context }) => {
			// Only once they're a jobseeker, so other accounts can't add to someone's count.
			await requireJobseeker(context.db as AnyDb, context.session.user.id);
			const result = await redeemJobseekerReferral(context.db as AnyDb, context.session.user.id, input.code);
			return result.applied ? { applied: true as const, reason: null } : { applied: false as const, reason: result.reason };
		}),

	/**
	 * The dashboard's welcome popup. The referrer's name is left out on
	 * purpose (v1): codes belong to campus reps the newcomer may not know.
	 */
	getReferralWelcome: protectedProcedure.handler(async ({ context }) => {
		const redemption = await getRedemptionFor(context.db as AnyDb, context.session.user.id);
		return { showWelcome: !!redemption && !redemption.welcomeSeenAt };
	}),

	/** Called as the popup opens, so it never shows twice (on any device). */
	markReferralWelcomeSeen: protectedProcedure.handler(async ({ context }) => {
		await (context.db as AnyDb)
			.update(jobseekerReferralRedemptions)
			.set({ welcomeSeenAt: sql`datetime('now')` })
			.where(
				and(
					eq(jobseekerReferralRedemptions.referredUserId, context.session.user.id),
					isNull(jobseekerReferralRedemptions.welcomeSeenAt),
				),
			);
		return { success: true };
	}),
};
