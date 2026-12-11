import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { user } from "./auth";

// v1's push_notification_blasts (packages/db/src/schema/pushNotificationBlasts.ts), unchanged.

export const BLAST_STATUS = {
	PENDING: "pending",
	SENDING: "sending",
	SENT: "sent",
	FAILED: "failed",
	CANCELLED: "cancelled",
} as const;

export type BlastStatus = (typeof BLAST_STATUS)[keyof typeof BLAST_STATUS];

export const BLAST_AUDIENCE = {
	JOBSEEKERS: "jobseekers",
	SPECIFIC_USERS: "specific_users",
	NO_RESUME: "no_resume",
	INCOMPLETE_PROFILE: "incomplete_profile",
} as const;

export type BlastAudience = (typeof BLAST_AUDIENCE)[keyof typeof BLAST_AUDIENCE];

export const BLAST_TYPE = {
	DEFAULT: "default",
	ANNOUNCEMENT: "announcement",
	PROMO: "promo",
	REMINDER: "reminder",
} as const;

export type BlastType = (typeof BLAST_TYPE)[keyof typeof BLAST_TYPE];

export const pushNotificationBlasts = sqliteTable(
	"push_notification_blasts",
	{
		id: text("id").primaryKey(),
		title: text("title").notNull(),
		body: text("body").notNull(),
		type: text("type").notNull().default("default"),
		deepLink: text("deep_link"),
		targetAudience: text("target_audience").notNull(),
		specificUserIds: text("specific_user_ids"),
		status: text("status").notNull().default("pending"),
		scheduledAt: text("scheduled_at"),
		sentAt: text("sent_at"),
		recipientCount: integer("recipient_count"),
		successCount: integer("success_count"),
		createdBy: text("created_by")
			.notNull()
			.references(() => user.id, { onDelete: "restrict" }),
		createdAt: text("created_at")
			.notNull()
			.default(sql`(datetime('now'))`),
	},
	(t) => [
		index("pnblasts_status_scheduledAt_idx").on(t.status, t.scheduledAt),
		index("pnblasts_createdBy_idx").on(t.createdBy),
	],
);
