import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { organization, user } from "./auth";

// v1's referral tables (packages/db/src/schema/referrals.ts), with v1's table
// and column names. Changes from v1:
// - referral_commissions.order_id has no foreign key: v3 has no `orders`
//   (billing) yet. Nothing writes commissions until it does.
// - referral_claims.invoice_media_id / payment_proof_media_id keep v1's ids
//   for migrating but have no foreign key: v3 has no `medias` table (files
//   are storage keys), so new rows use invoice_key / payment_proof_key.

// ============================================
// Constants & Status Enums
// ============================================

export const COMMISSION_STATUS = {
	UNCLAIMED: "unclaimed",
	CLAIMED: "claimed",
	PAID: "paid",
	CANCELLED: "cancelled",
} as const;

export type CommissionStatus = (typeof COMMISSION_STATUS)[keyof typeof COMMISSION_STATUS];

export const CLAIM_STATUS = {
	AWAITING_INVOICE: "awaiting_invoice",
	PENDING_REVIEW: "pending_review",
	NEEDS_REVISION: "needs_revision",
	SENT_TO_FINANCE: "sent_to_finance",
	PAID: "paid",
	REJECTED: "rejected",
} as const;

export type ClaimStatus = (typeof CLAIM_STATUS)[keyof typeof CLAIM_STATUS];

// ============================================
// 1. Referral Tiers Table
// ============================================
// commission tiers
export const referralTiers = sqliteTable(
	"referral_tiers",
	{
		id: text("id").primaryKey(),
		name: text("name").notNull(), // e.g. "Tier 1 (Base 15%)", "Tier 2 (Silver 20%)", "Tier 3 (Gold 25%)"
		tierLevel: integer("tier_level").notNull(), // sorting order (1, 2, 3)
		minRevenue: integer("min_revenue").notNull().default(0), // in sen (e.g. 0)
		maxRevenue: integer("max_revenue"), // in sen (e.g. 499900 = RM 4,999; null = infinity)
		commissionPercent: integer("commission_percent").notNull(), // 15, 20, 25
		isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("idx_referral_tiers_level").on(table.tierLevel),
	]
);

