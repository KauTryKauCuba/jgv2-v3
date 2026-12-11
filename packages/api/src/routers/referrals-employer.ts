import {
	CLAIM_STATUS,
	referralAgents,
	referralClaims,
	referralCodes,
	referralRedemptions,
} from "@jobgiga-app/db/schema/referrals";
import { ORPCError } from "@orpc/server";
import { and, count, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, publicProcedure } from "../index";
import { loadEmployerAccess } from "../lib/employer/dashboard";
import {
	findUsableCompanyCode,
	loadCommissionLines,
	loadCommissionTotals,
	loadPrimaryCode,
	loadReferredCompanies,
	releaseClaimLines,
	saveReferralFile,
	takeLinesForClaim,
	toClaim,
} from "../lib/referrals/company";
import { cleanCompanyCode } from "../shared/referrals";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's company referral calls (packages/api/src/routers/company.ts), under
// v1's names. Added to employerRouter. Owners and Admins only, like the
// navbar's Tools menu that leads here.
//
// Different from v1 on purpose:
// - The amount of a payout request is always worked out here. v1 trusted
//   the amount the browser sent.
// - Removing someone's code that has been used archives it. v1 deleted it,
//   which deleted those companies' referral and commission records too.

type Ctx = { db?: unknown; session: { user: { id: string; name?: string | null } }; activeOrganizationId?: string | null };

async function requireFullAccess(context: Ctx) {
	const access = await loadEmployerAccess(context.db as AnyDb, context.session.user.id, context.activeOrganizationId);
	if (!access) throw new ORPCError("NOT_FOUND", { message: "No active company." });
	if (!access.fullAccess) throw new ORPCError("FORBIDDEN", { message: "Only an Owner or Admin can manage referrals." });
	return access;
}

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}

async function codeExists(db: AnyDb, code: string) {
	const [row] = await db
		.select({ organizationId: referralCodes.organizationId })
		.from(referralCodes)
		.where(sql`lower(${referralCodes.code}) = lower(${code})`)
		.limit(1);
	return (row ?? null) as { organizationId: string | null } | null;
}

async function loadOwnClaim(db: AnyDb, organizationId: string, claimId: string) {
	const [claim] = await db
		.select()
		.from(referralClaims)
		.where(and(eq(referralClaims.id, claimId), eq(referralClaims.organizationId, organizationId)))
		.limit(1);
	if (!claim) throw new ORPCError("NOT_FOUND", { message: "Request not found." });
	return claim as typeof referralClaims.$inferSelect;
}

