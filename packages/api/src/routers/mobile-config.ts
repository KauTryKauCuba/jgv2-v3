import {
	MOBILE_CONFIG_KIND,
	MOBILE_CONFIG_VALUE_TYPE,
	MOBILE_CONTENT_STATUS,
	MOBILE_DISPLAY_FREQUENCY,
	mobileConfig,
} from "@jobgiga-app/db/schema/mobile-config";
import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure, protectedProcedure, publicProcedure } from "../index";
import type { Storage } from "../lib/storage/types";
import { fileUrl, saveBufferUpload } from "../lib/uploads";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's mobileConfig router (packages/api/src/routers/mobile-config.ts),
// under v1's names: the mobile app's flags, popups and banners. The app
// reads getFlags / getUserFlags / getActivePopups / getActiveBanners; the
// rest is Superadmin → Mobile settings. Different from v1: the picture is
// uploaded with the form (v3 has no media library).

const status = z.enum([MOBILE_CONTENT_STATUS.DRAFT, MOBILE_CONTENT_STATUS.PUBLISHED, MOBILE_CONTENT_STATUS.CANCELLED]);
const frequency = z.enum([MOBILE_DISPLAY_FREQUENCY.ONCE, MOBILE_DISPLAY_FREQUENCY.SESSION, MOBILE_DISPLAY_FREQUENCY.ALWAYS]);
const valueType = z.enum([
	MOBILE_CONFIG_VALUE_TYPE.BOOLEAN,
	MOBILE_CONFIG_VALUE_TYPE.STRING,
	MOBILE_CONFIG_VALUE_TYPE.NUMBER,
	MOBILE_CONFIG_VALUE_TYPE.JSON,
]);
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const isoTime = z.string().datetime({ offset: true });
const contentFields = z.object({
	title: z.string().trim().min(1).max(200),
	description: z.string().trim().max(1000).optional(),
	ctaLabel: z.string().trim().max(60).optional(),
	ctaUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
	status: status.default(MOBILE_CONTENT_STATUS.DRAFT),
	displayFrequency: frequency.optional(), // popups
	startsAt: isoTime.nullable().optional(),
	endsAt: isoTime.nullable().optional(),
	priority: z.number().int().min(-1000).max(1000).default(0),
	/** A new picture; leave out to keep the one it has. */
	image: z.instanceof(File).optional(),
	removeImage: z.boolean().optional(),
});
type ContentInput = z.infer<typeof contentFields>;
type Kind = (typeof MOBILE_CONFIG_KIND)["POPUP"] | (typeof MOBILE_CONFIG_KIND)["BANNER"];

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}

function assertValueParses(type: string, value: string | null | undefined) {
	if (value == null || value === "") return;
	if (type === MOBILE_CONFIG_VALUE_TYPE.NUMBER && Number.isNaN(Number(value))) bad("That value isn't a number.");
	if (type === MOBILE_CONFIG_VALUE_TYPE.JSON) {
		try {
			JSON.parse(value);
		} catch {
			bad("That value isn't valid JSON.");
		}
	}
}

async function saveImage(storage: Storage | undefined, image: File) {
	const type = image.type.split(";")[0]!.trim().toLowerCase();
	if (!IMAGE_TYPES.includes(type)) bad("Upload a JPG, PNG or WebP picture.");
	if (image.size === 0 || image.size > IMAGE_MAX_BYTES) bad("The picture must be 5 MB or smaller.");
	if (!storage) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "File storage isn't set up." });
	return saveBufferUpload(storage, new Uint8Array(await image.arrayBuffer()), type, "mobile");
}

const deleteImage = (storage: Storage | undefined, key: string | null | undefined) =>
	key && /^mobile\/[\w-]+\.(png|jpg|webp)$/.test(key) ? storage?.delete(key).catch(() => {}) : undefined;

async function listContent(db: AnyDb, origin: string, kind: Kind) {
	const rows = (await db
		.select()
		.from(mobileConfig)
		.where(eq(mobileConfig.kind, kind))
		.orderBy(desc(mobileConfig.priority), desc(mobileConfig.createdAt))) as (typeof mobileConfig.$inferSelect)[];
	return rows.map((r) => ({
		id: r.id,
		title: r.title ?? r.label,
		description: r.description,
		imageUrl: fileUrl(origin, r.imageKey),
		ctaLabel: r.ctaLabel,
		ctaUrl: r.ctaUrl,
		status: r.status ?? MOBILE_CONTENT_STATUS.DRAFT,
		displayFrequency: r.displayFrequency,
		startsAt: r.startsAt,
		endsAt: r.endsAt,
		priority: r.priority ?? 0,
	}));
}

