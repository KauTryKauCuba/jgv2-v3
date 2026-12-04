import { siteThemes } from "@jobgiga-app/db/schema/site-themes";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import {
	DEFAULT_THEME_COLORS,
	EMPTY_BANNER,
	findPreset,
	type SiteTheme,
	type ThemeAudience,
	type ThemeEffect,
	type ThemeEffectScope,
	type ThemeInput,
} from "../../shared/site-themes";
import type { Storage } from "../storage/types";
import { fileUrl, saveBufferUpload } from "../uploads";

// The redesign's lib/site-themes.ts on v3's database and storage. Different
// on purpose: no image library in the API, so the banner picture is stored as
// uploaded (the banner shows it at 28px, object-contain); the superadmin's
// "Preview on site" is remembered in their browser (the web sends the id to
// site.theme, honoured for admins only) instead of a cookie.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export const THEME_BANNER_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const sqliteNow = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const toIso = (value: string) => (/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(" ", "T")}Z`);

type Row = typeof siteThemes.$inferSelect;

function toTheme(origin: string, row: Row): SiteTheme {
	const { imageKey, ...banner } = row.banner ?? {};
	return {
		id: row.id,
		audience: row.audience as ThemeAudience,
		name: row.name,
		presetKey: row.presetKey,
		colors: row.colors,
		banner: { ...EMPTY_BANNER, ...banner, imageUrl: fileUrl(origin, imageKey ?? null) },
		effect: row.effect as ThemeEffect,
		effectScope: row.effectScope as ThemeEffectScope,
		isActive: Boolean(row.isActive),
		createdAt: toIso(row.createdAt),
		updatedAt: toIso(row.updatedAt),
	};
}

async function getRow(db: AnyDb, id: string): Promise<Row | null> {
	const [row] = (await db.select().from(siteThemes).where(eq(siteThemes.id, id)).limit(1)) as Row[];
	return row ?? null;
}

export async function listThemes(db: AnyDb, origin: string): Promise<SiteTheme[]> {
	const rows = (await db.select().from(siteThemes).orderBy(desc(siteThemes.isActive), asc(siteThemes.createdAt))) as Row[];
	return rows.map((r) => toTheme(origin, r));
}

export async function getTheme(db: AnyDb, origin: string, id: string): Promise<SiteTheme | null> {
	const row = await getRow(db, id);
	return row ? toTheme(origin, row) : null;
}

/** The banner's dismiss key: hidden until that theme changes. */
export const bannerVersion = (theme: Pick<SiteTheme, "id" | "updatedAt">) => `${theme.id}:${new Date(theme.updatedAt).getTime()}`;

/**
 * What one side of the site shows right now: an admin's preview (only for an
 * admin), else the live theme, else null for the default design.
 */
export async function resolveSiteTheme(
	db: AnyDb,
	origin: string,
	audience: ThemeAudience,
	previewId: string | null,
	isAdmin: boolean,
): Promise<{ theme: SiteTheme; preview: boolean; version: string } | null> {
	if (previewId && isAdmin) {
		const candidate = await getTheme(db, origin, previewId);
		if (candidate?.audience === audience) return { theme: candidate, preview: true, version: bannerVersion(candidate) };
	}
	const [row] = (await db
		.select()
		.from(siteThemes)
		.where(and(eq(siteThemes.audience, audience), eq(siteThemes.isActive, true)))
		.limit(1)) as Row[];
	if (!row) return null;
	const theme = toTheme(origin, row);
	return { theme, preview: false, version: bannerVersion(theme) };
}

/** A new, switched-off theme: from a ready-made preset, or the default design. */
export async function createTheme(db: AnyDb, origin: string, audience: ThemeAudience, presetKey: string | null, userId: string) {
	const preset = findPreset(presetKey);
	const id = crypto.randomUUID();
	await db.insert(siteThemes).values({
		id,
		audience,
		name: preset ? preset.name : "My theme",
		presetKey: preset?.key ?? null,
		colors: preset ? preset.colors[audience] : DEFAULT_THEME_COLORS[audience],
		banner: preset
			? { enabled: true, emoji: preset.emoji, text: preset.bannerText[audience], linkLabel: "", linkUrl: "", imageKey: null }
			: { enabled: false, emoji: "", text: "", linkLabel: "", linkUrl: "", imageKey: null },
		effect: preset?.effect ?? "none",
		effectScope: "landing",
		createdByUserId: userId,
	});
	return (await getTheme(db, origin, id))!;
}

export async function updateTheme(db: AnyDb, origin: string, id: string, input: ThemeInput) {
	const existing = await getRow(db, id);
	if (!existing) return null;
	await db
		.update(siteThemes)
		.set({
			name: input.name,
			colors: input.colors,
			banner: { ...input.banner, imageKey: existing.banner?.imageKey ?? null },
			effect: input.effect,
			effectScope: input.effectScope,
			updatedAt: sqliteNow(),
		})
		.where(eq(siteThemes.id, id));
	return getTheme(db, origin, id);
}

/** Turning one on turns the side's other live theme off, in one batch. */
export async function setThemeActive(db: AnyDb, origin: string, id: string, active: boolean) {
	const row = await getRow(db, id);
	if (!row) return null;
	const statements = [];
	if (active) {
		statements.push(
			db
				.update(siteThemes)
				.set({ isActive: false })
				.where(and(eq(siteThemes.audience, row.audience), eq(siteThemes.isActive, true), ne(siteThemes.id, id))),
		);
	}
	statements.push(db.update(siteThemes).set({ isActive: active }).where(eq(siteThemes.id, id)));
	await db.batch(statements);
	return getTheme(db, origin, id);
}

/** Only our own themes/<uuid>.<ext> files are ever deleted. */
async function deleteBannerFile(storage: Storage | undefined, key: string | null | undefined) {
	if (!storage || !key || !/^themes\/[\w-]+\.(png|jpg|webp)$/.test(key)) return;
	try {
		await storage.delete(key);
	} catch {
		// Already gone.
	}
}

export async function deleteTheme(db: AnyDb, storage: Storage | undefined, id: string) {
	const row = await getRow(db, id);
	if (!row) return false;
	await db.delete(siteThemes).where(eq(siteThemes.id, id));
	await deleteBannerFile(storage, row.banner?.imageKey);
	return true;
}

export async function setThemeBannerImage(db: AnyDb, storage: Storage, origin: string, id: string, bytes: Uint8Array, mimeType: string) {
	const row = await getRow(db, id);
	if (!row) return null;
	const key = await saveBufferUpload(storage, bytes, mimeType, "themes");
	await db
		.update(siteThemes)
		.set({ banner: { ...row.banner, imageKey: key }, updatedAt: sqliteNow() })
		.where(eq(siteThemes.id, id));
	await deleteBannerFile(storage, row.banner?.imageKey);
	return getTheme(db, origin, id);
}

export async function removeThemeBannerImage(db: AnyDb, storage: Storage | undefined, origin: string, id: string) {
	const row = await getRow(db, id);
	if (!row) return null;
	await db
		.update(siteThemes)
		.set({ banner: { ...row.banner, imageKey: null }, updatedAt: sqliteNow() })
		.where(eq(siteThemes.id, id));
	await deleteBannerFile(storage, row.banner?.imageKey);
	return getTheme(db, origin, id);
}
