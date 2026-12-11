import { jobseekerProfile, user } from "@jobgiga-app/db/schema/auth";
import {
	LEARN_CLASS_STATUS,
	LEARN_JOIN_STATUS,
	learnCategories,
	learnClasses,
	learnClassSpeakers,
	learnJoinRequests,
} from "@jobgiga-app/db/schema/learn";
import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure, protectedProcedure, publicProcedure } from "../index";
import { queueEmails } from "../lib/email/outbox";
import { inChunks } from "../lib/jobs/queries";
import { readSetting, writeSetting } from "../lib/site/settings";
import type { Storage } from "../lib/storage/types";
import { fileUrl, saveBufferUpload } from "../lib/uploads";
import { toIso } from "../shared/application-status";
import {
	isLearnClassOver,
	LEARN_AFFILIATIONS,
	LEARN_IMAGE_MAX_BYTES,
	LEARN_IMAGE_TYPES,
	LEARN_LEVELS,
	LEARN_MAX_SPEAKERS,
	LEARN_PROFILE_BANNER_KEY,
	type LearnAffiliation,
	type LearnJoinStatus,
	normalizeTicketId,
	TICKET_CHARS,
} from "../shared/learn";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// GigaLearn. v1's pages run on dummy data kept in the browser
// (apps/web/src/lib/learn-mock-api.ts); this is the same API, for real, under
// the same names. Pictures are uploaded with the form (v3 has no media
// library).

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}

type ClassRow = typeof learnClasses.$inferSelect;
type SpeakerRow = typeof learnClassSpeakers.$inferSelect;

function toPublicClass(row: ClassRow, speakers: SpeakerRow[], origin: string) {
	return {
		id: row.id,
		category: row.categoryId,
		title: row.title,
		description: row.description,
		location: row.location,
		startsAt: row.startsAt,
		endsAt: row.endsAt,
		imageUrl: fileUrl(origin, row.imageKey),
		providerName: row.providerName,
		providerLogoUrl: fileUrl(origin, row.providerLogoKey),
		level: row.level,
		duration: row.duration,
		badge: row.badge,
		priceSen: row.priceSen,
		speakers: speakers
			.filter((s) => s.classId === row.id)
			.map((s) => ({ id: s.id, name: s.name, title: s.title, photoUrl: fileUrl(origin, s.photoKey) })),
	};
}

async function loadClasses(db: AnyDb, origin: string, where: SQL | undefined) {
	const rows = (await db.select().from(learnClasses).where(where).orderBy(desc(learnClasses.createdAt), desc(learnClasses.id))) as ClassRow[];
	const speakers = (await inChunks(
		rows.map((r) => r.id),
		(chunk: string[]) =>
			db.select().from(learnClassSpeakers).where(inArray(learnClassSpeakers.classId, chunk)).orderBy(asc(learnClassSpeakers.sortOrder)),
	)) as SpeakerRow[];
	return rows.map((r) => ({
		...toPublicClass(r, speakers, origin),
		status: r.status as "draft" | "published",
		createdAt: toIso(r.createdAt),
		updatedAt: toIso(r.updatedAt),
	}));
}

const joinFields = {
	request: learnJoinRequests,
	accountName: user.name,
	email: user.email,
	fullName: jobseekerProfile.fullName,
	avatarKey: jobseekerProfile.avatarKey,
	jobTitle: jobseekerProfile.jobTitle,
	city: jobseekerProfile.city,
	state: jobseekerProfile.state,
};

function toJoinRequest(row: AnyDb, origin: string) {
	const r = row.request as typeof learnJoinRequests.$inferSelect;
	return {
		id: r.id,
		classId: r.classId,
		userId: r.userId,
		name: ((row.fullName as string | null) || (row.accountName as string | null) || (row.email as string)) ?? "",
		email: row.email as string,
		photoUrl: fileUrl(origin, row.avatarKey as string | null),
		jobTitle: (row.jobTitle as string | null) ?? null,
		location: [row.city, row.state].filter(Boolean).join(", ") || null,
		affiliation: (r.affiliation as LearnAffiliation | null) ?? null,
		status: r.status as LearnJoinStatus,
		ticketId: r.ticketId,
		requestedAt: toIso(r.requestedAt),
		decidedAt: r.decidedAt ? toIso(r.decidedAt) : null,
		checkedInAt: r.checkedInAt ? toIso(r.checkedInAt) : null,
	};
}

