import { jobseekerProfile } from "@jobgiga-app/db/schema/auth";
import { coverLetters } from "@jobgiga-app/db/schema/jobseeker-tools";
import { job } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { loadApplicantProfile } from "../lib/applicants/rows";
import { generateCoverLetterContent, parseCoverLetterOptions } from "../lib/cover-letters/ai";
import { liveJobWhere } from "../lib/jobs/public-postings";
import { sanitizeDescriptionHtml } from "../lib/sanitize-html";
import { toIso } from "../shared/application-status";
import { isBlankHtml, MAX_JOB_POSTING_TEXT_LENGTH } from "../shared/cover-letter-options";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// The redesign's /api/jobseeker/cover-letters routes (GET/POST, [id]
// PATCH/DELETE, [id]/regenerate) and lib/cover-letters.ts, as oRPC
// procedures on the cover_letters table (packages/db/src/schema/
// jobseeker-tools.ts). Rules and error messages are the redesign's.
// Added for v3: `jobId` on create, when the jobseeker picks one of
// JobGiga's live postings to write for (the redesign only takes pasted text).

function fail(status: number, message: string): never {
	const code =
		status === 400
			? "BAD_REQUEST"
			: status === 404
				? "NOT_FOUND"
				: status === 429
					? "TOO_MANY_REQUESTS"
					: status === 502
						? "BAD_GATEWAY"
						: "INTERNAL_SERVER_ERROR";
	throw new ORPCError(code, { message });
}

function toRow(r: AnyDb) {
	return {
		id: r.id as string,
		jobId: (r.jobId as string | null) ?? null,
		companyName: r.companyName as string,
		jobTitle: r.jobTitle as string,
		jobPostingText: r.jobPostingText as string,
		content: r.content as string,
		createdAt: toIso(r.createdAt),
		updatedAt: toIso(r.updatedAt),
	};
}

export type CoverLetterRow = ReturnType<typeof toRow>;

/** The signed-in jobseeker's profile id — the redesign's "Finish onboarding first." (404) without one. */
async function profileIdFor(db: AnyDb, userId: string): Promise<string> {
	const [row] = await db
		.select({ id: jobseekerProfile.id })
		.from(jobseekerProfile)
		.where(eq(jobseekerProfile.userId, userId))
		.limit(1);
	if (!row) fail(404, "Finish onboarding first.");
	return row.id as string;
}

async function letterFor(db: AnyDb, profileId: string, id: string) {
	const [row] = await db
		.select()
		.from(coverLetters)
		.where(and(eq(coverLetters.id, id), eq(coverLetters.jobseekerProfileId, profileId)))
		.limit(1);
	return row ?? null;
}

const idInput = z.object({ id: z.string().max(100) });