/** For the app: published, and inside its dates. v1's shape. */
async function listActiveContent(db: AnyDb, origin: string, kind: Kind) {
	const now = new Date().toISOString();
	const rows = (await db
		.select()
		.from(mobileConfig)
		.where(
			and(
				eq(mobileConfig.kind, kind),
				eq(mobileConfig.status, MOBILE_CONTENT_STATUS.PUBLISHED),
				or(isNull(mobileConfig.startsAt), lte(mobileConfig.startsAt, now)),
				or(isNull(mobileConfig.endsAt), gte(mobileConfig.endsAt, now)),
			),
		)
		.orderBy(desc(mobileConfig.priority), desc(mobileConfig.createdAt))) as (typeof mobileConfig.$inferSelect)[];
	return rows.map((r) => ({
		id: r.id,
		title: r.title,
		description: r.description,
		imageUrl: fileUrl(origin, r.imageKey),
		ctaLabel: r.ctaLabel,
		ctaUrl: r.ctaUrl,
		displayFrequency: r.displayFrequency,
		startsAt: r.startsAt,
		endsAt: r.endsAt,
		priority: r.priority,
	}));
}

function contentValues(input: ContentInput, kind: Kind) {
	if (input.startsAt && input.endsAt && new Date(input.startsAt) >= new Date(input.endsAt)) bad("It has to end after it starts.");
	return {
		label: input.title,
		title: input.title,
		description: input.description || null,
		ctaLabel: input.ctaLabel || null,
		ctaUrl: input.ctaUrl || null,
		status: input.status,
		startsAt: input.startsAt ? new Date(input.startsAt).toISOString() : null,
		endsAt: input.endsAt ? new Date(input.endsAt).toISOString() : null,
		priority: input.priority,
		...(kind === MOBILE_CONFIG_KIND.POPUP ? { displayFrequency: input.displayFrequency ?? MOBILE_DISPLAY_FREQUENCY.ONCE } : {}),
	};
}

async function createContent(context: { db?: unknown; storage?: Storage }, kind: Kind, input: ContentInput) {
	const id = crypto.randomUUID();
	const values = contentValues(input, kind);
	const imageKey = input.image ? await saveImage(context.storage, input.image) : null;
	await (context.db as AnyDb).insert(mobileConfig).values({
		id,
		kind,
		key: `${kind}_${id}`,
		...values,
		imageKey,
		publishedAt: input.status === MOBILE_CONTENT_STATUS.PUBLISHED ? new Date().toISOString() : null,
	});
	return { id };
}

async function updateContent(context: { db?: unknown; storage?: Storage }, kind: Kind, id: string, input: ContentInput) {
	const db = context.db as AnyDb;
	const [existing] = (await db
		.select({ imageKey: mobileConfig.imageKey, publishedAt: mobileConfig.publishedAt })
		.from(mobileConfig)
		.where(and(eq(mobileConfig.id, id), eq(mobileConfig.kind, kind)))
		.limit(1)) as { imageKey: string | null; publishedAt: string | null }[];
	if (!existing) throw new ORPCError("NOT_FOUND", { message: "Not found." });
	const values = contentValues(input, kind);
	const imageKey = input.image ? await saveImage(context.storage, input.image) : input.removeImage ? null : existing.imageKey;
	await db
		.update(mobileConfig)
		.set({
			...values,
			imageKey,
			...(input.status === MOBILE_CONTENT_STATUS.PUBLISHED && !existing.publishedAt ? { publishedAt: new Date().toISOString() } : {}),
		})
		.where(eq(mobileConfig.id, id));
	if (existing.imageKey && existing.imageKey !== imageKey) await deleteImage(context.storage, existing.imageKey);
	return { success: true };
}

async function deleteContent(context: { db?: unknown; storage?: Storage }, kind: Kind, id: string) {
	const [deleted] = (await (context.db as AnyDb)
		.delete(mobileConfig)
		.where(and(eq(mobileConfig.id, id), eq(mobileConfig.kind, kind)))
		.returning({ imageKey: mobileConfig.imageKey })) as { imageKey: string | null }[];
	await deleteImage(context.storage, deleted?.imageKey);
	return { success: true };
}

/** On/off flags give `enabled`; typed ones their parsed value. */
function flagValue(r: { enabled: boolean; valueType: string | null; value: string | null }): unknown {
	if (!r.valueType || r.valueType === MOBILE_CONFIG_VALUE_TYPE.BOOLEAN) return Boolean(r.enabled);
	if (r.value == null) return null;
	if (r.valueType === MOBILE_CONFIG_VALUE_TYPE.NUMBER) return Number(r.value);
	if (r.valueType === MOBILE_CONFIG_VALUE_TYPE.JSON) {
		try {
			return JSON.parse(r.value);
		} catch {
			return null;
		}
	}
	return r.value;
}

async function loadFlags(db: AnyDb): Promise<Record<string, unknown>> {
	const rows = (await db
		.select({ key: mobileConfig.key, enabled: mobileConfig.enabled, valueType: mobileConfig.valueType, value: mobileConfig.value })
		.from(mobileConfig)
		.where(eq(mobileConfig.kind, MOBILE_CONFIG_KIND.FLAG))) as { key: string; enabled: boolean; valueType: string | null; value: string | null }[];
	return Object.fromEntries(rows.map((r) => [r.key, flagValue(r)]));
}

const idInput = z.object({ id: z.string().min(1) });

