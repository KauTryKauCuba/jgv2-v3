import { member, organization } from "@jobgiga-app/db/schema/auth";
import {
	CLAIM_STATUS,
	COMMISSION_STATUS,
	referralClaims,
	referralCodes,
	referralCommissions,
	referralRedemptions,
} from "@jobgiga-app/db/schema/referrals";
import { ORPCError } from "@orpc/server";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { ClaimStatusKey, CommissionLineStatus } from "../../shared/referrals";
import { toIso } from "../../shared/application-status";
import { inChunks } from "../jobs/queries";
import type { Storage } from "../storage/types";
import { extensionForMime, fileUrl } from "../uploads";
import { REFERRAL_FILE_MAX_BYTES, REFERRAL_FILE_TYPES } from "../../shared/referrals";

// v1's company referrals (packages/api/src/routers/company.ts and
// lib/referral-commission.ts). A company's own code has no agent_id; codes
// it assigns to people have one (and their own referral_agents row).
// Commissions come from what referred companies pay, so none appear until
// v3 has billing — recordReferralCommission is ready for it.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export type CompanyCodeRow = typeof referralCodes.$inferSelect;

/** The company's own current code (not an agent's, not an archived one). */
export async function loadPrimaryCode(db: AnyDb, organizationId: string): Promise<CompanyCodeRow | null> {
	const [row] = await db
		.select()
		.from(referralCodes)
		.where(and(eq(referralCodes.organizationId, organizationId), isNull(referralCodes.agentId), isNull(referralCodes.archivedAt)))
		.orderBy(desc(referralCodes.createdAt))
		.limit(1);
	return row ?? null;
}

/** A company code that can be used right now (v1's company.validateReferralCode rules). */
export async function findUsableCompanyCode(db: AnyDb, rawCode: string): Promise<CompanyCodeRow | null> {
	const code = rawCode.trim();
	if (!code) return null;
	const [row] = (await db
		.select()
		.from(referralCodes)
		.where(sql`lower(${referralCodes.code}) = lower(${code})`)
		.limit(1)) as CompanyCodeRow[];
	if (!row || row.archivedAt || !row.isActive) return null;
	// An agent's code stops with the company's own one.
	if (row.organizationId) {
		const primary = await loadPrimaryCode(db, row.organizationId);
		if (primary && !primary.isActive) return null;
	}
	return row;
}

/**
 * A new company signed up with a code: remember who referred it (v1's
 * recordReferralRedemption). v3 also skips someone registering their own
 * second company with their first one's code — that isn't a referral.
 */
export async function recordReferralRedemption(db: AnyDb, organizationId: string, rawCode: unknown, registeredByUserId: string) {
	if (typeof rawCode !== "string" || !rawCode.trim()) return;
	const code = await findUsableCompanyCode(db, rawCode);
	if (!code) return;
	if (code.organizationId) {
		const [ownTeam] = await db
			.select({ id: member.id })
			.from(member)
			.where(and(eq(member.organizationId, code.organizationId), eq(member.userId, registeredByUserId)))
			.limit(1);
		if (ownTeam) return;
	}
	const inserted = await db
		.insert(referralRedemptions)
		.values({
			id: crypto.randomUUID(),
			referralCodeId: code.id,
			referralCode: code.code,
			referrerOrganizationId: code.organizationId,
			agentId: code.agentId,
			referredOrganizationId: organizationId,
		})
		.onConflictDoNothing()
		.returning({ id: referralRedemptions.id });
	if (inserted[0]) {
		await db
			.update(referralCodes)
			.set({ totalReferredCompanies: sql`${referralCodes.totalReferredCompanies} + 1` })
			.where(eq(referralCodes.id, code.id));
	}
}

/**
 * v1's recordReferralCommissionForOrder: a company paid an order; the
 * company that referred it earns its code's percentage. Safe to call twice
 * for the same order. For v3's billing to call once an order is paid.
 */
export async function recordReferralCommission(db: AnyDb, order: { id: string; organizationId: string; amountSen: number }) {
	if (order.amountSen <= 0) return null;
	const [redemption] = (await db
		.select({ redemption: referralRedemptions, code: referralCodes })
		.from(referralRedemptions)
		.leftJoin(referralCodes, eq(referralCodes.id, referralRedemptions.referralCodeId))
		.where(eq(referralRedemptions.referredOrganizationId, order.organizationId))
		.limit(1)) as { redemption: typeof referralRedemptions.$inferSelect; code: CompanyCodeRow | null }[];
	if (!redemption) return null;
	// The code they used, if still on; else the referring company's current one.
	let code = redemption.code?.isActive ? redemption.code : null;
	if (!code && redemption.redemption.referrerOrganizationId) {
		const primary = await loadPrimaryCode(db, redemption.redemption.referrerOrganizationId);
		code = primary?.isActive ? primary : null;
	}
	if (!code || code.commissionPercent <= 0) return null;
	const commissionAmount = Math.round((order.amountSen * code.commissionPercent) / 100);
	const inserted = await db
		.insert(referralCommissions)
		.values({
			id: crypto.randomUUID(),
			orderId: order.id,
			referralCodeId: code.id,
			beneficiaryOrganizationId: redemption.redemption.referrerOrganizationId,
			agentId: redemption.redemption.agentId,
			referredOrganizationId: order.organizationId,
			appliedCommissionRate: code.commissionPercent,
			cumulativeRevenueBeforeOrder: code.totalRevenueGenerated,
			orderAmount: order.amountSen,
			commissionAmount,
			status: COMMISSION_STATUS.UNCLAIMED,
		})
		.onConflictDoNothing()
		.returning({ id: referralCommissions.id });
	if (!inserted[0]) return null;
	await db
		.update(referralCodes)
		.set({
			totalRevenueGenerated: sql`${referralCodes.totalRevenueGenerated} + ${order.amountSen}`,
			totalCommissionEarned: sql`${referralCodes.totalCommissionEarned} + ${commissionAmount}`,
		})
		.where(eq(referralCodes.id, code.id));
	return { id: inserted[0].id as string, commissionAmount };
}

