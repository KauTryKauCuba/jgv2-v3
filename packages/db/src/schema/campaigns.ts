import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// The redesign's reward campaigns (campaigns, campaign_rewards,
// campaign_voucher_codes, campaign_claims), in v1's style — v1 has none. A
// superadmin offers employers and/or jobseekers a reward for verifying their
// phone number: a voucher code from an uploaded stock, or a lucky-draw entry.
// Times that are compared (starts/ends, drawn, announced, reviewed, seen) are
// ISO strings ("2026-12-04T16:00:00.000Z"), like ads.starts_at.

export const campaigns = sqliteTable(
	"campaigns",
	{
		id: text("id").primaryKey(),
		name: text("name").notNull(),
		// What earns the reward — for now only "phone_verified".
		trigger: text("trigger").notNull().default("phone_verified"),
		// draft | live | paused | ended
		status: text("status").notNull().default("draft"),
		// Every reward waits for a superadmin before it's given (or a winner announced).
		needsApproval: integer("needs_approval", { mode: "boolean" }).notNull().default(true),
		// Optional window, set as whole days in Malaysia time (ISO instants).
		startsAt: text("starts_at"),
		endsAt: text("ends_at"),
		terms: text("terms").notNull().default(""),
		createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
		endedAt: text("ended_at"),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [index("campaigns_status_idx").on(table.status)],
);

// One per side of a campaign.
export const campaignRewards = sqliteTable(
	"campaign_rewards",
	{
		id: text("id").primaryKey(),
		campaignId: text("campaign_id")
			.notNull()
			.references(() => campaigns.id, { onDelete: "cascade" }),
		// employer | jobseeker
		audience: text("audience").notNull(),
		enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
		// voucher | draw
		type: text("type").notNull().default("voucher"),
		// What they get / the prize, e.g. "RM5 Touch 'n Go eWallet voucher".
		title: text("title").notNull().default(""),
		// How to use the voucher, or more about the prize.
		details: text("details").notNull().default(""),
		// What one voucher costs, for the budget figure. Optional.
		valueRm: real("value_rm"),
		winnerCount: integer("winner_count").notNull().default(1),
		drawnAt: text("drawn_at"),
		announcedAt: text("announced_at"),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [unique("campaign_rewards_campaign_audience_unique").on(table.campaignId, table.audience)],
);

export const campaignVoucherCodes = sqliteTable(
	"campaign_voucher_codes",
	{
		id: text("id").primaryKey(),
		rewardId: text("reward_id")
			.notNull()
			.references(() => campaignRewards.id, { onDelete: "cascade" }),
		code: text("code").notNull(),
		// The partner's own expiry (last valid day, YYYY-MM-DD). Expired codes aren't handed out.
		expiresOn: text("expires_on"),
		claimId: text("claim_id").unique(),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
	},
	(table) => [
		unique("campaign_voucher_codes_reward_code_unique").on(table.rewardId, table.code),
		index("campaign_voucher_codes_reward_claim_idx").on(table.rewardId, table.claimId),
	],
);

export const campaignClaims = sqliteTable(
	"campaign_claims",
	{
		id: text("id").primaryKey(),
		campaignId: text("campaign_id")
			.notNull()
			.references(() => campaigns.id, { onDelete: "cascade" }),
		rewardId: text("reward_id")
			.notNull()
			.references(() => campaignRewards.id, { onDelete: "cascade" }),
		audience: text("audience").notNull(),
		userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
		// +60123456789
		phone: text("phone").notNull(),
		userEmail: text("user_email").notNull(),
		userName: text("user_name"),
		// pending | approved | rejected | entered | selected | won | not_selected
		status: text("status").notNull(),
		codeId: text("code_id").references(() => campaignVoucherCodes.id, { onDelete: "set null" }),
		rejectReason: text("reject_reason"),
		reviewedByEmail: text("reviewed_by_email"),
		reviewedAt: text("reviewed_at"),
		// When the person closed the "You've earned a reward" popup.
		seenAt: text("seen_at"),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		unique("campaign_claims_campaign_user_unique").on(table.campaignId, table.userId),
		unique("campaign_claims_campaign_phone_unique").on(table.campaignId, table.phone),
		index("campaign_claims_reward_status_idx").on(table.rewardId, table.status),
		index("campaign_claims_user_idx").on(table.userId, table.audience),
	],
);
