import { organization, user } from "@jobgiga-app/db/schema/auth";
import { PROMO_CAMPAIGN, PROMO_STATUS, PROMO_TYPE, promoGrants } from "@jobgiga-app/db/schema/promo-grants";
import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure } from "../index";
import { toIso } from "../shared/application-status";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's promo grants (packages/api/src/lib/promo-grants.ts and the admin
// calls), under v1's names. Added to adminRouter. v3 has no billing yet, so
// a grant is only recorded — the free ad credit and the discount (v1's
// add-ons and checkout) have nothing to apply to. Different from v1: its ad
// launches had fixed dates (June–July 2026, over now), so every grant here
// runs 14 days from the day it's given, as v1's unlimited job posts do.

const GRANTABLE = [PROMO_TYPE.COMPANY_ADS_LAUNCH, PROMO_TYPE.JOB_ADS_LAUNCH, PROMO_TYPE.JOB_POSTING_UNLIMITED] as const;

const DAYS: Record<(typeof GRANTABLE)[number], number> = {
	[PROMO_TYPE.COMPANY_ADS_LAUNCH]: PROMO_CAMPAIGN.COMPANY_ADS_FREE_DAYS,
	[PROMO_TYPE.JOB_ADS_LAUNCH]: PROMO_CAMPAIGN.JOB_ADS_FREE_DAYS,
	[PROMO_TYPE.JOB_POSTING_UNLIMITED]: PROMO_CAMPAIGN.JOB_POSTING_UNLIMITED_DAYS,
};
const DISCOUNT: Record<(typeof GRANTABLE)[number], number | null> = {
	[PROMO_TYPE.COMPANY_ADS_LAUNCH]: PROMO_CAMPAIGN.COMPANY_ADS_DISCOUNT_PERCENT,
	[PROMO_TYPE.JOB_ADS_LAUNCH]: PROMO_CAMPAIGN.JOB_ADS_DISCOUNT_PERCENT,
	[PROMO_TYPE.JOB_POSTING_UNLIMITED]: null,
};

/** v1 moved these along with a cron; here it's read off the dates. */
function statusNow(row: { status: string; startsAt: string; endsAt: string }, now: string) {
	if (row.status === PROMO_STATUS.REVOKED) return PROMO_STATUS.REVOKED;
	if (row.endsAt < now) return PROMO_STATUS.EXPIRED;
	return row.startsAt <= now ? PROMO_STATUS.ACTIVE : PROMO_STATUS.SCHEDULED;
}

export const adminPromoProcedures = {
	listPromoGrants: adminProcedure.handler(async ({ context }) => {
		const now = new Date().toISOString();
		const rows = (await (context.db as AnyDb)
			.select({ grant: promoGrants, companyName: organization.displayName, adminName: user.name, adminEmail: user.email })
			.from(promoGrants)
			.innerJoin(organization, eq(organization.id, promoGrants.organizationId))
			.leftJoin(user, eq(user.id, promoGrants.grantedByAdminId))
			.orderBy(desc(promoGrants.grantedAt))) as AnyDb[];
		return rows.map(({ grant, companyName, adminName, adminEmail }) => ({
			id: grant.id as string,
			organizationId: grant.organizationId as string,
			companyName: companyName as string,
			promoType: grant.promoType as string,
			status: statusNow(grant, now),
			grantedAt: toIso(grant.grantedAt),
			startsAt: toIso(grant.startsAt),
			endsAt: toIso(grant.endsAt),
			discountPercent: (grant.discountPercent as number | null) ?? null,
			grantedBy: ((adminName as string | null) || (adminEmail as string | null)) ?? null,
		}));
	}),

	/** Companies to give one to, by name. */
	listEmployersForPromo: adminProcedure.input(z.object({ search: z.string().trim().max(40).default("") })).handler(async ({ context, input }) => {
		const term = `%${input.search}%`;
		const rows = (await (context.db as AnyDb)
			.select({ id: organization.id, name: organization.displayName, email: organization.email })
			.from(organization)
			.where(
				and(
					ne(organization.status, "suspended"),
					input.search ? or(sql`${organization.displayName} like ${term}`, sql`${organization.email} like ${term}`) : undefined,
				),
			)
			.orderBy(asc(organization.displayName))
			.limit(10)) as { id: string; name: string; email: string | null }[];
		return rows;
	}),

	grantPromos: adminProcedure
		.input(z.object({ organizationId: z.string().min(1), promoTypes: z.array(z.enum(GRANTABLE)).min(1).max(GRANTABLE.length) }))
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const [company] = await db.select({ id: organization.id }).from(organization).where(eq(organization.id, input.organizationId)).limit(1);
			if (!company) throw new ORPCError("NOT_FOUND", { message: "Company not found." });
			const now = new Date();
			const granted: string[] = [];
			const skipped: string[] = [];
			for (const promoType of [...new Set(input.promoTypes)]) {
				const [existing] = (await db
					.select()
					.from(promoGrants)
					.where(
						and(
							eq(promoGrants.organizationId, input.organizationId),
							eq(promoGrants.promoType, promoType),
							ne(promoGrants.status, PROMO_STATUS.REVOKED),
						),
					)
					.orderBy(desc(promoGrants.grantedAt))
					.limit(1)) as (typeof promoGrants.$inferSelect)[];
				if (existing) {
					// v1: an ad launch is once per company; unlimited job posts start again.
					if (promoType !== PROMO_TYPE.JOB_POSTING_UNLIMITED) {
						skipped.push(promoType);
						continue;
					}
					await db.update(promoGrants).set({ status: PROMO_STATUS.REVOKED }).where(eq(promoGrants.id, existing.id));
				}
				const endsAt = new Date(now.getTime() + DAYS[promoType] * 24 * 60 * 60 * 1000).toISOString();
				await db.insert(promoGrants).values({
					id: crypto.randomUUID(),
					organizationId: input.organizationId,
					promoType,
					grantedByAdminId: context.session.user.id,
					grantedAt: now.toISOString(),
					startsAt: now.toISOString(),
					endsAt,
					// v1: the discount starts once the free days are over.
					discountUnlocksAt: DISCOUNT[promoType] ? endsAt : null,
					discountPercent: DISCOUNT[promoType],
					status: PROMO_STATUS.ACTIVE,
				});
				granted.push(promoType);
			}
			context.audit.set({ organizationId: input.organizationId, resourceId: input.organizationId, newValues: { granted, skipped } });
			return { granted, skipped };
		}),

	revokePromoGrant: adminProcedure.input(z.object({ grantId: z.string().min(1) })).handler(async ({ context, input }) => {
		const [row] = (await (context.db as AnyDb)
			.update(promoGrants)
			.set({ status: PROMO_STATUS.REVOKED })
			.where(and(eq(promoGrants.id, input.grantId), ne(promoGrants.status, PROMO_STATUS.REVOKED)))
			.returning({ organizationId: promoGrants.organizationId, promoType: promoGrants.promoType })) as {
			organizationId: string;
			promoType: string;
		}[];
		if (!row) throw new ORPCError("NOT_FOUND", { message: "That grant was already revoked." });
		context.audit.set({ organizationId: row.organizationId, oldValues: { promoType: row.promoType }, newValues: { status: PROMO_STATUS.REVOKED } });
		return { ok: true };
	}),
};