/** Claims still being worked on. */
export const OPEN_CLAIM_STATUSES = [
	CLAIM_STATUS.AWAITING_INVOICE,
	CLAIM_STATUS.PENDING_REVIEW,
	CLAIM_STATUS.NEEDS_REVISION,
	CLAIM_STATUS.SENT_TO_FINANCE,
] as string[];

export type CommissionLine = {
	id: string;
	companyId: string;
	companyName: string;
	code: string | null;
	amountSen: number;
	commissionSen: number;
	rate: number;
	status: CommissionLineStatus;
	claimId: string | null;
	createdAt: string;
};

/** Every commission line this company has earned, newest first. */
export async function loadCommissionLines(db: AnyDb, organizationId: string): Promise<CommissionLine[]> {
	const rows = (await db
		.select({
			line: referralCommissions,
			companyName: organization.displayName,
			code: referralCodes.code,
			claimStatus: referralClaims.status,
		})
		.from(referralCommissions)
		.leftJoin(organization, eq(organization.id, referralCommissions.referredOrganizationId))
		.leftJoin(referralCodes, eq(referralCodes.id, referralCommissions.referralCodeId))
		.leftJoin(referralClaims, eq(referralClaims.id, referralCommissions.claimId))
		.where(eq(referralCommissions.beneficiaryOrganizationId, organizationId))
		.orderBy(desc(referralCommissions.createdAt))) as AnyDb[];
	return rows.map((r) => ({
		id: r.line.id,
		companyId: r.line.referredOrganizationId,
		companyName: r.companyName ?? "",
		code: r.code ?? null,
		amountSen: r.line.orderAmount,
		commissionSen: r.line.commissionAmount,
		rate: r.line.appliedCommissionRate,
		status:
			r.line.status === COMMISSION_STATUS.PAID
				? "paid"
				: r.line.status === COMMISSION_STATUS.CLAIMED
					? ((r.claimStatus as ClaimStatusKey | null) ?? "pending_review")
					: "unclaimed",
		claimId: r.line.claimId ?? null,
		createdAt: toIso(r.line.createdAt),
	}));
}

/** The companies it referred, newest first, with what each has spent and earned it. */
export async function loadReferredCompanies(db: AnyDb, origin: string, organizationId: string) {
	const [rows, lines] = await Promise.all([
		db
			.select({
				id: referralRedemptions.id,
				companyId: organization.id,
				name: organization.displayName,
				logo: organization.companyLogo,
				industry: organization.industryCategory,
				companySize: organization.companySize,
				ssmVerificationStatus: organization.ssmVerificationStatus,
				code: referralRedemptions.referralCode,
				joinedAt: referralRedemptions.registeredAt,
			})
			.from(referralRedemptions)
			.innerJoin(organization, eq(organization.id, referralRedemptions.referredOrganizationId))
			.where(eq(referralRedemptions.referrerOrganizationId, organizationId))
			.orderBy(desc(referralRedemptions.registeredAt)) as Promise<AnyDb[]>,
		loadCommissionLines(db, organizationId),
	]);
	return rows.map((r) => {
		const own = lines.filter((l) => l.companyId === r.companyId);
		return {
			id: r.id as string,
			companyId: r.companyId as string,
			name: (r.name as string) ?? "",
			logoUrl: fileUrl(origin, r.logo),
			industry: (r.industry as string | null) ?? null,
			companySize: (r.companySize as string | null) ?? null,
			verified: r.ssmVerificationStatus === "verified",
			code: (r.code as string | null) ?? null,
			joinedAt: toIso(r.joinedAt),
			spentSen: own.reduce((sum, l) => sum + l.amountSen, 0),
			commissionSen: own.reduce((sum, l) => sum + l.commissionSen, 0),
			lines: own,
		};
	});
}

