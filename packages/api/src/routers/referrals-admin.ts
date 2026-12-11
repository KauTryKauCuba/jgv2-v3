import { jobseekerProfile, organization, user } from "@jobgiga-app/db/schema/auth";
import {
	CLAIM_STATUS,
	COMMISSION_STATUS,
	jobseekerReferralCodes,
	jobseekerReferralTiers,
	referralClaims,
	referralCodes,
	referralCommissions,
	referralRedemptions,
	referralTiers,
} from "@jobgiga-app/db/schema/referrals";
import { ORPCError } from "@orpc/server";
import { and, asc, count, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure } from "../index";
import { inChunks } from "../lib/jobs/queries";
import {
	loadPrimaryCode,
	loadReferredCompanies,
	OPEN_CLAIM_STATUSES,
	releaseClaimLines,
	saveReferralFile,
	toClaim,
} from "../lib/referrals/company";
import {
	countJoinsByReferrer,
	ensureReferralCodeRow,
	getTiersByUser,
	insertTier,
	listJoins,
	loadPeople,
	referralPeriodStart,
	requireJobseeker,
	updateTier,
} from "../lib/referrals/jobseeker";
import { fileUrl } from "../lib/uploads";
import { cleanCompanyCode } from "../shared/referrals";
import { toIso } from "../shared/application-status";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's superadmin referral calls (packages/api/src/routers/admin.ts), under
// v1's names. Added to adminRouter.

const tierTarget = z.number().int().min(1).max(1_000_000);

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}

/** The commission rates offered when switching a company on (v1's defaults until changed). */
const DEFAULT_RATES = [15, 20, 25];

async function loadRates(db: AnyDb): Promise<number[]> {
	const rows = (await db
		.select({ percent: referralTiers.commissionPercent })
		.from(referralTiers)
		.where(eq(referralTiers.isActive, true))
		.orderBy(asc(referralTiers.tierLevel))) as { percent: number }[];
	return rows.length ? rows.map((r) => r.percent) : DEFAULT_RATES;
}

async function loadClaim(db: AnyDb, claimId: string) {
	const [claim] = await db.select().from(referralClaims).where(eq(referralClaims.id, claimId)).limit(1);
	if (!claim) throw new ORPCError("NOT_FOUND", { message: "Request not found." });
	return claim as typeof referralClaims.$inferSelect;
}