// ============================================
// 2. Referral Agents Table (Company Agent OR Independent Agent)
// ============================================
// If organizationId IS NOT NULL -> Agent belongs to that company (commissions pool to company)
// If organizationId IS NULL     -> Independent Agent (direct with Admin / platform)
export const referralAgents = sqliteTable(
	"referral_agents",
	{
		id: text("id").primaryKey(),
		// null = Independent Agent | set = Company Agent
		organizationId: text("organization_id").references(() => organization.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		email: text("email"),
		phoneNumber: text("phone_number"),
		employeeId: text("employee_id"), // Optional company internal ID
		icOrPassport: text("ic_or_passport"), // Optional for independent agent verification

		// Payout bank info (used for independent agents or default company agent bank)
		bankName: text("bank_name"),
		bankAccountNumber: text("bank_account_number"),
		bankAccountHolder: text("bank_account_holder"),

		status: text("status").notNull().default("active"), // active, inactive
		notes: text("notes"),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("idx_referral_agents_org").on(table.organizationId),
		index("idx_referral_agents_status").on(table.status),
	]
);

// ============================================
// 3. Referral Codes Table
// ============================================
// Belongs to a Company OR an Independent Agent (or both: Company's Agent)
export const referralCodes = sqliteTable(
	"referral_codes",
	{
		id: text("id").primaryKey(),
		code: text("code").notNull().unique(),
		organizationId: text("organization_id").references(() => organization.id, { onDelete: "cascade" }),
		agentId: text("agent_id").references(() => referralAgents.id, { onDelete: "set null" }),
		totalRevenueGenerated: integer("total_revenue_generated").notNull().default(0), // in sen
		totalCommissionEarned: integer("total_commission_earned").notNull().default(0), // in sen
		totalReferredCompanies: integer("total_referred_companies").notNull().default(0),
		commissionPercent: integer("commission_percent").notNull().default(0),
		isActive: integer("is_active", { mode: "boolean" }).notNull().default(false),
		archivedAt: text("archived_at"),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("idx_referral_codes_org").on(table.organizationId),
		index("idx_referral_codes_agent").on(table.agentId),
		index("idx_referral_codes_code").on(table.code),
	]
);

// ============================================
// 4. Referral Redemptions Table
// ============================================
// Links newly registered client company to the code, referrer company, and/or agent
export const referralRedemptions = sqliteTable(
	"referral_redemptions",
	{
		id: text("id").primaryKey(),
		referralCodeId: text("referral_code_id")
			.notNull()
			.references(() => referralCodes.id, { onDelete: "cascade" }),
		referralCode: text("referral_code"),
		referrerOrganizationId: text("referrer_organization_id").references(() => organization.id, { onDelete: "cascade" }),
		agentId: text("agent_id").references(() => referralAgents.id, { onDelete: "set null" }),
		referredOrganizationId: text("referred_organization_id")
			.notNull()
			.unique()
			.references(() => organization.id, { onDelete: "cascade" }),
		registeredAt: text("registered_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
	},
	(table) => [
		index("idx_referral_redemptions_referred_org").on(table.referredOrganizationId),
		index("idx_referral_redemptions_referrer_org").on(table.referrerOrganizationId),
		index("idx_referral_redemptions_agent").on(table.agentId),
		index("idx_referral_redemptions_code").on(table.referralCodeId),
	]
);

// ============================================
// 5. Referral Claims Table (Invoices & Payout Requests)
// ============================================
// Created when a Company OR Independent Agent requests commission payout
export const referralClaims = sqliteTable(
	"referral_claims",
	{
		id: text("id").primaryKey(),
		claimNumber: text("claim_number").notNull().unique(),
		adviceNumber: text("advice_number"),
		organizationId: text("organization_id").references(() => organization.id, { onDelete: "cascade" }),
		agentId: text("agent_id").references(() => referralAgents.id, { onDelete: "set null" }),
		totalAmount: integer("total_amount").notNull(), // in sen
		claimedCompanyIds: text("claimed_company_ids"), // JSON string array of claimed company or redemption IDs
		invoiceMediaId: integer("invoice_media_id"), // v1's medias id; v3 uses invoice_key
		invoiceKey: text("invoice_key"), // v3: the invoice's storage key
		invoiceFileName: text("invoice_file_name"), // v3: the name it was uploaded with
		invoiceNumber: text("invoice_number"), // Billing invoice number(s) from claimed orders (IV-JBG...)
		bankName: text("bank_name").notNull(),
		bankAccountNumber: text("bank_account_number").notNull(),
		bankAccountHolder: text("bank_account_holder").notNull(),
		status: text("status").notNull().default(CLAIM_STATUS.PENDING_REVIEW),
		requestedByUserId: text("requested_by_user_id").references(() => user.id, { onDelete: "set null" }),
		requestedByName: text("requested_by_name"),
		reviewedByAdminId: text("reviewed_by_admin_id").references(() => user.id, { onDelete: "set null" }),
		reviewedAt: text("reviewed_at"),
		adminNotes: text("admin_notes"), // legacy; use revisionNotes / rejectionReason
		revisionNotes: text("revision_notes"),
		rejectionReason: text("rejection_reason"),

		// Payment Settlement Step (Admin uploads receipt from Finance)
		paymentProofMediaId: integer("payment_proof_media_id"), // v1's medias id; v3 uses payment_proof_key
		paymentProofKey: text("payment_proof_key"), // v3: the receipt's storage key
		paymentProofFileName: text("payment_proof_file_name"),
		payoutReference: text("payout_reference"),
		paidByAdminId: text("paid_by_admin_id").references(() => user.id, { onDelete: "set null" }),
		paidAt: text("paid_at"),

		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("idx_referral_claims_org").on(table.organizationId),
		index("idx_referral_claims_agent").on(table.agentId),
		index("idx_referral_claims_status").on(table.status),
	]
);

// ============================================
// 6. Referral Commissions Table (Line Items per Paid Order)
// ============================================
// Created automatically when a referred client pays for a plan/addon/order
export const referralCommissions = sqliteTable(
	"referral_commissions",
	{
		id: text("id").primaryKey(),
		orderId: text("order_id")
			.notNull()
			.unique(),
		referralCodeId: text("referral_code_id")
			.notNull()
			.references(() => referralCodes.id, { onDelete: "cascade" }),
		beneficiaryOrganizationId: text("beneficiary_organization_id").references(() => organization.id, { onDelete: "cascade" }),
		agentId: text("agent_id").references(() => referralAgents.id, { onDelete: "set null" }),
		referredOrganizationId: text("referred_organization_id") // client company that made the purchase
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		claimId: text("claim_id").references(() => referralClaims.id, { onDelete: "set null" }), // null when unclaimed, assigned when included in an invoice claim
		tierId: text("tier_id").references(() => referralTiers.id, { onDelete: "set null" }),
		appliedCommissionRate: integer("applied_commission_rate").notNull(), // e.g. 15, 20, 25 (%)
		cumulativeRevenueBeforeOrder: integer("cumulative_revenue_before_order").notNull().default(0),
		orderAmount: integer("order_amount").notNull(), // in sen
		commissionAmount: integer("commission_amount").notNull(), // in sen

		status: text("status").notNull().default(COMMISSION_STATUS.UNCLAIMED),

		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("idx_referral_commissions_beneficiary").on(table.beneficiaryOrganizationId),
		index("idx_referral_commissions_agent").on(table.agentId),
		index("idx_referral_commissions_claim").on(table.claimId),
		index("idx_referral_commissions_status").on(table.status),
		index("idx_referral_commissions_order").on(table.orderId),
	]
);

// ============================================
// 7. Jobseeker Referral Codes Table
// ============================================
// One code per jobseeker, switched on by an admin.
export const jobseekerReferralCodes = sqliteTable("jobseeker_referral_codes", {
	id: text("id").primaryKey(),
	code: text("code").notNull().unique(),
	userId: text("user_id")
		.notNull()
		.unique()
		.references(() => user.id, { onDelete: "cascade" }),
	isActive: integer("is_active", { mode: "boolean" }).notNull().default(false),
	createdAt: text("created_at")
		.default(sql`(datetime('now'))`)
		.notNull(),
	updatedAt: text("updated_at")
		.default(sql`(datetime('now'))`)
		.$onUpdate(() => sql`datetime('now')`)
		.notNull(),
});

// ============================================
// 8. Jobseeker Referral Redemptions Table
// ============================================
// Links a newly registered jobseeker to the jobseeker whose code they used (one referrer per user)
export const jobseekerReferralRedemptions = sqliteTable(
	"jobseeker_referral_redemptions",
	{
		id: text("id").primaryKey(),
		referralCodeId: text("referral_code_id")
			.notNull()
			.references(() => jobseekerReferralCodes.id, { onDelete: "cascade" }),
		referralCode: text("referral_code").notNull(),
		referrerUserId: text("referrer_user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		referredUserId: text("referred_user_id")
			.notNull()
			.unique()
			.references(() => user.id, { onDelete: "cascade" }),
		registeredAt: text("registered_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		// When the referred jobseeker was shown the welcome popup (shown once per account)
		welcomeSeenAt: text("welcome_seen_at"),
	},
	(table) => [
		index("idx_jobseeker_referral_redemptions_referrer").on(table.referrerUserId),
		index("idx_jobseeker_referral_redemptions_registered").on(table.registeredAt),
	]
);

// ============================================
// 9. Jobseeker Referral Milestones Table
// ============================================
// Referral targets per jobseeker (e.g. 100 sign-ups), set by an admin.
// Target only: rewards are handled manually by Marketing.
export const jobseekerReferralTiers = sqliteTable(
	"jobseeker_referral_tiers",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		target: integer("target").notNull(),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		uniqueIndex("jobseeker_referral_tiers_user_target_unique").on(table.userId, table.target),
	]
);