const joinRequests = (db: AnyDb, where: SQL | undefined) =>
	db
		.select(joinFields)
		.from(learnJoinRequests)
		.innerJoin(user, eq(user.id, learnJoinRequests.userId))
		.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, learnJoinRequests.userId))
		.where(where)
		.orderBy(desc(learnJoinRequests.requestedAt)) as Promise<AnyDb[]>;

async function categoryList(db: AnyDb, publicOnly: boolean) {
	const rows = (await db
		.select()
		.from(learnCategories)
		.where(publicOnly ? eq(learnCategories.isPublic, true) : undefined)
		.orderBy(asc(learnCategories.sortOrder), asc(learnCategories.name))) as (typeof learnCategories.$inferSelect)[];
	return rows;
}

async function countsByCategory(db: AnyDb) {
	const rows = (await db
		.select({ category: learnClasses.categoryId, status: learnClasses.status, n: sql<number>`count(*)` })
		.from(learnClasses)
		.groupBy(learnClasses.categoryId, learnClasses.status)) as { category: string; status: string; n: number }[];
	const total: Record<string, number> = {};
	const published: Record<string, number> = {};
	for (const c of await categoryList(db, false)) {
		total[c.id] = 0;
		published[c.id] = 0;
	}
	for (const r of rows) {
		total[r.category] = (total[r.category] ?? 0) + Number(r.n);
		if (r.status === LEARN_CLASS_STATUS.PUBLISHED) published[r.category] = (published[r.category] ?? 0) + Number(r.n);
	}
	return { total, published };
}

const wallTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
const text = (max: number) => z.string().trim().max(max).nullish();
const classFields = z.object({
	category: z.string().min(1),
	title: z.string().trim().min(1).max(200),
	description: text(5000),
	location: text(200),
	startsAt: wallTime.nullish(),
	endsAt: wallTime.nullish(),
	status: z.enum([LEARN_CLASS_STATUS.DRAFT, LEARN_CLASS_STATUS.PUBLISHED]).default(LEARN_CLASS_STATUS.DRAFT),
	providerName: text(120),
	level: z.enum(LEARN_LEVELS).nullish(),
	duration: text(60),
	badge: text(40),
	priceSen: z.number().int().min(0).max(10_000_000).nullish(),
	/** A new picture; leave out to keep the one it has. */
	image: z.instanceof(File).optional(),
	removeImage: z.boolean().optional(),
	providerLogo: z.instanceof(File).optional(),
	removeProviderLogo: z.boolean().optional(),
	speakers: z
		.array(
			z.object({
				/** An existing speaker of this class keeps their photo. */
				id: z.string().optional(),
				name: z.string().trim().min(1).max(120),
				title: text(120),
				photo: z.instanceof(File).optional(),
				removePhoto: z.boolean().optional(),
			}),
		)
		.max(LEARN_MAX_SPEAKERS)
		.default([]),
});
type ClassInput = z.infer<typeof classFields>;

async function saveImage(storage: Storage | undefined, file: File) {
	const type = file.type.split(";")[0]!.trim().toLowerCase();
	if (!LEARN_IMAGE_TYPES.includes(type)) bad("Upload a JPG, PNG or WebP picture.");
	if (file.size === 0 || file.size > LEARN_IMAGE_MAX_BYTES) bad("Pictures must be 5 MB or smaller.");
	if (!storage) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "File storage isn't set up." });
	return saveBufferUpload(storage, new Uint8Array(await file.arrayBuffer()), type, "learn");
}

async function deleteImages(storage: Storage | undefined, keys: (string | null | undefined)[]) {
	for (const key of keys) if (key && /^learn\/[\w-]+\.(png|jpg|webp)$/.test(key)) await storage?.delete(key).catch(() => {});
}

