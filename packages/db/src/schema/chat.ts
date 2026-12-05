import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { application } from "./jobs";

// v1's chat tables (packages/db/src/schema/chat.ts): a conversation between
// one team member and one jobseeker, its two participants, and its messages.
// Same names, columns and integer ids as v1. Different in v3:
// - attachments sit on the message (attachment_key/name/size/type, added) —
//   v3 has no medias table, so v1's media_id isn't copied;
// - message_type has no "video" (the user's choice: text, images, files).
// Live updates come from the page checking every few seconds (the user's
// choice) instead of v1's Durable Object WebSockets, so this works the same
// on Cloudflare and Bun.

export const conversation = sqliteTable(
	"conversations",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		type: text("type", { enum: ["direct", "application"] }).notNull(),
		applicationId: text("application_id").references(() => application.id, { onDelete: "set null" }),
		jobTitle: text("job_title"),
		organizationId: text("organization_id"),
		createdBy: text("created_by")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		lastMessageId: integer("last_message_id"),
		lastMessageAt: text("last_message_at").default(sql`(datetime('now'))`),
		// v1's "delete" by the employer: the jobseeker no longer sees it.
		jobseekerHidden: integer("jobseeker_hidden", { mode: "boolean" }).notNull().default(false),
		createdAt: text("created_at")
			.notNull()
			.default(sql`(datetime('now'))`),
	},
	(table) => [index("idx_conversation_last_message").on(table.lastMessageAt)],
);

export const conversationParticipant = sqliteTable(
	"conversation_participants",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		conversationId: integer("conversation_id")
			.notNull()
			.references(() => conversation.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role", { enum: ["employer", "jobseeker"] }).notNull(),
		lastReadMessageId: integer("last_read_message_id"),
		// The newest message a bell notification was sent for — one bell per
		// run of unread messages, not one per message.
		lastNotifiedMessageId: integer("last_notified_message_id"),
		isArchived: integer("is_archived", { mode: "boolean" }).notNull().default(false),
		joinedAt: text("joined_at")
			.notNull()
			.default(sql`(datetime('now'))`),
	},
	(table) => [
		unique("uq_participant_conversation_user").on(table.conversationId, table.userId),
		index("idx_participant_user").on(table.userId),
	],
);

export const chatMessage = sqliteTable(
	"messages",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		conversationId: integer("conversation_id")
			.notNull()
			.references(() => conversation.id, { onDelete: "cascade" }),
		senderId: text("sender_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		messageType: text("message_type", { enum: ["text", "image", "file", "system"] }).notNull(),
		// Text (or a caption for an attachment).
		content: text("content"),
		// Added: the attachment's storage key (chat/<conversation>/…), its
		// original name, size in bytes and MIME type.
		attachmentKey: text("attachment_key"),
		attachmentName: text("attachment_name"),
		attachmentSize: integer("attachment_size"),
		attachmentType: text("attachment_type"),
		createdAt: text("created_at")
			.notNull()
			.default(sql`(datetime('now'))`),
		editedAt: text("edited_at"),
		deletedAt: text("deleted_at"),
	},
	(table) => [index("idx_messages_conversation").on(table.conversationId, table.createdAt)],
);
