import { APP_SETTING_KEY } from "@jobgiga-app/db/schema/app-settings";
import type { Storage } from "../storage/types";
import { fileUrl, saveBufferUpload } from "../uploads";
import { deleteSetting, readSetting, readSettings, writeSetting } from "./settings";

// The redesign's lib/welcome-images.ts: the landing pages' welcome popup
// image, one per page, kept in app_settings. With none set, the web app's
// built-in picture (public/welcome/<role>.svg) is shown — `url` is null.
// Different on purpose: no image library in the API, so the upload is stored
// as it is; the popup crops it to a centred square on screen.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export const WELCOME_ROLES = ["employer", "jobseeker"] as const;
export type WelcomeRole = (typeof WELCOME_ROLES)[number];
export const WELCOME_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

const SETTING_KEY: Record<WelcomeRole, string> = {
	employer: APP_SETTING_KEY.WELCOME_IMAGE_EMPLOYER,
	jobseeker: APP_SETTING_KEY.WELCOME_IMAGE_JOBSEEKER,
};
type StoredImage = { key: string };

export type WelcomeImage = { url: string | null; custom: boolean; updatedAt: string | null };

const toIso = (value: string) => (/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(" ", "T")}Z`);

export async function getWelcomeImages(db: AnyDb, origin: string): Promise<Record<WelcomeRole, WelcomeImage>> {
	const rows = await readSettings<StoredImage>(db, Object.values(SETTING_KEY));
	const image = (role: WelcomeRole): WelcomeImage => {
		const row = rows.get(SETTING_KEY[role]);
		const key = row?.value?.key;
		return key
			? { url: fileUrl(origin, key), custom: true, updatedAt: toIso(row.updatedAt) }
			: { url: null, custom: false, updatedAt: null };
	};
	return { employer: image("employer"), jobseeker: image("jobseeker") };
}

/** Only our own welcome/<uuid>.<ext> files are ever deleted. */
async function deleteWelcomeFile(storage: Storage | undefined, key: string | undefined) {
	if (!storage || !key || !/^welcome\/[\w-]+\.(png|jpg|webp)$/.test(key)) return;
	try {
		await storage.delete(key);
	} catch {
		// Already gone.
	}
}

export async function setWelcomeImage(db: AnyDb, storage: Storage, role: WelcomeRole, bytes: Uint8Array, mimeType: string) {
	const key = await saveBufferUpload(storage, bytes, mimeType, "welcome");
	const previous = (await readSetting<StoredImage>(db, SETTING_KEY[role]))?.value?.key;
	await writeSetting(db, SETTING_KEY[role], { key } satisfies StoredImage);
	if (previous !== key) await deleteWelcomeFile(storage, previous);
}

export async function resetWelcomeImage(db: AnyDb, storage: Storage | undefined, role: WelcomeRole) {
	const previous = (await readSetting<StoredImage>(db, SETTING_KEY[role]))?.value?.key;
	await deleteSetting(db, SETTING_KEY[role]);
	await deleteWelcomeFile(storage, previous);
}
