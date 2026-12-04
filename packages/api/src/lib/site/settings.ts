import { appSettings } from "@jobgiga-app/db/schema/app-settings";
import { eq, inArray } from "drizzle-orm";

// The redesign's site_settings reads and writes, on v1's app_settings
// (key → JSON text). Unreadable values count as missing.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export type StoredSetting<T> = { value: T; updatedAt: string };

export async function readSettings<T>(db: AnyDb, keys: string[]): Promise<Map<string, StoredSetting<T>>> {
	if (keys.length === 0) return new Map();
	const rows = (await db
		.select({ key: appSettings.key, value: appSettings.value, updatedAt: appSettings.updatedAt })
		.from(appSettings)
		.where(inArray(appSettings.key, keys))) as { key: string; value: string; updatedAt: string }[];
	const result = new Map<string, StoredSetting<T>>();
	for (const row of rows) {
		try {
			result.set(row.key, { value: JSON.parse(row.value) as T, updatedAt: row.updatedAt });
		} catch {
			// Not JSON — treat as unset.
		}
	}
	return result;
}

export async function readSetting<T>(db: AnyDb, key: string): Promise<StoredSetting<T> | null> {
	return (await readSettings<T>(db, [key])).get(key) ?? null;
}

export async function writeSetting(db: AnyDb, key: string, value: unknown) {
	const json = JSON.stringify(value);
	await db
		.insert(appSettings)
		.values({ id: crypto.randomUUID(), key, value: json })
		.onConflictDoUpdate({ target: appSettings.key, set: { value: json, updatedAt: new Date().toISOString().replace("T", " ").slice(0, 19) } });
}

export async function deleteSetting(db: AnyDb, key: string) {
	await db.delete(appSettings).where(eq(appSettings.key, key));
}
