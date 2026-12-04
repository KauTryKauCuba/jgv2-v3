import { sql } from "drizzle-orm";
import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";

// v1's app_settings (packages/db/src/schema/app-settings.ts), unchanged: a
// generic admin-adjustable key/value store. v3 keeps the redesign's
// site_settings here (the user's choice), e.g. "welcome_image.employer" →
// {"key":"welcome/<uuid>.png"}. Values are JSON text.
export const APP_SETTING_KEY = {
	FREEMIUM_CREDIT_REDEEM_DEADLINE: "freemium_credit_redeem_deadline",
	WELCOME_IMAGE_EMPLOYER: "welcome_image.employer",
	WELCOME_IMAGE_JOBSEEKER: "welcome_image.jobseeker",
} as const;

export const appSettings = sqliteTable(
	"app_settings",
	{
		id: text("id").primaryKey(),
		key: text("key").notNull().unique(),
		value: text("value").notNull(),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [index("appSettings_key_idx").on(table.key)],
);