export const employerReferralProcedures = {
	/** Is this company referral code usable? (The /ref/<code> link, before signing up.) */
	validateReferralCode: publicProcedure.input(z.object({ code: z.string().max(100) })).handler(async ({ input, context }) => {
		const row = await findUsableCompanyCode(context.db as AnyDb, input.code);
		return row ? { valid: true as const, code: row.code } : { valid: false as const, code: null };
	}),

	/** The Refer a company page: the company's code, and its totals. */
	referralSummary: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const { organizationId } = await requireFullAccess(context);
		const primary = await loadPrimaryCode(db, organizationId);
		if (!primary?.isActive) return { active: false as const };
		const [totals, [referred]] = await Promise.all([
			loadCommissionTotals(db, organizationId),
			db.select({ n: count() }).from(referralRedemptions).where(eq(referralRedemptions.referrerOrganizationId, organizationId)),
		]);
		return {
			active: true as const,
			code: primary.code,
			commissionPercent: primary.commissionPercent,
			totalReferred: Number(referred?.n ?? 0),
			totals,
		};
	}),

	/** Change the company's own code. One that's been used is kept for the companies that used it. */
	updateReferralCode: protectedProcedure
		.input(z.object({ code: z.string().min(3).max(30) }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const { organizationId } = await requireFullAccess(context);
			const code = cleanCompanyCode(input.code);
			if (code.length < 3) bad("Use at least 3 letters or numbers.");
			const primary = await loadPrimaryCode(db, organizationId);
			if (!primary?.isActive) bad("Referrals aren't switched on for this company yet.");
			if (primary.code === code) return { success: true, code };
			const taken = await codeExists(db, code);
			// Only changing upper/lower case of the current code isn't a clash.
			if (taken && primary.code.toUpperCase() !== code) {
				bad(
					taken.organizationId === organizationId
						? "You've used that code before. Choose a different one."
						: "That code is taken. Choose a different one.",
				);
			}
			const [used] = await db
				.select({ n: count() })
				.from(referralRedemptions)
				.where(eq(referralRedemptions.referralCodeId, primary.id));
			if (Number(used?.n ?? 0) > 0 && primary.code.toUpperCase() !== code) {
				await db.batch([
					db.update(referralCodes).set({ archivedAt: sql`datetime('now')` }).where(eq(referralCodes.id, primary.id)),
					db.insert(referralCodes).values({
						id: crypto.randomUUID(),
						code,
						organizationId,
						isActive: true,
						commissionPercent: primary.commissionPercent,
					}),
				]);
			} else {
				await db.update(referralCodes).set({ code }).where(eq(referralCodes.id, primary.id));
			}
			return { success: true, code };
		}),

	/** Codes given to the company's own people (or agents), so it can see who referred whom. */
	listAssignedReferralCodes: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const { organizationId } = await requireFullAccess(context);
		const rows = (await db
			.select({ code: referralCodes, name: referralAgents.name, email: referralAgents.email, phone: referralAgents.phoneNumber })
			.from(referralCodes)
			.innerJoin(referralAgents, eq(referralAgents.id, referralCodes.agentId))
			.where(and(eq(referralCodes.organizationId, organizationId), isNull(referralCodes.archivedAt)))
			.orderBy(desc(referralCodes.createdAt))) as AnyDb[];
		return rows.map((r) => ({
			id: r.code.id as string,
			name: r.name as string,
			email: (r.email as string | null) ?? null,
			phone: (r.phone as string | null) ?? null,
			code: r.code.code as string,
			totalReferred: r.code.totalReferredCompanies as number,
			commissionEarnedSen: r.code.totalCommissionEarned as number,
		}));
	}),

	createAssignedReferralCode: protectedProcedure
		.input(
			z.object({
				name: z.string().trim().min(1).max(120),
				email: z.string().trim().email().max(254).optional().or(z.literal("")),
				phone: z.string().trim().max(30).optional(),
				code: z.string().max(30).optional(),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const { organizationId } = await requireFullAccess(context);
			const primary = await loadPrimaryCode(db, organizationId);
			if (!primary?.isActive || primary.commissionPercent <= 0) bad("Referrals aren't switched on for this company yet.");
			let code = cleanCompanyCode(input.code ?? "");
			if (input.code?.trim() && code.length < 3) bad("Use at least 3 letters or numbers.");
			if (!code) {
				const prefix = cleanCompanyCode(input.name).replace(/[^A-Z0-9]/g, "").slice(0, 3) || "AGT";
				const suffix = String(1 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 9999)).padStart(4, "0");
				code = `${prefix}-${suffix}`;
			}
			if (await codeExists(db, code)) bad("That code is taken. Choose a different one.");
			const agentId = crypto.randomUUID();
			await db.batch([
				db.insert(referralAgents).values({
					id: agentId,
					organizationId,
					name: input.name,
					email: input.email || null,
					phoneNumber: input.phone || null,
				}),
				db.insert(referralCodes).values({
					id: crypto.randomUUID(),
					code,
					organizationId,
					agentId,
					isActive: true,
					commissionPercent: primary.commissionPercent,
				}),
			]);
			return { success: true, code };
		}),

	deleteAssignedReferralCode: protectedProcedure.input(z.object({ codeId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const { organizationId } = await requireFullAccess(context);
		const [row] = (await db
			.select()
			.from(referralCodes)
			.where(and(eq(referralCodes.id, input.codeId), eq(referralCodes.organizationId, organizationId), isNotNull(referralCodes.agentId)))
			.limit(1)) as (typeof referralCodes.$inferSelect)[];
		if (!row?.agentId) throw new ORPCError("NOT_FOUND", { message: "Code not found." });
		const [used] = await db.select({ n: count() }).from(referralRedemptions).where(eq(referralRedemptions.referralCodeId, row.id));
		if (Number(used?.n ?? 0) > 0) {
			await db.batch([
				db.update(referralCodes).set({ archivedAt: sql`datetime('now')`, isActive: false }).where(eq(referralCodes.id, row.id)),
				db.update(referralAgents).set({ status: "inactive" }).where(eq(referralAgents.id, row.agentId)),
			]);
		} else {
			await db.batch([
				db.delete(referralCodes).where(eq(referralCodes.id, row.id)),
				db.delete(referralAgents).where(eq(referralAgents.id, row.agentId)),
			]);
		}
		return { success: true };
	}),

	listReferredCompanies: protectedProcedure.handler(async ({ context }) => {
		const { organizationId } = await requireFullAccess(context);
		return loadReferredCompanies(context.db as AnyDb, context.origin, organizationId);
	}),

	/** Ask JobGiga to pay out commission: the chosen lines, or everything unclaimed. */
	requestCommissionPayout: protectedProcedure
		.input(
			z.object({
				lineIds: z.array(z.string()).max(500).optional(),
				invoice: z.instanceof(File).optional(),
				invoiceNumber: z.string().trim().max(60).optional(),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const { organizationId } = await requireFullAccess(context);
			const unclaimed = (await loadCommissionLines(db, organizationId)).filter((l) => l.status === "unclaimed");
			const chosen = input.lineIds?.length ? unclaimed.filter((l) => input.lineIds!.includes(l.id)) : unclaimed;
			if (chosen.length === 0) bad("There's no commission to request yet.");

			const invoice = input.invoice ? await saveReferralFile(context.storage, "invoices", organizationId, input.invoice) : null;
			const id = crypto.randomUUID();
			// CR-000001, CR-000002, … If two requests pick the same number at
			// once, the unique claim_number refuses the second, which tries again.
			let claimNumber = "";
			for (let attempt = 0; attempt < 3 && !claimNumber; attempt++) {
				const [last] = await db
					.select({ n: sql<number>`coalesce(max(cast(substr(${referralClaims.claimNumber}, 4) as integer)), 0)` })
					.from(referralClaims)
					.where(sql`${referralClaims.claimNumber} like 'CR-%'`);
				const sequence = String(Number(last?.n ?? 0) + 1).padStart(6, "0");
				const inserted = await db
					.insert(referralClaims)
					.values({
						id,
						claimNumber: `CR-${sequence}`,
						adviceNumber: `CA-${sequence}`,
						organizationId,
						totalAmount: 0,
						claimedCompanyIds: JSON.stringify([...new Set(chosen.map((l) => l.companyId))]),
						invoiceKey: invoice?.key ?? null,
						invoiceFileName: invoice?.fileName ?? null,
						invoiceNumber: input.invoiceNumber || null,
						// v1: where to pay is on the invoice.
						bankName: "Refer to invoice",
						bankAccountNumber: "Refer to invoice",
						bankAccountHolder: "Refer to invoice",
						status: invoice ? CLAIM_STATUS.PENDING_REVIEW : CLAIM_STATUS.AWAITING_INVOICE,
						requestedByName: context.session.user.name || null,
						requestedByUserId: context.session.user.id,
					})
					.onConflictDoNothing()
					.returning({ claimNumber: referralClaims.claimNumber });
				claimNumber = inserted[0]?.claimNumber ?? "";
			}
			if (!claimNumber) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "Couldn't make the request. Please try again." });
			const totalAmount = await takeLinesForClaim(db, id, chosen.map((l) => l.id));
			if (totalAmount <= 0) {
				await db.delete(referralClaims).where(eq(referralClaims.id, id));
				if (invoice) await context.storage?.delete(invoice.key).catch(() => {});
				bad("There's no commission to request yet.");
			}
			await db.update(referralClaims).set({ totalAmount }).where(eq(referralClaims.id, id));
			return { success: true, claimId: id, claimNumber, amountSen: totalAmount };
		}),

	listCommissionClaims: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const { organizationId } = await requireFullAccess(context);
		const [claims, lines] = await Promise.all([
			db.select().from(referralClaims).where(eq(referralClaims.organizationId, organizationId)).orderBy(desc(referralClaims.createdAt)) as Promise<
				(typeof referralClaims.$inferSelect)[]
			>,
			loadCommissionLines(db, organizationId),
		]);
		return claims.map((c) => ({ ...toClaim(context.origin, c), lines: lines.filter((l) => l.claimId === c.id) }));
	}),

	/** The invoice for a request that's waiting for one (or was sent back). */
	uploadClaimInvoice: protectedProcedure
		.input(z.object({ claimId: z.string(), invoice: z.instanceof(File), invoiceNumber: z.string().trim().max(60).optional() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const { organizationId } = await requireFullAccess(context);
			const claim = await loadOwnClaim(db, organizationId, input.claimId);
			if (claim.status !== CLAIM_STATUS.AWAITING_INVOICE && claim.status !== CLAIM_STATUS.NEEDS_REVISION) {
				bad("This request doesn't need an invoice.");
			}
			const file = await saveReferralFile(context.storage, "invoices", organizationId, input.invoice);
			await db
				.update(referralClaims)
				.set({
					invoiceKey: file.key,
					invoiceFileName: file.fileName,
					...(input.invoiceNumber ? { invoiceNumber: input.invoiceNumber } : {}),
					status: CLAIM_STATUS.PENDING_REVIEW,
					revisionNotes: null,
					adminNotes: null,
				})
				.where(eq(referralClaims.id, claim.id));
			if (claim.invoiceKey) await context.storage?.delete(claim.invoiceKey).catch(() => {});
			return { success: true };
		}),

	/** Cancel a request JobGiga hasn't approved; its commission can be requested again. */
	cancelCommissionClaim: protectedProcedure.input(z.object({ claimId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const { organizationId } = await requireFullAccess(context);
		const claim = await loadOwnClaim(db, organizationId, input.claimId);
		const cancellable: string[] = [CLAIM_STATUS.AWAITING_INVOICE, CLAIM_STATUS.PENDING_REVIEW, CLAIM_STATUS.NEEDS_REVISION];
		if (!cancellable.includes(claim.status)) bad("This request can't be cancelled anymore.");
		await db.batch([releaseClaimLines(db, claim.id), db.delete(referralClaims).where(eq(referralClaims.id, claim.id))]);
		if (claim.invoiceKey) await context.storage?.delete(claim.invoiceKey).catch(() => {});
		return { success: true };
	}),
};
