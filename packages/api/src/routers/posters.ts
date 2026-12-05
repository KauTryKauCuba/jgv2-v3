import { organization } from "@jobgiga-app/db/schema/auth";
import { job, jobPosters } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, desc, eq, isNotNull, lt } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { logAiUsage } from "../lib/ai/usage";
import { loadEmployerAccess } from "../lib/employer/dashboard";
import { namesByJob, postingFromRow } from "../lib/jobs/posting";
import { buildPosterPrompt, type CompanyInfo, derivePostingContent } from "../lib/posters/content";
import {
	getPosterImageTaskResult,
	POSTER_GENERATION_STALE_MS,
	POSTER_IMAGE_MODEL,
	submitPosterImageTask,
} from "../lib/posters/icreat";
import { samplePosterSvg } from "../lib/posters/sample";
import { fileUrl, saveBufferUpload } from "../lib/uploads";
import { toIso, toPostingStatus } from "../shared/application-status";
import { isPosterStyle, POSTER_HISTORY_LIMIT, POSTER_STYLES, type PosterStyle } from "../shared/posters";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// The redesign's Poster generator (src/app/employer/jobs/poster-generator
// and /api/employer/job-postings/[id]/poster/{start,status,history}), on
// v1's job table:
// - job.poster_key / poster_generating_since / poster_task_id /
//   poster_pending_style (added) say what's showing and what's generating;
// - job_posters (added) keeps every finished poster.
// Owners and Admins only, as in the redesign. One poster per company
// generates at a time — enforced here, not just in the page.
// Different on purpose: the image is saved through v3's storage module
// (posters/…); without ICREAT_API_KEY a labelled sample poster is drawn
// instead; the logo is passed to icreat from /files (logos are public there)
// rather than the redesign's sharp-converted logo.png route.

const SAMPLE_TASK_PREFIX = "sample:";
const nowIso = () => new Date().toISOString();

async function requireFullAccess(context: { db: unknown; session: { user: { id: string } }; activeOrganizationId?: string | null }) {
	const db = context.db as AnyDb;
	const access = await loadEmployerAccess(db, context.session.user.id, context.activeOrganizationId);
	if (!access) throw new ORPCError("NOT_FOUND", { message: "Not found." });
	if (!access.fullAccess) throw new ORPCError("FORBIDDEN", { message: "Only owners and admins can make posters." });
	return access;
}

async function loadOwnJob(db: AnyDb, organizationId: string, jobId: string) {
	const [row] = (await db
		.select()
		.from(job)
		.where(and(eq(job.id, jobId), eq(job.organizationId, organizationId)))
		.limit(1)) as AnyDb[];
	if (!row) throw new ORPCError("NOT_FOUND", { message: "Not found." });
	return row;
}

const clearGenerating = { posterGeneratingSince: null, posterTaskId: null, posterPendingStyle: null };

