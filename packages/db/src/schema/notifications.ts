import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { application, job } from "./jobs";

// v1's notifications (packages/db/src/schema/notifications.ts), with two
// columns added for the redesign's bell (the user's choice):
// - audience: "employer" | "jobseeker" — each side's bell shows its own
//   (the redesign's notifications.audience);
// - params: JSON values for the message (names, titles, dates), so the web
//   can show it in English or Malay. `title` / `message` keep the English
//   text, as v1 stores it, and are the fallback.
// v3 has no chat yet, so conversation_id has no foreign key (as v1's
// ad_requests.image_media_id in v3).
export const NOTIFICATION_AUDIENCE = {
	EMPLOYER: "employer",
	JOBSEEKER: "jobseeker",
} as const;
export type NotificationAudience = (typeof NOTIFICATION_AUDIENCE)[keyof typeof NOTIFICATION_AUDIENCE];

export const notifications = sqliteTable(
	"notifications",
	{
		id: text("id").primaryKey(),

		// receiver of notification
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),

		// who triggered the notification (optional)
		actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),

		// v3: which side's bell shows it
		audience: text("audience").notNull(),

		// notification category (the redesign's types, e.g. "new_application")
		type: text("type").notNull(),

		// short title (English)
		title: text("title").notNull(),

		// detailed message (English)
		message: text("message").notNull(),

		// v3: JSON values the web fills into the translated message
		params: text("params", { mode: "json" }).$type<Record<string, string | number>>(),

		// frontend redirect link
		link: text("link"),

		// related entity references
		jobId: text("job_id").references(() => job.id, { onDelete: "cascade" }),
		applicationId: text("application_id").references(() => application.id, { onDelete: "cascade" }),
		conversationId: integer("conversation_id"),

		// notification state
		isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
		readAt: text("read_at"),

		// soft delete / archive
		isArchived: integer("is_archived", { mode: "boolean" }).notNull().default(false),

		createdAt: text("created_at")
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`),
	},
	(table) => [
		index("notifications_user_audience_created_idx").on(table.userId, table.audience, table.createdAt),
		index("notifications_type_link_idx").on(table.type, table.link),
	],
);
