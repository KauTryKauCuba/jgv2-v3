import { sql } from "drizzle-orm";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

// v1's pre-registration list and email blasts (packages/db/src/schema/
// preRegister.ts), unchanged. The ZUS code columns are kept for migrating
// only — v3 has no ZUS promo (the user's choice).

export const preRegister = sqliteTable("pre_register", {
	id: text("id").primaryKey(),
	email: text("email").notNull().unique(),
	status: text("status", { enum: ["pre_register", "registered"] })
		.notNull()
		.default("pre_register"),
	isInternal: integer("is_internal", { mode: "boolean" })
		.default(false)
		.notNull(),
	unsubscribed: integer("unsubscribed", { mode: "boolean" })
		.default(false)
		.notNull(),
	zusCode: text("zus_code"),
	codeSent: integer("code_sent", { mode: "boolean" })
		.default(false)
		.notNull(),
	codeSentAt: text("code_sent_at"),
	createdAt: text("created_at")
		.default(sql`(datetime('now'))`)
		.notNull(),
	updatedAt: text("updated_at")
		.default(sql`(datetime('now'))`)
		.$onUpdate(() => sql`datetime('now')`)
		.notNull(),
});

export const emailBlast = sqliteTable("email_blast", {
	id: text("id").primaryKey(),
	subject: text("subject").notNull(),
	content: text("content").notNull(),
	sender: text("sender").notNull(),
	createdAt: text("created_at")
		.default(sql`(datetime('now'))`)
		.notNull(),
});

export const emailBlastRecipient = sqliteTable("email_blast_recipient", {
	id: text("id").primaryKey(),
	blastId: text("blast_id")
		.notNull()
		.references(() => emailBlast.id, { onDelete: "cascade" }),
	recipientId: text("recipient_id")
		.notNull()
		.references(() => preRegister.id, { onDelete: "cascade" }),
	status: text("status", { enum: ["pending", "sent", "failed"] })
		.notNull()
		.default("pending"),
	errorMessage: text("error_message"),
	sentAt: text("sent_at"),
});

export const preRegisterSetting = sqliteTable("pre_register_setting", {
	key: text("key").primaryKey(),
	value: text("value").notNull(),
	createdAt: text("created_at")
		.default(sql`(datetime('now'))`)
		.notNull(),
	updatedAt: text("updated_at")
		.default(sql`(datetime('now'))`)
		.$onUpdate(() => sql`datetime('now')`)
		.notNull(),
});