/** What's stored for a class. `before` = what it has now (when editing). */
async function writeClass(context: { db?: unknown; storage?: Storage }, id: string, input: ClassInput, before: ClassRow | null) {
	const db = context.db as AnyDb;
	const [category] = await db.select({ id: learnCategories.id }).from(learnCategories).where(eq(learnCategories.id, input.category)).limit(1);
	if (!category) bad("Choose a category.");
	if (input.startsAt && input.endsAt && input.endsAt <= input.startsAt) bad("It has to end after it starts.");

	const oldSpeakers = before
		? ((await db.select().from(learnClassSpeakers).where(eq(learnClassSpeakers.classId, id))) as SpeakerRow[])
		: [];
	const imageKey = input.image ? await saveImage(context.storage, input.image) : input.removeImage ? null : (before?.imageKey ?? null);
	const providerLogoKey = input.providerLogo
		? await saveImage(context.storage, input.providerLogo)
		: input.removeProviderLogo
			? null
			: (before?.providerLogoKey ?? null);
	const speakers: (typeof learnClassSpeakers.$inferInsert)[] = [];
	for (const [i, s] of input.speakers.entries()) {
		const old = s.id ? oldSpeakers.find((o) => o.id === s.id) : undefined;
		speakers.push({
			id: old?.id ?? crypto.randomUUID(),
			classId: id,
			name: s.name,
			title: s.title || null,
			photoKey: s.photo ? await saveImage(context.storage, s.photo) : s.removePhoto ? null : (old?.photoKey ?? null),
			sortOrder: i,
		});
	}

	const values = {
		categoryId: input.category,
		title: input.title,
		description: input.description || null,
		location: input.location || null,
		startsAt: input.startsAt || null,
		endsAt: input.endsAt || null,
		status: input.status,
		imageKey,
		providerName: input.providerName || null,
		providerLogoKey,
		level: input.level || null,
		duration: input.duration || null,
		badge: input.badge || null,
		priceSen: input.priceSen || null,
	};
	await db.batch([
		before ? db.update(learnClasses).set(values).where(eq(learnClasses.id, id)) : db.insert(learnClasses).values({ id, ...values }),
		db.delete(learnClassSpeakers).where(eq(learnClassSpeakers.classId, id)),
		...speakers.map((s) => db.insert(learnClassSpeakers).values(s)),
	]);
	const kept = new Set([imageKey, providerLogoKey, ...speakers.map((s) => s.photoKey)]);
	await deleteImages(
		context.storage,
		[before?.imageKey, before?.providerLogoKey, ...oldSpeakers.map((s) => s.photoKey)].filter((k) => !kept.has(k ?? null)),
	);
	return { id };
}

async function classById(db: AnyDb, id: string): Promise<ClassRow> {
	const [row] = (await db.select().from(learnClasses).where(eq(learnClasses.id, id)).limit(1)) as ClassRow[];
	if (!row) throw new ORPCError("NOT_FOUND", { message: "Class not found." });
	return row;
}

async function uniqueTicketId(db: AnyDb) {
	for (let attempt = 0; attempt < 20; attempt++) {
		const bytes = crypto.getRandomValues(new Uint8Array(6));
		// 31 characters: 256 isn't a multiple of it, but the tiny bias doesn't matter for a pass number.
		const id = `JGL-${[...bytes].map((b) => TICKET_CHARS[b % TICKET_CHARS.length]).join("")}`;
		const [taken] = await db.select({ id: learnJoinRequests.id }).from(learnJoinRequests).where(eq(learnJoinRequests.ticketId, id)).limit(1);
		if (!taken) return id;
	}
	throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "Couldn't make an entry pass. Please try again." });
}

async function categorySlug(db: AnyDb, name: string) {
	const base =
		name
			.toLowerCase()
			.normalize("NFKD")
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 40) || "category";
	const taken = new Set((await categoryList(db, false)).map((c) => c.id));
	if (!taken.has(base)) return base;
	let n = 2;
	while (taken.has(`${base}-${n}`)) n += 1;
	return `${base}-${n}`;
}

async function emailEntryPass(db: AnyDb, requestId: string) {
	const [row] = (await db
		.select({
			userId: learnJoinRequests.userId,
			ticketId: learnJoinRequests.ticketId,
			classId: learnClasses.id,
			title: learnClasses.title,
			startsAt: learnClasses.startsAt,
			location: learnClasses.location,
		})
		.from(learnJoinRequests)
		.innerJoin(learnClasses, eq(learnClasses.id, learnJoinRequests.classId))
		.where(eq(learnJoinRequests.id, requestId))
		.limit(1)) as { userId: string; ticketId: string | null; classId: string; title: string; startsAt: string | null; location: string | null }[];
	if (!row?.ticketId) return;
	await queueEmails(db, [
		{
			userId: row.userId,
			kind: "learn_entry_pass",
			params: {
				classTitle: row.title,
				ticket: row.ticketId,
				// The email has no date formatter for a wall-clock time: "18/12/2026, 20:00".
				when: row.startsAt ? row.startsAt.replace(/^(\d{4})-(\d{2})-(\d{2})T(.+)$/, "$3/$2/$1, $4") : "—",
				where: row.location ?? "—",
			},
			link: "/jobseeker/gigalearn",
		},
	]);
}

