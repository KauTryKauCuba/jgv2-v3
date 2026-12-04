import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// The redesign's site_themes (src/lib/db/schema.ts), in v1's style — v1 has
// no themes. A superadmin-made look for one side of the site: colours, a
// banner above the navbar, and a decorative effect. At most one live theme
// per side (the partial unique index). Shapes: see packages/api/src/shared/site-themes.ts.
export const siteThemes = sqliteTable(
	"site_themes",
	{
		id: text("id").primaryKey(),
		// employer | jobseeker
		audience: text("audience").notNull(),
		name: text("name").notNull(),
		// The ready-made theme it started from (THEME_PRESETS), or null for a custom one.
		presetKey: text("preset_key"),
		// { main, accent, soft, page, gradient: [4 colours] }
		colors: text("colors", { mode: "json" })
			.$type<{ main: string; accent: string; soft: string; page: string; gradient: [string, string, string, string] }>()
			.notNull(),
		// { enabled, emoji, text, linkLabel, linkUrl, imageKey } — imageKey is a storage key.
		banner: text("banner", { mode: "json" })
			.$type<{ enabled: boolean; emoji: string; text: string; linkLabel: string; linkUrl: string; imageKey?: string | null }>()
			.notNull(),
		// none | confetti | petals | snow | sparkles | lanterns
		effect: text("effect").notNull().default("none"),
		// landing | everywhere
		effectScope: text("effect_scope").notNull().default("landing"),
		isActive: integer("is_active", { mode: "boolean" }).notNull().default(false),
		createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("siteThemes_audience_idx").on(table.audience),
		uniqueIndex("siteThemes_one_active_per_audience").on(table.audience).where(sql`${table.isActive} = 1`),
	],
);