export const postersRouter = {
	// The page: the company's live postings, each with its latest poster and
	// whether one is generating. The web formats the labels.
	page: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const access = await requireFullAccess(context);
		const rows = ((await db
			.select()
			.from(job)
			.where(eq(job.organizationId, access.organizationId))
			.orderBy(desc(job.createdAt))) as AnyDb[]).filter((r) => toPostingStatus(r.status) === "active");
		return {
			postings: rows.map((r) => {
				const p = postingFromRow(r, { skills: [], benefits: [] });
				return {
					id: p.id,
					title: p.title,
					location: p.location,
					employmentType: p.employmentType,
					workArrangement: p.workArrangement,
					salaryMin: p.salaryMin as number | null,
					salaryMax: p.salaryMax as number | null,
					salaryPeriod: p.salaryPeriod as string,
					showSalary: p.showSalary,
					posterUrl: fileUrl(context.origin, r.posterKey) ?? null,
					posterGeneratingSince: (r.posterGeneratingSince as string | null) ?? null,
				};
			}),
			styles: POSTER_STYLES,
		};
	}),

	// The redesign's poster/start: begins one generation for a posting.
	start: protectedProcedure
		.input(z.object({ jobId: z.string(), style: z.string().optional() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const access = await requireFullAccess(context);
			const row = await loadOwnJob(db, access.organizationId, input.jobId);
			if (toPostingStatus(row.status) !== "active") {
				throw new ORPCError("BAD_REQUEST", { message: "Posters can be made for live postings only." });
			}
			const style: PosterStyle = isPosterStyle(input.style) ? input.style : "playful";

			// Self-heal a generation stuck past the cutoff before checking the lock,
			// or one dropped task would block the company's posters for good.
			await db
				.update(job)
				.set(clearGenerating)
				.where(
					and(
						eq(job.organizationId, access.organizationId),
						lt(job.posterGeneratingSince, new Date(Date.now() - POSTER_GENERATION_STALE_MS).toISOString()),
					),
				);
			// Includes this posting too: a double-click or two tabs must not start two paid generations.
			const [busy] = (await db
				.select({ id: job.id })
				.from(job)
				.where(and(eq(job.organizationId, access.organizationId), isNotNull(job.posterGeneratingSince)))
				.limit(1)) as { id: string }[];
			if (busy) {
				throw new ORPCError("CONFLICT", { message: "Only one poster can generate at a time — wait for the current one to finish." });
			}

			let taskId: string;
			const apiKey = context.ai.icreatKey;
			if (apiKey) {
				const [org] = (await db
					.select({ name: organization.displayName, email: organization.email, logo: organization.companyLogo })
					.from(organization)
					.where(eq(organization.id, access.organizationId))
					.limit(1)) as { name: string; email: string | null; logo: string | null }[];
				// icreat fetches the logo itself: only from a public https address,
				// and only a png/jpg/webp file (the model refuses anything else).
				const logoUrl =
					org?.logo && /^https:\/\//.test(context.origin) && /\.(png|jpe?g|webp)$/i.test(org.logo)
						? fileUrl(context.origin, org.logo)
						: null;
				const company: CompanyInfo = { name: org?.name ?? "", contactEmail: org?.email ?? null, hasLogo: !!logoUrl };
				const skills = (await namesByJob(db, [row.id], "skills")).get(row.id) ?? [];
				const posting = postingFromRow(row, { skills, benefits: [] });
				const submitted = await submitPosterImageTask(apiKey, buildPosterPrompt(posting, company, style), logoUrl ? [logoUrl] : undefined);
				if (!submitted.ok) throw new ORPCError("BAD_GATEWAY", { message: submitted.error });
				taskId = submitted.taskId;
			} else {
				taskId = `${SAMPLE_TASK_PREFIX}${crypto.randomUUID()}`;
			}

			const since = nowIso();
			await db
				.update(job)
				.set({ posterGeneratingSince: since, posterTaskId: taskId, posterPendingStyle: style, posterKey: null })
				.where(and(eq(job.id, row.id), eq(job.organizationId, access.organizationId)));
			return { posterGeneratingSince: since };
		}),

	// The redesign's poster/status, polled every few seconds while generating.
	// Saves the finished image to storage rather than keeping icreat's URL,
	// which isn't guaranteed to last.
	status: protectedProcedure.input(z.object({ jobId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const access = await requireFullAccess(context);
		const row = await loadOwnJob(db, access.organizationId, input.jobId);
		const current = () => fileUrl(context.origin, row.posterKey) ?? null;
		if (!row.posterGeneratingSince || !row.posterTaskId) {
			return { generating: false, posterUrl: current(), error: null as string | null };
		}
		const own = and(eq(job.id, row.id), eq(job.organizationId, access.organizationId));

		if (Date.now() - new Date(row.posterGeneratingSince).getTime() > POSTER_GENERATION_STALE_MS) {
			await db.update(job).set(clearGenerating).where(own);
			return { generating: false, posterUrl: null, error: "Poster generation timed out. Try again." };
		}

		const style: PosterStyle = isPosterStyle(row.posterPendingStyle) ? row.posterPendingStyle : "playful";
		const isSample = String(row.posterTaskId).startsWith(SAMPLE_TASK_PREFIX);
		let bytes: Uint8Array;
		let mimeType: string;
		let costUsd: number | null = null;
		if (isSample) {
			const [org] = (await db
				.select({ name: organization.displayName, email: organization.email })
				.from(organization)
				.where(eq(organization.id, access.organizationId))
				.limit(1)) as { name: string; email: string | null }[];
			const skills = (await namesByJob(db, [row.id], "skills")).get(row.id) ?? [];
			const content = derivePostingContent(postingFromRow(row, { skills, benefits: [] }));
			bytes = new TextEncoder().encode(
				samplePosterSvg(content, { name: org?.name ?? "", contactEmail: org?.email ?? null, hasLogo: false }, style),
			);
			mimeType = "image/svg+xml";
		} else {
			const apiKey = context.ai.icreatKey;
			if (!apiKey) {
				await db.update(job).set(clearGenerating).where(own);
				return { generating: false, posterUrl: null, error: "Poster generation is not configured." };
			}
			const result = await getPosterImageTaskResult(apiKey, row.posterTaskId);
			if (result.status === "PENDING" || result.status === "PROCESSING") {
				return { generating: true, posterUrl: null, error: null };
			}
			if (result.status === "FAILED") {
				await db.update(job).set(clearGenerating).where(own);
				return { generating: false, posterUrl: null, error: result.error };
			}
			try {
				const res = await fetch(result.imageUrl, { signal: AbortSignal.timeout(30_000) });
				if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
				bytes = new Uint8Array(await res.arrayBuffer());
				mimeType = (res.headers.get("content-type") ?? "image/png").split(";")[0]!.trim();
			} catch (err) {
				// Try again on the next poll.
				console.error("Failed to download generated poster:", err);
				return { generating: true, posterUrl: null, error: null };
			}
			costUsd = result.costUsd;
		}

		if (!context.storage) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "File storage isn't set up." });
		const key = await saveBufferUpload(context.storage, bytes, mimeType, "posters");
		// Only the poll that wins this (two tabs, overlapping polls) records it.
		const won = (await db
			.update(job)
			.set({ posterKey: key, ...clearGenerating })
			.where(and(own, eq(job.posterTaskId, row.posterTaskId)))
			.returning({ id: job.id })) as { id: string }[];
		if (won.length === 0) {
			await context.storage.delete(key).catch(() => {});
			const [fresh] = (await db.select({ posterKey: job.posterKey }).from(job).where(own).limit(1)) as { posterKey: string | null }[];
			return { generating: false, posterUrl: fileUrl(context.origin, fresh?.posterKey) ?? null, error: null };
		}
		await db.insert(jobPosters).values({
			id: crypto.randomUUID(),
			jobId: row.id,
			posterKey: key,
			style,
			createdByUserId: context.session.user.id,
		});
		await logAiUsage(db, {
			feature: "poster_generation",
			provider: isSample ? "stub" : "icreat",
			model: isSample ? "sample" : POSTER_IMAGE_MODEL,
			callCount: 1,
			actualCostUsd: costUsd,
			userId: context.session.user.id,
			organizationId: access.organizationId,
		});
		return { generating: false, posterUrl: fileUrl(context.origin, key) ?? null, error: null };
	}),

	// The redesign's poster/history: the latest posters for a posting, newest first.
	history: protectedProcedure.input(z.object({ jobId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const access = await requireFullAccess(context);
		const row = await loadOwnJob(db, access.organizationId, input.jobId);
		const rows = (await db
			.select({ id: jobPosters.id, posterKey: jobPosters.posterKey, style: jobPosters.style, createdAt: jobPosters.createdAt })
			.from(jobPosters)
			.where(eq(jobPosters.jobId, row.id))
			.orderBy(desc(jobPosters.createdAt))
			.limit(POSTER_HISTORY_LIMIT)) as { id: string; posterKey: string; style: string; createdAt: string }[];
		return {
			posters: rows.map((p) => ({
				id: p.id,
				posterUrl: fileUrl(context.origin, p.posterKey) ?? "",
				style: p.style,
				createdAt: toIso(p.createdAt),
			})),
		};
	}),
};
