import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

// v1's mobile_config (packages/db/src/schema/mobile-config.ts): the mobile
// app's flags, popups and banners. Added for v3: image_key.

// Row kind — one table serves feature flags, popup modals and in-app banners.
export const MOBILE_CONFIG_KIND = {
	FLAG: "flag",
	POPUP: "popup",
	BANNER: "banner",
} as const;

// Publish lifecycle for popup/banner content rows.
export const MOBILE_CONTENT_STATUS = {
	DRAFT: "draft",
	PUBLISHED: "published",
	CANCELLED: "cancelled",
} as const;

// How often the mobile client should re-show a popup to the same user.
export const MOBILE_DISPLAY_FREQUENCY = {
	ONCE: "once",
	SESSION: "session",
	ALWAYS: "always",
} as const;

// Typed remote-config value types (flags keep using `enabled`).
export const MOBILE_CONFIG_VALUE_TYPE = {
	BOOLEAN: "boolean",
	STRING: "string",
	NUMBER: "number",
	JSON: "json",
} as const;

export const mobileConfig = sqliteTable(
	"mobile_config",
	{
		id: text("id").primaryKey(),
		key: text("key").notNull().unique(),
		// Discriminator: 'flag' | 'popup' | 'banner'.
		kind: text("kind").notNull().default(MOBILE_CONFIG_KIND.FLAG),
		label: text("label").notNull(),
		description: text("description"),
		enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),

		// Typed remote config (used when kind = 'flag' and valueType != 'boolean').
		valueType: text("value_type"),
		value: text("value"),

		// Content fields (kind = 'popup' | 'banner').
		title: text("title"),
		imageMediaId: integer("image_media_id"), // v1's medias id; v3 uses image_key
		imageKey: text("image_key"), // v3: the picture's storage key
		ctaLabel: text("cta_label"),
		ctaUrl: text("cta_url"),
		status: text("status"),
		displayFrequency: text("display_frequency"),
		startsAt: text("starts_at"),
		endsAt: text("ends_at"),
		publishedAt: text("published_at"),
		priority: integer("priority"),

		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("mobileConfig_key_idx").on(table.key),
		index("mobileConfig_kind_idx").on(table.kind),
		index("mobileConfig_kind_status_idx").on(table.kind, table.status),
	],
);
