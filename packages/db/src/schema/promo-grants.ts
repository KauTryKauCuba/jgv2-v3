import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { organization, user } from "./auth";

// v1's promo_grants (packages/db/src/schema/promo-grants.ts), unchanged. v3
// has no billing yet, so a grant is recorded but has nothing to unlock: ads
// are already free and job posts unlimited.

// ============================================
// Promo Grant Constants
// ============================================

export const PROMO_TYPE = {
	COMPANY_ADS_LAUNCH: "company_ads_launch",
	JOB_ADS_LAUNCH: "job_ads_launch",
	JOB_POSTING_UNLIMITED: "job_posting_unlimited",
	// System-issued at registration; employer redeems it themselves (no admin,
	// no auto-activation). See grantRegistrationFreemiumCredit in promo-grants.ts (lib).
	REGISTRATION_FREEMIUM_CREDIT: "registration_freemium_credit",
} as const;

export type PromoType = (typeof PROMO_TYPE)[keyof typeof PROMO_TYPE];

export const PROMO_STATUS = {
	SCHEDULED: "scheduled",
	ACTIVE: "active",
	EXPIRED: "expired",
	REVOKED: "revoked",
} as const;

export type PromoStatus = (typeof PROMO_STATUS)[keyof typeof PROMO_STATUS];

// Fixed campaign constants (MYT = UTC+8)
export const PROMO_CAMPAIGN = {
	COMPANY_ADS_LAUNCH_START: "2026-06-23T00:00:00+08:00",
	COMPANY_ADS_FREE_DAYS: 14,
	JOB_ADS_LAUNCH_START: "2026-06-25T00:00:00+08:00",
	JOB_ADS_FREE_DAYS: 14,
	// Rolling window: computed from grant time, not a fixed campaign date (see
	// campaignDatesFor in promo-grants.ts lib) — kept here alongside the other
	// campaign constants for consistency.
	JOB_POSTING_UNLIMITED_DAYS: 14,
	COMPANY_ADS_DISCOUNT_PERCENT: 50,
	JOB_ADS_DISCOUNT_PERCENT: 30,
	// Represents "unlimited" in effectiveJobLimit (9999 avoids null-handling everywhere)
	JOB_POSTING_UNLIMITED_VALUE: 9999,
} as const;

// ============================================
// Promo Grants Table
// ============================================
// One row per org × promo type. Admin grants after employer signup.
// Unique constraint on (organization_id, promo_type) for non-revoked rows
// prevents duplicate active grants; revoked rows are retained for audit.

export const promoGrants = sqliteTable(
	"promo_grants",
	{
		id: text("id").primaryKey(),
		organizationId: text("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		promoType: text("promo_type").notNull(),
		// null for system-issued grants (e.g. registration_freemium_credit) that
		// have no admin in the loop
		grantedByAdminId: text("granted_by_admin_id").references(() => user.id, { onDelete: "restrict" }),
		grantedAt: text("granted_at").notNull(),
		startsAt: text("starts_at").notNull(),
		endsAt: text("ends_at").notNull(),
		// null for job_posting_unlimited; startsAt + freeDays for ads promos
		discountUnlocksAt: text("discount_unlocks_at"),
		// 50 | 30 | null (job_posting_unlimited has no discount)
		discountPercent: integer("discount_percent"),
		// set by cron when free ad credit is deposited via grantAddon
		creditGrantedAt: text("credit_granted_at"),
		// set at checkout when one-time discount is consumed
		discountConsumedAt: text("discount_consumed_at"),
		// set when the employer redeems a self-service grant (registration_freemium_credit)
		activatedAt: text("activated_at"),
		status: text("status").notNull().default(PROMO_STATUS.SCHEDULED),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
	},
	(table) => [
		index("promoGrants_organizationId_idx").on(table.organizationId),
		index("promoGrants_status_idx").on(table.status),
		index("promoGrants_promoType_idx").on(table.promoType),
	],
);
