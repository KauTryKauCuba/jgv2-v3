import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { sql } from "drizzle-orm";

// v1's user_push_tokens (packages/db/src/schema/userPushTokens.ts), unchanged:
// the mobile app's devices, for push notifications.

export const userPushTokens = sqliteTable(
	"user_push_tokens",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		token: text("token").notNull(),
		deviceId: text("device_id").notNull(),
		platform: text("platform").notNull(),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("user_push_tokens_user_id_idx").on(table.userId),
		unique("user_push_tokens_user_id_device_id_unique").on(table.userId, table.deviceId),
	],
);
