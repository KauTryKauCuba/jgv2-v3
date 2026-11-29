import { ORPCError } from "@orpc/server";
import { protectedProcedure } from "../index";
import { extractResumeText } from "../lib/resume/extract-text";
import {
	getLatestResumeReview,
	loadResumeFile,
	loadReviewProfile,
	resumeKind,
	reviewsUsedToday,
	runResumeReview,
} from "../lib/resume-review/review";
import { fileUrl } from "../lib/uploads";
import { toIso } from "../shared/application-status";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// The redesign's Resume Review: the page's data (src/app/jobseeker/
// resume-review/page.tsx) and POST /api/jobseeker/resume-review, as oRPC
// procedures on the resume_reviews table. The resume itself is opened from
// v3's /files route (the redesign had its own /resume-review/file route).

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

export const resumeReviewRouter = {
	// Everything the page shows on load: the resume (name, kind, where to
	// open it — or, for a Word file, the text read from it), the newest
	// review and how many reviews were used in the last 24 hours.
	page: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const profile = await loadReviewProfile(db, context.session.user.id);
		if (!profile) fail(404, "Finish setting up your profile first.");
		const [latest, usedToday] = await Promise.all([getLatestResumeReview(db, profile.id), reviewsUsedToday(db, profile.id)]);
		const resumeKey = profile.resumeUrl ?? null;
		const kind = resumeKind(resumeKey, profile.resumeFileName);

		// Browsers can't show a Word file, so the viewer shows the text we read from it instead.
		let docxText: string | null = null;
		if (resumeKey && kind === "docx") {
			const file = await loadResumeFile(context.storage, resumeKey);
			docxText = file ? await extractResumeText(file, "resume.docx").catch(() => null) : null;
		}

		return {
			resumeFileName: profile.resumeFileName ?? null,
			resumeKind: resumeKey ? kind : null,
			// Where the viewer loads the PDF from; changes whenever a new file is uploaded.
			resumeFileUrl: resumeKey ? fileUrl(context.origin, resumeKey) : null,
			docxText,
			review: latest
				? { result: latest.result, createdAt: toIso(latest.createdAt), forCurrentResume: latest.resumeUrl === resumeKey }
				: null,
			usedToday,
		};
	}),

	// POST /api/jobseeker/resume-review: runs a review of the current resume.
	// Takes a few seconds (one AI call); the page shows progress meanwhile.
	run: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const profile = await loadReviewProfile(db, userId);
		if (!profile) fail(400, "Finish setting up your profile first.");

		const outcome = await runResumeReview({
			db,
			storage: context.storage,
			origin: context.origin,
			mimoKey: context.ai.mimoKey,
			userId,
			profile,
		});
		if (!outcome.ok) {
			// The page still learns how many reviews are left (the redesign sends usedToday with the error).
			const code =
				outcome.status === 429
					? "TOO_MANY_REQUESTS"
					: outcome.status === 400
						? "BAD_REQUEST"
						: outcome.status === 502
							? "BAD_GATEWAY"
							: "INTERNAL_SERVER_ERROR";
			throw new ORPCError(code, { message: outcome.error, data: { usedToday: await reviewsUsedToday(db, profile.id) } });
		}
		return { result: outcome.result, createdAt: toIso(outcome.createdAt), usedToday: await reviewsUsedToday(db, profile.id) };
	}),
};
