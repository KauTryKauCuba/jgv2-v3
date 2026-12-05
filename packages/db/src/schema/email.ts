import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { notifications } from "./notifications";

// v3 (v1 sent each email straight from the handler): every email goes
// through this outbox first, so a handler only needs the database, a failed
// send is retried, and there's a record of what went out. packages/api's
// lib/email/outbox.ts writes and sends these; the text is rendered at send
// time in the recipient's language (user.language).
export const EMAIL_STATUS = {
	PENDING: "pending",
	SENDING: "sending",
	SENT: "sent",
	FAILED: "failed",
	// Nothing to send any more (e.g. the chat was read before the reminder).
	SKIPPED: "skipped",
} as const;

export const emailOutbox = sqliteTable(
	"email_outbox",
	{
		id: text("id").primaryKey(),
		// The account it's for — its email and language are read when it's sent.
		userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
		// Or a plain address, for people without an account yet (invites).
		toEmail: text("to_email"),
		// Which email (lib/email/kinds.ts): a bell type, or e.g. "team_invite".
		kind: text("kind").notNull(),
		params: text("params", { mode: "json" }).$type<Record<string, string | number>>(),
		// Where its button goes (a path on the web app).
		link: text("link"),
		// "en" | "ms" when the sender chose it; else the recipient's own.
		language: text("language"),
		// The bell it copies, if any.
		notificationId: text("notification_id").references(() => notifications.id, { onDelete: "set null" }),
		status: text("status").notNull().default(EMAIL_STATUS.PENDING),
		attempts: integer("attempts").notNull().default(0),
		// Not before this time (chat reminders wait an hour, like v1).
		sendAfter: text("send_after")
			.default(sql`(datetime('now'))`)
			.notNull(),
		sentAt: text("sent_at"),
		error: text("error"),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("emailOutbox_status_sendAfter_idx").on(table.status, table.sendAfter),
		index("emailOutbox_userId_idx").on(table.userId),
		index("emailOutbox_kind_idx").on(table.kind),
	],
);