/** A claim as the company and the superadmin see it. */
export function toClaim(origin: string, c: typeof referralClaims.$inferSelect) {
	return {
		id: c.id,
		claimNumber: c.claimNumber,
		adviceNumber: c.adviceNumber,
		amountSen: c.totalAmount,
		status: c.status as ClaimStatusKey,
		requestedByName: c.requestedByName,
		createdAt: toIso(c.createdAt),
		invoiceUrl: fileUrl(origin, c.invoiceKey),
		invoiceFileName: c.invoiceFileName,
		invoiceNumber: c.invoiceNumber,
		reviewedAt: c.reviewedAt ? toIso(c.reviewedAt) : null,
		revisionNotes: c.status === CLAIM_STATUS.NEEDS_REVISION ? (c.revisionNotes ?? c.adminNotes) : null,
		rejectionReason: c.status === CLAIM_STATUS.REJECTED ? (c.rejectionReason ?? c.adminNotes) : null,
		payoutReference: c.payoutReference,
		paidAt: c.paidAt,
		paymentProofUrl: fileUrl(origin, c.paymentProofKey),
		paymentProofFileName: c.paymentProofFileName,
	};
}

/** Amounts in sen: what can be requested now, what's being reviewed, approved, and paid. */
export async function loadCommissionTotals(db: AnyDb, organizationId: string) {
	const [lines, claims] = await Promise.all([
		db
			.select({ status: referralCommissions.status, total: sql<number>`coalesce(sum(${referralCommissions.commissionAmount}), 0)` })
			.from(referralCommissions)
			.where(eq(referralCommissions.beneficiaryOrganizationId, organizationId))
			.groupBy(referralCommissions.status) as Promise<{ status: string; total: number }[]>,
		db
			.select({ status: referralClaims.status, total: sql<number>`coalesce(sum(${referralClaims.totalAmount}), 0)`, n: sql<number>`count(*)` })
			.from(referralClaims)
			.where(eq(referralClaims.organizationId, organizationId))
			.groupBy(referralClaims.status) as Promise<{ status: string; total: number; n: number }[]>,
	]);
	const sumOf = (rows: { status: string; total: number }[], statuses: string[]) =>
		rows.filter((r) => statuses.includes(r.status)).reduce((sum, r) => sum + Number(r.total), 0);
	return {
		earnedSen: sumOf(lines, [COMMISSION_STATUS.UNCLAIMED, COMMISSION_STATUS.CLAIMED, COMMISSION_STATUS.PAID]),
		availableSen: sumOf(lines, [COMMISSION_STATUS.UNCLAIMED]),
		inReviewSen: sumOf(claims, [CLAIM_STATUS.AWAITING_INVOICE, CLAIM_STATUS.PENDING_REVIEW, CLAIM_STATUS.NEEDS_REVISION]),
		approvedSen: sumOf(claims, [CLAIM_STATUS.SENT_TO_FINANCE]),
		paidSen: sumOf(claims, [CLAIM_STATUS.PAID]),
		openClaims: claims.filter((c) => OPEN_CLAIM_STATUSES.includes(c.status)).reduce((sum, c) => sum + Number(c.n), 0),
	};
}

/** Gives a claim's lines back, so they can be requested again. */
export function releaseClaimLines(db: AnyDb, claimId: string) {
	return db
		.update(referralCommissions)
		.set({ claimId: null, status: COMMISSION_STATUS.UNCLAIMED, updatedAt: sql`datetime('now')` })
		.where(eq(referralCommissions.claimId, claimId));
}

/** Puts unclaimed lines on a claim. Someone else's request may have taken some first. */
export async function takeLinesForClaim(db: AnyDb, claimId: string, lineIds: string[]) {
	await inChunks(lineIds, async (chunk) => {
		await db
			.update(referralCommissions)
			.set({ claimId, status: COMMISSION_STATUS.CLAIMED, updatedAt: sql`datetime('now')` })
			.where(and(inArray(referralCommissions.id, chunk), eq(referralCommissions.status, COMMISSION_STATUS.UNCLAIMED)));
		return [];
	});
	const [row] = await db
		.select({ total: sql<number>`coalesce(sum(${referralCommissions.commissionAmount}), 0)` })
		.from(referralCommissions)
		.where(eq(referralCommissions.claimId, claimId));
	return Number(row?.total ?? 0);
}

// ── Files: the company's invoice, and JobGiga's payment receipt ───────────
// Private (lib/storage/file-access.ts): the company's Owners and Admins, and platform admins.

export async function saveReferralFile(
	storage: Storage | undefined,
	kind: "invoices" | "receipts",
	organizationId: string,
	file: File,
): Promise<{ key: string; fileName: string }> {
	const type = file.type.split(";")[0]!.trim().toLowerCase();
	if (!REFERRAL_FILE_TYPES.includes(type)) throw new ORPCError("BAD_REQUEST", { message: "Upload a PDF or a picture (JPG, PNG, WebP)." });
	if (file.size === 0) throw new ORPCError("BAD_REQUEST", { message: "That file is empty." });
	if (file.size > REFERRAL_FILE_MAX_BYTES) throw new ORPCError("BAD_REQUEST", { message: "File too large. Maximum size: 10MB." });
	if (!storage) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "File storage isn't set up." });
	const key = `referral-${kind}/${organizationId}/${crypto.randomUUID()}.${extensionForMime(type)}`;
	await storage.save(key, new Uint8Array(await file.arrayBuffer()), type);
	return { key, fileName: file.name.slice(0, 200) || "file" };
}