export const coverLettersRouter = {
	// GET /api/jobseeker/cover-letters: their letters, newest first.
	list: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const profileId = await profileIdFor(db, context.session.user.id);
		const rows = await db
			.select()
			.from(coverLetters)
			.where(eq(coverLetters.jobseekerProfileId, profileId))
			.orderBy(desc(coverLetters.createdAt), desc(sql`rowid`));
		return { coverLetters: (rows as AnyDb[]).map(toRow) };
	}),

	// POST /api/jobseeker/cover-letters: generate a new letter from the
	// jobseeker's profile + a job posting, in the chosen tone, length and language.
	create: protectedProcedure
		.input(
			z.object({
				companyName: z.unknown().optional(),
				jobTitle: z.unknown().optional(),
				jobPostingText: z.unknown().optional(),
				options: z.unknown().optional(),
				jobId: z.string().max(100).nullish(),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const profile = await loadApplicantProfile(db, context.origin, userId);
			if (!profile) fail(404, "Finish onboarding first.");

			const { companyName, jobTitle, jobPostingText } = input;
			if (typeof companyName !== "string" || !companyName.trim()) fail(400, "Enter the company name.");
			if (typeof jobTitle !== "string" || !jobTitle.trim()) fail(400, "Enter the job title.");
			if (typeof jobPostingText !== "string" || !jobPostingText.trim()) fail(400, "Paste the job posting description.");
			const trimmedJobPostingText = jobPostingText.trim().slice(0, MAX_JOB_POSTING_TEXT_LENGTH);

			// v3: a picked JobGiga posting must still be live.
			let jobId: string | null = null;
			if (input.jobId) {
				const [live] = await db.select({ id: job.id }).from(job).where(liveJobWhere(eq(job.id, input.jobId))).limit(1);
				if (!live) fail(404, "This posting isn't available.");
				jobId = live.id as string;
			}

			const result = await generateCoverLetterContent({
				db,
				mimoKey: context.ai.mimoKey,
				userId,
				profile,
				companyName: companyName.trim(),
				jobTitle: jobTitle.trim(),
				jobPostingText: trimmedJobPostingText,
				options: parseCoverLetterOptions(input.options),
			});
			if (!result.ok) fail(result.status, result.error);

			const [row] = await db
				.insert(coverLetters)
				.values({
					id: crypto.randomUUID(),
					jobseekerProfileId: profile.id,
					jobId,
					companyName: companyName.trim(),
					jobTitle: jobTitle.trim(),
					jobPostingText: trimmedJobPostingText,
					content: result.content,
				})
				.returning();
			return { coverLetter: toRow(row) };
		}),

	// PATCH /api/jobseeker/cover-letters/[id]: save edits — any of
	// `content`, `companyName`, `jobTitle`.
	update: protectedProcedure
		.input(
			z.object({
				id: z.string().max(100),
				content: z.unknown().optional(),
				companyName: z.unknown().optional(),
				jobTitle: z.unknown().optional(),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const profileId = await profileIdFor(db, context.session.user.id);
			const { content, companyName, jobTitle } = input;
			const changes: { content?: string; companyName?: string; jobTitle?: string } = {};

			if (content !== undefined) {
				// An emptied rich-text editor still holds tags like "<p></p>", so check
				// for actual words, not just a non-empty string.
				if (typeof content !== "string" || isBlankHtml(content)) fail(400, "Cover letter can't be empty.");
				changes.content = sanitizeDescriptionHtml(content.trim());
			}
			if (companyName !== undefined) {
				if (typeof companyName !== "string" || !companyName.trim()) fail(400, "Enter the company name.");
				changes.companyName = companyName.trim();
			}
			if (jobTitle !== undefined) {
				if (typeof jobTitle !== "string" || !jobTitle.trim()) fail(400, "Enter the job title.");
				changes.jobTitle = jobTitle.trim();
			}
			if (Object.keys(changes).length === 0) fail(400, "Nothing to save.");

			const [row] = await db
				.update(coverLetters)
				.set({ ...changes, updatedAt: sql`(datetime('now'))` })
				.where(and(eq(coverLetters.id, input.id), eq(coverLetters.jobseekerProfileId, profileId)))
				.returning();
			if (!row) fail(404, "Cover letter not found.");
			return { coverLetter: toRow(row) };
		}),

	// DELETE /api/jobseeker/cover-letters/[id].
	delete: protectedProcedure.input(idInput).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const profileId = await profileIdFor(db, context.session.user.id);
		const [row] = await db
			.delete(coverLetters)
			.where(and(eq(coverLetters.id, input.id), eq(coverLetters.jobseekerProfileId, profileId)))
			.returning({ id: coverLetters.id });
		if (!row) fail(404, "Cover letter not found.");
		return { ok: true as const };
	}),

	// POST /api/jobseeker/cover-letters/[id]/regenerate: rewrite an existing
	// letter from its saved job posting, in a (possibly different) tone,
	// length or language — replaces the letter's content.
	regenerate: protectedProcedure
		.input(z.object({ id: z.string().max(100), options: z.unknown().optional() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const profile = await loadApplicantProfile(db, context.origin, userId);
			if (!profile) fail(404, "Finish onboarding first.");
			const letter = await letterFor(db, profile.id, input.id);
			if (!letter) fail(404, "Cover letter not found.");

			const result = await generateCoverLetterContent({
				db,
				mimoKey: context.ai.mimoKey,
				userId,
				profile,
				companyName: letter.companyName,
				jobTitle: letter.jobTitle,
				jobPostingText: letter.jobPostingText,
				options: parseCoverLetterOptions(input.options),
			});
			if (!result.ok) fail(result.status, result.error);

			const [row] = await db
				.update(coverLetters)
				.set({ content: result.content, updatedAt: sql`(datetime('now'))` })
				.where(and(eq(coverLetters.id, letter.id), eq(coverLetters.jobseekerProfileId, profile.id)))
				.returning();
			return { coverLetter: toRow(row) };
		}),
};