const idInput = z.object({ id: z.string().min(1) });

export const learnRouter = {
	// ── Everyone ──────────────────────────────────────────────────────────
	profileBanner: publicProcedure.handler(async ({ context }) => ({
		enabled: (await readSetting<boolean>(context.db, LEARN_PROFILE_BANNER_KEY))?.value === true,
	})),

	categories: publicProcedure.handler(async ({ context }) => (await categoryList(context.db, true)).map(({ id, name }) => ({ id, name }))),

	publicCounts: publicProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const [{ published }, visible] = await Promise.all([countsByCategory(db), categoryList(db, true)]);
		return Object.fromEntries(visible.map((c) => [c.id, published[c.id] ?? 0]));
	}),

	/** Published classes: all of them, or one category's. Soonest first, finished ones last. */
	publicList: publicProcedure
		.input(z.object({ category: z.string().optional(), limit: z.number().int().min(1).max(100).default(60) }).optional())
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const visible = new Set((await categoryList(db, true)).map((c) => c.id));
			const rows = await loadClasses(
				db,
				context.origin,
				and(eq(learnClasses.status, LEARN_CLASS_STATUS.PUBLISHED), input?.category ? eq(learnClasses.categoryId, input.category) : undefined),
			);
			const over = (c: { startsAt: string | null; endsAt: string | null }) => isLearnClassOver(c.startsAt, c.endsAt);
			return rows
				.filter((c) => visible.has(c.category))
				.map(({ status: _s, createdAt: _c, updatedAt: _u, ...c }) => ({ ...c, over: over(c) }))
				.sort((a, b) => {
					if (a.over !== b.over) return a.over ? 1 : -1;
					if (!a.startsAt || !b.startsAt) return a.startsAt ? -1 : b.startsAt ? 1 : 0;
					return a.over ? b.startsAt.localeCompare(a.startsAt) : a.startsAt.localeCompare(b.startsAt);
				})
				.slice(0, input?.limit ?? 60);
		}),

	// ── The jobseeker ─────────────────────────────────────────────────────
	myJoinRequests: protectedProcedure.handler(async ({ context }) => {
		const rows = await joinRequests(context.db, eq(learnJoinRequests.userId, context.session.user.id));
		return rows.map((r) => toJoinRequest(r, context.origin));
	}),

	requestJoin: protectedProcedure
		.input(z.object({ classId: z.string().min(1), affiliation: z.enum(LEARN_AFFILIATIONS) }))
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const [seeker] = await db.select({ id: jobseekerProfile.userId }).from(jobseekerProfile).where(eq(jobseekerProfile.userId, userId)).limit(1);
			if (!seeker) throw new ORPCError("FORBIDDEN", { message: "Only jobseekers can join a class." });
			const [found] = (await db
				.select({ cls: learnClasses, isPublic: learnCategories.isPublic })
				.from(learnClasses)
				.innerJoin(learnCategories, eq(learnCategories.id, learnClasses.categoryId))
				.where(eq(learnClasses.id, input.classId))
				.limit(1)) as { cls: ClassRow; isPublic: boolean }[];
			if (!found || found.cls.status !== LEARN_CLASS_STATUS.PUBLISHED || !found.isPublic) {
				throw new ORPCError("NOT_FOUND", { message: "Class not found." });
			}
			if (isLearnClassOver(found.cls.startsAt, found.cls.endsAt)) bad("This class is over.");
			await db
				.insert(learnJoinRequests)
				.values({ id: crypto.randomUUID(), classId: input.classId, userId, affiliation: input.affiliation })
				.onConflictDoNothing();
			return { ok: true };
		}),

	cancelJoinRequest: protectedProcedure.input(z.object({ classId: z.string().min(1) })).handler(async ({ context, input }) => {
		await (context.db as AnyDb)
			.delete(learnJoinRequests)
			.where(
				and(
					eq(learnJoinRequests.classId, input.classId),
					eq(learnJoinRequests.userId, context.session.user.id),
					eq(learnJoinRequests.status, LEARN_JOIN_STATUS.PENDING),
				),
			);
		return { ok: true };
	}),

	// ── Superadmin: classes ───────────────────────────────────────────────
	adminSetProfileBanner: adminProcedure.input(z.object({ enabled: z.boolean() })).handler(async ({ context, input }) => {
		await writeSetting(context.db, LEARN_PROFILE_BANNER_KEY, input.enabled);
		return { enabled: input.enabled };
	}),

	adminList: adminProcedure
		.input(z.object({ category: z.string().optional() }).optional())
		.handler(({ context, input }) => loadClasses(context.db, context.origin, input?.category ? eq(learnClasses.categoryId, input.category) : undefined)),

	adminGet: adminProcedure.input(idInput).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		const [row] = await loadClasses(db, context.origin, eq(learnClasses.id, input.id));
		if (!row) throw new ORPCError("NOT_FOUND", { message: "Class not found." });
		const categoryName = (await categoryList(db, false)).find((c) => c.id === row.category)?.name ?? null;
		return { ...row, categoryName };
	}),

	adminStats: adminProcedure.handler(({ context }) => countsByCategory(context.db)),

	adminCreate: adminProcedure
		.input(classFields)
		.handler(({ context, input }) => writeClass(context, `learn_${crypto.randomUUID()}`, input, null)),

	adminUpdate: adminProcedure.input(classFields.extend({ id: z.string().min(1) })).handler(async ({ context, input: { id, ...input } }) =>
		writeClass(context, id, input, await classById(context.db, id)),
	),

	/** With its speakers and everyone's requests. */
	adminDelete: adminProcedure.input(idInput).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		const row = await classById(db, input.id);
		const speakers = (await db.select().from(learnClassSpeakers).where(eq(learnClassSpeakers.classId, input.id))) as SpeakerRow[];
		await db.batch([
			db.delete(learnJoinRequests).where(eq(learnJoinRequests.classId, input.id)),
			db.delete(learnClassSpeakers).where(eq(learnClassSpeakers.classId, input.id)),
			db.delete(learnClasses).where(eq(learnClasses.id, input.id)),
		]);
		await deleteImages(context.storage, [row.imageKey, row.providerLogoKey, ...speakers.map((s) => s.photoKey)]);
		return { id: input.id };
	}),

	// ── Superadmin: categories ────────────────────────────────────────────
	adminCategories: adminProcedure.handler(async ({ context }) =>
		(await categoryList(context.db, false)).map(({ id, name, sortOrder, isPublic }) => ({ id, name, sortOrder, isPublic })),
	),

	adminCreateCategory: adminProcedure
		.input(z.object({ name: z.string().trim().min(1).max(60), isPublic: z.boolean().default(true) }))
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const current = await categoryList(db, false);
			if (current.some((c) => c.name.toLowerCase() === input.name.toLowerCase())) {
				throw new ORPCError("BAD_REQUEST", { message: "There's already a category with this name." });
			}
			const id = await categorySlug(db, input.name);
			const last = Math.max(-1, ...current.map((c) => c.sortOrder));
			await db.insert(learnCategories).values({ id, name: input.name, isPublic: input.isPublic, sortOrder: last + 1 });
			return { id };
		}),

	adminUpdateCategory: adminProcedure
		.input(z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(60), isPublic: z.boolean() }))
		.handler(async ({ context, input }) => {
			const updated = await (context.db as AnyDb)
				.update(learnCategories)
				.set({ name: input.name, isPublic: input.isPublic })
				.where(eq(learnCategories.id, input.id))
				.returning({ id: learnCategories.id });
			if (!updated[0]) throw new ORPCError("NOT_FOUND", { message: "Category not found." });
			return { id: input.id };
		}),

	adminReorderCategories: adminProcedure.input(z.object({ ids: z.array(z.string()).min(1).max(50) })).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		await db.batch(input.ids.map((id, i) => db.update(learnCategories).set({ sortOrder: i }).where(eq(learnCategories.id, id))));
		return { ok: true };
	}),

	adminDeleteCategory: adminProcedure.input(idInput).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		const [used] = (await db
			.select({ n: sql<number>`count(*)` })
			.from(learnClasses)
			.where(eq(learnClasses.categoryId, input.id))) as { n: number }[];
		if (Number(used?.n ?? 0) > 0) bad("This category still has classes. Move or delete them first.");
		await db.delete(learnCategories).where(eq(learnCategories.id, input.id));
		return { id: input.id };
	}),

	// ── Superadmin: who's coming ──────────────────────────────────────────
	adminJoinRequests: adminProcedure.input(z.object({ classId: z.string().min(1) })).handler(async ({ context, input }) => {
		const rows = await joinRequests(context.db, eq(learnJoinRequests.classId, input.classId));
		return rows.map((r) => toJoinRequest(r, context.origin));
	}),

	/** Requests still waiting, in all and per class. */
	adminJoinStats: adminProcedure.handler(async ({ context }) => {
		const rows = (await (context.db as AnyDb)
			.select({ classId: learnJoinRequests.classId, n: sql<number>`count(*)` })
			.from(learnJoinRequests)
			.where(eq(learnJoinRequests.status, LEARN_JOIN_STATUS.PENDING))
			.groupBy(learnJoinRequests.classId)) as { classId: string; n: number }[];
		const byClass = Object.fromEntries(rows.map((r) => [r.classId, Number(r.n)])) as Record<string, number>;
		return { pending: Object.values(byClass).reduce((a, b) => a + b, 0), classes: rows.length, byClass };
	}),

	/** Approve (a new entry pass, emailed), decline, or back to waiting. */
	adminDecideJoinRequest: adminProcedure
		.input(z.object({ id: z.string().min(1), decision: z.enum(["approve", "decline", "reset"]) }))
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const [before] = (await db.select().from(learnJoinRequests).where(eq(learnJoinRequests.id, input.id)).limit(1)) as (typeof learnJoinRequests.$inferSelect)[];
			if (!before) throw new ORPCError("NOT_FOUND", { message: "Request not found." });
			const approve = input.decision === "approve";
			// Approving someone already in: keep the pass they've been sent.
			if (approve && before.status === LEARN_JOIN_STATUS.APPROVED) return { ok: true, emailed: false };
			await db
				.update(learnJoinRequests)
				.set({
					status: approve ? LEARN_JOIN_STATUS.APPROVED : input.decision === "decline" ? LEARN_JOIN_STATUS.DECLINED : LEARN_JOIN_STATUS.PENDING,
					ticketId: approve ? await uniqueTicketId(db) : null,
					decidedAt: input.decision === "reset" ? null : new Date().toISOString(),
					decidedByAdminId: input.decision === "reset" ? null : context.session.user.id,
					checkedInAt: null,
				})
				.where(eq(learnJoinRequests.id, input.id));
			if (approve) await emailEntryPass(db, input.id);
			return { ok: true, emailed: approve };
		}),

	adminResendEntryPass: adminProcedure.input(idInput).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		const [row] = (await db.select().from(learnJoinRequests).where(eq(learnJoinRequests.id, input.id)).limit(1)) as (typeof learnJoinRequests.$inferSelect)[];
		if (!row) throw new ORPCError("NOT_FOUND", { message: "Request not found." });
		if (row.status !== LEARN_JOIN_STATUS.APPROVED || !row.ticketId) bad("Only approved requests have an entry pass.");
		await emailEntryPass(db, input.id);
		return { emailed: true };
	}),

	/** Checks someone in by their pass. With classId, only that class's passes. */
	adminCheckIn: adminProcedure
		.input(z.object({ ticketId: z.string().max(60), classId: z.string().optional() }))
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const ticketId = normalizeTicketId(input.ticketId);
			const [row] = ticketId ? await joinRequests(db, eq(learnJoinRequests.ticketId, ticketId)) : [];
			if (!row) return { kind: "not-found" as const, ticketId };
			const request = toJoinRequest(row, context.origin);
			const classTitle = (await classById(db, request.classId)).title;
			const base = { classId: request.classId, classTitle, request };
			if (input.classId && request.classId !== input.classId) return { kind: "other-class" as const, ...base };
			if (request.status !== LEARN_JOIN_STATUS.APPROVED) return { kind: "not-approved" as const, ...base };
			const checkedInAt = new Date().toISOString();
			const marked = await db
				.update(learnJoinRequests)
				.set({ checkedInAt })
				.where(and(eq(learnJoinRequests.id, request.id), sql`${learnJoinRequests.checkedInAt} is null`))
				.returning({ id: learnJoinRequests.id });
			if (!marked[0]) return { kind: "already" as const, ...base };
			return { kind: "checked-in" as const, ...base, request: { ...request, checkedInAt } };
		}),
};