export const mobileConfigRouter = {
	// ── Flags ─────────────────────────────────────────────────────────────
	list: adminProcedure.handler(async ({ context }) => {
		const rows = (await (context.db as AnyDb)
			.select()
			.from(mobileConfig)
			.where(eq(mobileConfig.kind, MOBILE_CONFIG_KIND.FLAG))
			.orderBy(asc(mobileConfig.key))) as (typeof mobileConfig.$inferSelect)[];
		return rows.map((r) => ({
			id: r.id,
			key: r.key,
			label: r.label,
			description: r.description,
			enabled: Boolean(r.enabled),
			valueType: r.valueType ?? MOBILE_CONFIG_VALUE_TYPE.BOOLEAN,
			value: r.value,
		}));
	}),

	create: adminProcedure
		.input(
			z.object({
				key: z.string().min(1).max(80).regex(/^[a-z0-9_]+$/, "Use small letters, numbers and _ only."),
				label: z.string().trim().min(1).max(120),
				description: z.string().trim().max(500).optional(),
				enabled: z.boolean().default(false),
				valueType: valueType.default(MOBILE_CONFIG_VALUE_TYPE.BOOLEAN),
				value: z.string().max(5000).optional(),
			}),
		)
		.handler(async ({ context, input }) => {
			assertValueParses(input.valueType, input.value);
			const id = crypto.randomUUID();
			const inserted = await (context.db as AnyDb)
				.insert(mobileConfig)
				.values({ id, kind: MOBILE_CONFIG_KIND.FLAG, ...input })
				.onConflictDoNothing()
				.returning({ id: mobileConfig.id });
			if (!inserted[0]) bad("There's already a flag with that key.");
			return { id };
		}),

	update: adminProcedure
		.input(
			z.object({
				id: z.string(),
				label: z.string().trim().min(1).max(120).optional(),
				description: z.string().trim().max(500).optional(),
				enabled: z.boolean().optional(),
				valueType: valueType.optional(),
				value: z.string().max(5000).optional(),
			}),
		)
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const { id, ...values } = input;
			const [existing] = (await db
				.select()
				.from(mobileConfig)
				.where(and(eq(mobileConfig.id, id), eq(mobileConfig.kind, MOBILE_CONFIG_KIND.FLAG)))
				.limit(1)) as (typeof mobileConfig.$inferSelect)[];
			if (!existing) throw new ORPCError("NOT_FOUND", { message: "Not found." });
			assertValueParses(values.valueType ?? existing.valueType ?? MOBILE_CONFIG_VALUE_TYPE.BOOLEAN, values.value ?? existing.value);
			await db.update(mobileConfig).set(values).where(eq(mobileConfig.id, id));
			return { success: true };
		}),

	delete: adminProcedure.input(idInput).handler(async ({ context, input }) => {
		await (context.db as AnyDb)
			.delete(mobileConfig)
			.where(and(eq(mobileConfig.id, input.id), eq(mobileConfig.kind, MOBILE_CONFIG_KIND.FLAG)));
		return { success: true };
	}),

	// ── Popups ────────────────────────────────────────────────────────────
	popupList: adminProcedure.handler(({ context }) => listContent(context.db, context.origin, MOBILE_CONFIG_KIND.POPUP)),
	popupCreate: adminProcedure.input(contentFields).handler(({ context, input }) => createContent(context, MOBILE_CONFIG_KIND.POPUP, input)),
	popupUpdate: adminProcedure
		.input(contentFields.extend({ id: z.string() }))
		.handler(({ context, input: { id, ...input } }) => updateContent(context, MOBILE_CONFIG_KIND.POPUP, id, input)),
	popupDelete: adminProcedure.input(idInput).handler(({ context, input }) => deleteContent(context, MOBILE_CONFIG_KIND.POPUP, input.id)),

	// ── Banners ───────────────────────────────────────────────────────────
	bannerList: adminProcedure.handler(({ context }) => listContent(context.db, context.origin, MOBILE_CONFIG_KIND.BANNER)),
	bannerCreate: adminProcedure.input(contentFields).handler(({ context, input }) => createContent(context, MOBILE_CONFIG_KIND.BANNER, input)),
	bannerUpdate: adminProcedure
		.input(contentFields.extend({ id: z.string() }))
		.handler(({ context, input: { id, ...input } }) => updateContent(context, MOBILE_CONFIG_KIND.BANNER, id, input)),
	bannerDelete: adminProcedure.input(idInput).handler(({ context, input }) => deleteContent(context, MOBILE_CONFIG_KIND.BANNER, input.id)),

	// ── The mobile app ────────────────────────────────────────────────────
	/** Before signing in. */
	getFlags: publicProcedure.handler(({ context }) => loadFlags(context.db)),
	/** Once signed in (the same flags, as in v1). */
	getUserFlags: protectedProcedure.handler(({ context }) => loadFlags(context.db)),
	getActivePopups: protectedProcedure.handler(({ context }) => listActiveContent(context.db, context.origin, MOBILE_CONFIG_KIND.POPUP)),
	getActiveBanners: protectedProcedure.handler(({ context }) => listActiveContent(context.db, context.origin, MOBILE_CONFIG_KIND.BANNER)),
};
