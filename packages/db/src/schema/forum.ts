import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// HRGiga Forum check-ins. v1 keeps these in the scanning browser's
// localStorage (apps/web/src/lib/hrgiga-forum-qr-store.ts), so two people at
// the door never see each other's scans; v3 keeps them here instead.
export const hrgigaForumCheckins = sqliteTable("hrgiga_forum_checkins", {
	id: integer("id").primaryKey({ autoIncrement: true }),
	publicCode: text("public_code").notNull().unique(),
	checkedInAt: text("checked_in_at")
		.default(sql`(datetime('now'))`)
		.notNull(),
	checkedInByUserId: text("checked_in_by_user_id").references(() => user.id, { onDelete: "set null" }),
	notes: text("notes"), // what the QR said, as scanned
});