export const adminReferralProcedures = {
	// ── Jobseekers ────────────────────────────────────────────────────────
	listJobseekerReferrals: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const [seekers, joins] = await Promise.all([
			db
				.select({
					userId: jobseekerProfile.userId,
					fullName: jobseekerProfile.fullName,
					avatarKey: jobseekerProfile.avatarKey,
					accountName: user.name,
					email: user.email,
					image: user.image,
					code: jobseekerReferralCodes.code,
					isActive: jobseekerReferralCodes.isActive,
				})
				.from(jobseekerProfile)
				.innerJoin(user, eq(user.id, jobseekerProfile.userId))
				.leftJoin(jobseekerReferralCodes, eq(jobseekerReferralCodes.userId, jobseekerProfile.userId))
				.orderBy(desc(user.createdAt))
				.limit(5000) as Promise<AnyDb[]>,
			countJoinsByReferrer(db),
		]);
		const tiers = await getTiersByUser(db, seekers.map((s) => s.userId));
		return seekers.map((s) => ({
			userId: s.userId as string,
			name: ((s.fullName as string | null) || (s.accountName as string | null) || "") as string,
			email: s.email as string,
			avatarUrl: fileUrl(context.origin, s.avatarKey || s.image),
			code: (s.code as string | null) ?? null,
			active: Boolean(s.isActive),
			joined: joins.get(s.userId)?.joined ?? 0,
			milestones: tiers.get(s.userId) ?? [],
		}));
	}),

	/** Switch a jobseeker's code on or off (it's made on first use). */
	toggleJobseekerReferralActivation: adminProcedure
		.input(z.object({ userId: z.string().min(1), active: z.boolean() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			await requireJobseeker(db, input.userId);
			const row = await ensureReferralCodeRow(db, input.userId);
			await db.update(jobseekerReferralCodes).set({ isActive: input.active }).where(eq(jobseekerReferralCodes.id, row.id));
			return { active: input.active, code: row.code };
		}),

	addJobseekerReferralTier: adminProcedure
		.input(z.object({ userId: z.string().min(1), target: tierTarget }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			await requireJobseeker(db, input.userId);
			await insertTier(db, input.userId, input.target);
			return { success: true };
		}),

	updateJobseekerReferralTier: adminProcedure
		.input(z.object({ id: z.string().min(1), target: tierTarget }))
		.handler(async ({ input, context }) => {
			await updateTier(context.db as AnyDb, input.id, input.target);
			return { success: true };
		}),

	deleteJobseekerReferralTier: adminProcedure.input(z.object({ id: z.string().min(1) })).handler(async ({ input, context }) => {
		await (context.db as AnyDb).delete(jobseekerReferralTiers).where(eq(jobseekerReferralTiers.id, input.id));
		return { success: true };
	}),

	listJobseekerReferralJoins: adminProcedure
		.input(z.object({ userId: z.string().min(1) }))
		.handler(async ({ input, context }) => listJoins(context.db as AnyDb, context.origin, input.userId)),

	/** Jobseekers ranked by how many people joined with their code in the period (Malaysia time). */
	getJobseekerReferralLeaderboard: adminProcedure
		.input(z.object({ period: z.enum(["all", "month", "week", "today"]).default("all") }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const joins = await countJoinsByReferrer(db, referralPeriodStart(input.period));
			// Most joins first; ties go to whoever got there first.
			const ranked = [...joins.entries()].sort((a, b) => b[1].joined - a[1].joined || a[1].last.localeCompare(b[1].last));
			const top = ranked.slice(0, 50);
			const [people, codes] = await Promise.all([
				loadPeople(db, context.origin, top.map(([id]) => id)),
				inChunks(top.map(([id]) => id), (chunk) =>
					db
						.select({ userId: jobseekerReferralCodes.userId, code: jobseekerReferralCodes.code })
						.from(jobseekerReferralCodes)
						.where(inArray(jobseekerReferralCodes.userId, chunk)),
				) as Promise<{ userId: string; code: string }[]>,
			]);
			return {
				rows: top.map(([userId, { joined }], i) => ({
					rank: i + 1,
					userId,
					name: people.get(userId)?.name ?? "",
					email: people.get(userId)?.email ?? "",
					avatarUrl: people.get(userId)?.avatarUrl ?? null,
					code: codes.find((c) => c.userId === userId)?.code ?? null,
					joined,
				})),
				totalJoined: ranked.reduce((sum, [, r]) => sum + r.joined, 0),
				codesWithJoins: ranked.length,
			};
		}),

	// ── Companies ─────────────────────────────────────────────────────────
	listEmployerReferrals: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const [companies, codes, referred, unclaimed, claims, rates] = (await Promise.all([
			db
				.select({ id: organization.id, name: organization.displayName, logo: organization.companyLogo, email: organization.email })
				.from(organization)
				.orderBy(desc(organization.createdAt))
				.limit(5000),
			db
				.select()
				.from(referralCodes)
				.where(and(isNull(referralCodes.agentId), isNull(referralCodes.archivedAt)))
				.orderBy(asc(referralCodes.createdAt)),
			db
				.select({ organizationId: referralRedemptions.referrerOrganizationId, n: count() })
				.from(referralRedemptions)
				.groupBy(referralRedemptions.referrerOrganizationId),
			db
				.select({
					organizationId: referralCommissions.beneficiaryOrganizationId,
					total: sql<number>`sum(${referralCommissions.commissionAmount})`,
				})
				.from(referralCommissions)
				.where(eq(referralCommissions.status, COMMISSION_STATUS.UNCLAIMED))
				.groupBy(referralCommissions.beneficiaryOrganizationId),
			db
				.select({ organizationId: referralClaims.organizationId, n: count() })
				.from(referralClaims)
				.where(inArray(referralClaims.status, OPEN_CLAIM_STATUSES))
				.groupBy(referralClaims.organizationId),
			loadRates(db),
		])) as AnyDb[];
		const codeOf = new Map<string, typeof referralCodes.$inferSelect>(codes.map((c: AnyDb) => [c.organizationId, c]));
		const mapOf = (rows: AnyDb[], field: string) => new Map<string, number>(rows.map((r) => [r.organizationId, Number(r[field])]));
		const referredOf = mapOf(referred, "n");
		const unclaimedOf = mapOf(unclaimed, "total");
		const claimsOf = mapOf(claims, "n");
		return {
			rates: rates as number[],
			companies: (companies as AnyDb[]).map((c) => {
				const code = codeOf.get(c.id);
				return {
					id: c.id as string,
					name: (c.name as string) ?? "",
					email: (c.email as string | null) ?? null,
					logoUrl: fileUrl(context.origin, c.logo),
					code: code?.code ?? null,
					active: Boolean(code?.isActive),
					commissionPercent: code && code.commissionPercent > 0 ? code.commissionPercent : null,
					referred: referredOf.get(c.id) ?? 0,
					unclaimedSen: unclaimedOf.get(c.id) ?? 0,
					openClaims: claimsOf.get(c.id) ?? 0,
				};
			}),
		};
	}),

	/** One company's referred companies. */
	getEmployerReferralDetails: adminProcedure
		.input(z.object({ organizationId: z.string() }))
		.handler(async ({ input, context }) => loadReferredCompanies(context.db as AnyDb, context.origin, input.organizationId)),

	/**
	 * Switch a company's referrals on (with a rate, and optionally its code)
	 * or off. Off is refused while it's still owed commission.
	 */
	toggleReferralActivation: adminProcedure
		.input(
			z.object({
				organizationId: z.string(),
				active: z.boolean(),
				commissionPercent: z.number().int().min(1).max(100).optional(),
				customCode: z.string().max(30).optional(),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const { organizationId, active } = input;
			const [org] = (await db
				.select({ name: organization.displayName })
				.from(organization)
				.where(eq(organization.id, organizationId))
				.limit(1)) as { name: string }[];
			if (!org) throw new ORPCError("NOT_FOUND", { message: "Company not found." });
			const existing = await loadPrimaryCode(db, organizationId);
			context.audit.set({
				organizationId,
				oldValues: { active: Boolean(existing?.isActive), code: existing?.code ?? null, commissionPercent: existing?.commissionPercent ?? null },
			});

			if (!active) {
				const [[owed], [open]] = await Promise.all([
					db
						.select({ total: sql<number>`coalesce(sum(${referralCommissions.commissionAmount}), 0)` })
						.from(referralCommissions)
						.where(
							and(
								eq(referralCommissions.beneficiaryOrganizationId, organizationId),
								eq(referralCommissions.status, COMMISSION_STATUS.UNCLAIMED),
							),
						),
					db
						.select({ n: count() })
						.from(referralClaims)
						.where(and(eq(referralClaims.organizationId, organizationId), inArray(referralClaims.status, OPEN_CLAIM_STATUSES))),
				]);
				if (Number(owed?.total ?? 0) > 0) bad(`This company still has RM ${(Number(owed.total) / 100).toFixed(2)} of commission to request.`);
				if (Number(open?.n ?? 0) > 0) bad("This company has a commission request that isn't finished.");
				await db.update(referralCodes).set({ isActive: false }).where(eq(referralCodes.organizationId, organizationId));
				return { active: false, code: existing?.code ?? null };
			}

			const rate = input.commissionPercent;
			if (!rate) bad("Choose a commission rate.");
			let code = cleanCompanyCode(input.customCode ?? "");
			if (input.customCode?.trim() && code.length < 3) bad("Use at least 3 letters or numbers.");
			if (code && code !== existing?.code) {
				const [taken] = await db
					.select({ id: referralCodes.id })
					.from(referralCodes)
					.where(
						and(sql`lower(${referralCodes.code}) = lower(${code})`, existing ? ne(referralCodes.id, existing.id) : undefined),
					)
					.limit(1);
				if (taken) bad("That code is taken. Choose a different one.");
			}
			if (existing) {
				code = code || existing.code;
				await db.batch([
					db.update(referralCodes).set({ code }).where(eq(referralCodes.id, existing.id)),
					// The company's agents' codes go on, and get the rate, with its own. Archived ones stay off.
					db
						.update(referralCodes)
						.set({ isActive: true, commissionPercent: rate })
						.where(and(eq(referralCodes.organizationId, organizationId), isNull(referralCodes.archivedAt))),
				]);
			} else {
				if (!code) {
					const prefix = cleanCompanyCode(org.name).replace(/[^A-Z0-9]/g, "").slice(0, 3) || "REF";
					code = `${prefix}-${String(1 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 9999)).padStart(4, "0")}`;
				}
				const inserted = await db
					.insert(referralCodes)
					.values({ id: crypto.randomUUID(), code, organizationId, isActive: true, commissionPercent: rate })
					.onConflictDoNothing()
					.returning({ id: referralCodes.id });
				if (!inserted[0]) bad("That code is taken. Choose a different one.");
			}
			return { active: true, code };
		}),

	/** The commission rates offered when switching a company on. */
	updateReferralTiers: adminProcedure
		.input(z.object({ rates: z.array(z.number().int().min(1).max(100)).min(1).max(10) }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const rates = [...new Set(input.rates)].sort((a, b) => a - b);
			// Old tiers are kept (commissions may point at them), switched off.
			await db.batch([
				db.update(referralTiers).set({ isActive: false }).where(eq(referralTiers.isActive, true)),
				...rates.map((rate, i) =>
					db.insert(referralTiers).values({
						id: crypto.randomUUID(),
						name: `Tier ${i + 1} (${rate}%)`,
						tierLevel: i + 1,
						commissionPercent: rate,
					}),
				),
			]);
			return { rates };
		}),

	// ── Commission requests ───────────────────────────────────────────────
	listEmployerCommissions: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const rows = (await db
			.select({ claim: referralClaims, companyName: organization.displayName, logo: organization.companyLogo, ssmNumber: organization.ssmNumber })
			.from(referralClaims)
			.leftJoin(organization, eq(organization.id, referralClaims.organizationId))
			.orderBy(desc(referralClaims.createdAt))
			.limit(1000)) as AnyDb[];
		const lines = (await inChunks(rows.map((r) => r.claim.id as string), (chunk) =>
			db
				.select({
					claimId: referralCommissions.claimId,
					companyName: organization.displayName,
					amountSen: referralCommissions.orderAmount,
					commissionSen: referralCommissions.commissionAmount,
					rate: referralCommissions.appliedCommissionRate,
					createdAt: referralCommissions.createdAt,
				})
				.from(referralCommissions)
				.leftJoin(organization, eq(organization.id, referralCommissions.referredOrganizationId))
				.where(inArray(referralCommissions.claimId, chunk)),
		)) as AnyDb[];
		return rows.map((r) => ({
			...toClaim(context.origin, r.claim),
			companyName: (r.companyName as string | null) ?? "",
			companyLogoUrl: fileUrl(context.origin, r.logo),
			ssmNumber: (r.ssmNumber as string | null) ?? null,
			lines: lines
				.filter((l) => l.claimId === r.claim.id)
				.map((l) => ({
					companyName: (l.companyName as string | null) ?? "",
					amountSen: l.amountSen as number,
					commissionSen: l.commissionSen as number,
					rate: l.rate as number,
					createdAt: toIso(l.createdAt),
				})),
		}));
	}),

	/** Approve a request, send it back for changes, or turn it down. */
	reviewEmployerCommission: adminProcedure
		.input(z.object({ claimId: z.string(), action: z.enum(["approve", "reject", "revision"]), notes: z.string().trim().max(1000).optional() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const claim = await loadClaim(db, input.claimId);
			context.audit.set({ organizationId: claim.organizationId, oldValues: { status: claim.status, claimNumber: claim.claimNumber } });
			const allowed: string[] =
				input.action === "reject"
					? [CLAIM_STATUS.AWAITING_INVOICE, CLAIM_STATUS.PENDING_REVIEW, CLAIM_STATUS.NEEDS_REVISION]
					: [CLAIM_STATUS.PENDING_REVIEW];
			if (!allowed.includes(claim.status)) bad("This request isn't waiting for that.");
			const notes = input.notes || null;
			if (input.action !== "approve" && !notes) bad("Say why, so the company knows what to do.");
			const status = { approve: CLAIM_STATUS.SENT_TO_FINANCE, reject: CLAIM_STATUS.REJECTED, revision: CLAIM_STATUS.NEEDS_REVISION }[input.action];
			await db.batch([
				db
					.update(referralClaims)
					.set({
						status,
						reviewedByAdminId: context.session.user.id,
						reviewedAt: sql`datetime('now')`,
						revisionNotes: input.action === "revision" ? notes : null,
						rejectionReason: input.action === "reject" ? notes : null,
						adminNotes: null,
					})
					.where(eq(referralClaims.id, claim.id)),
				// Turned down: the company can request that commission again.
				...(input.action === "reject" ? [releaseClaimLines(db, claim.id)] : []),
			]);
			return { success: true, status };
		}),

	/** An approved request has been paid (with Finance's receipt, if there is one). */
	markEmployerCommissionPaid: adminProcedure
		.input(
			z.object({
				claimId: z.string(),
				paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
				paymentReference: z.string().trim().min(1).max(100),
				proof: z.instanceof(File).optional(),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const claim = await loadClaim(db, input.claimId);
			context.audit.set({ organizationId: claim.organizationId, oldValues: { status: claim.status, claimNumber: claim.claimNumber } });
			if (claim.status !== CLAIM_STATUS.SENT_TO_FINANCE) bad("Approve this request first.");
			const proof = input.proof ? await saveReferralFile(context.storage, "receipts", claim.organizationId ?? "none", input.proof) : null;
			await db.batch([
				db
					.update(referralClaims)
					.set({
						status: CLAIM_STATUS.PAID,
						paidAt: input.paymentDate,
						payoutReference: input.paymentReference,
						paymentProofKey: proof?.key ?? null,
						paymentProofFileName: proof?.fileName ?? null,
						paidByAdminId: context.session.user.id,
					})
					.where(eq(referralClaims.id, claim.id)),
				db.update(referralCommissions).set({ status: COMMISSION_STATUS.PAID }).where(eq(referralCommissions.claimId, claim.id)),
			]);
			return { success: true };
		}),
};
