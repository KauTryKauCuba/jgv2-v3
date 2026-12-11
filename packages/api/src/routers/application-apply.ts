import { jobseekerProfile } from "@jobgiga-app/db/schema/auth";
import { APPLICATION_STATUS, application, applicationStages, job } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { liveJobWhere, screeningRequirementsOf } from "../lib/jobs/public-postings";
import { applicationNotificationContext, jobNotificationRecipients, notify } from "../lib/notifications/notify";
import { isLanguageArray, isOptionalInt, isOptionalString } from "../shared/job-posting-validation";
import { type ScreeningAnswers, screeningEligibilityCheck } from "../shared/matching";
import type { CustomAnswer } from "../shared/screening-questions";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// The jobseeker's Apply (the redesign's POST /api/jobseeker/applications),
// under v1's name application.apply, on v1's tables:
// - application: status "received" (the redesign's "applied"), the
//   resume from the profile (v1's resume_file_url / resume_file_name), and
//   the screening answers with their result (v3's screening_* columns);
// - application_stages: the first "received" row, as v1's apply writes.
// Left out, as v3 has none of them yet: cover letters, the video-pitch
// nudge and v1's match-score recalculation.

// SQLite's own "YYYY-MM-DD HH:MM:SS", read when called (Workers' 1970 rule).
const sqliteNow = () => new Date().toISOString().replace("T", " ").slice(0, 19);

// One answer per question; which field is filled depends on the question's type.
function isCustomAnswerArray(value: unknown): value is CustomAnswer[] {
	return (
		Array.isArray(value) &&
		value.every((v) => {
			if (!v || typeof v !== "object") return false;
			const a = v as Record<string, unknown>;
			return (
				typeof a.questionId === "string" &&
				(a.answer === undefined || typeof a.answer === "boolean") &&
				(a.choice === undefined || (typeof a.choice === "string" && a.choice.length <= 200)) &&
				(a.number === undefined || a.number === null || (typeof a.number === "number" && Number.isFinite(a.number))) &&
				(a.text === undefined || (typeof a.text === "string" && a.text.length <= 1000))
			);
		})
	);
}

/** The answers as sent → what's stored, keeping only well-formed parts (the redesign's rules). */
function readScreeningAnswers(value: unknown): ScreeningAnswers {
	const raw = (value ?? {}) as Record<string, unknown>;
	return {
		yearsExperience: isOptionalInt(raw.yearsExperience) ? (raw.yearsExperience ?? null) : null,
		qualificationTier: isOptionalString(raw.qualificationTier) ? (raw.qualificationTier ?? null) : null,
		drivingLicense: isOptionalString(raw.drivingLicense) ? (raw.drivingLicense ?? null) : null,
		languages: isLanguageArray(raw.languages) ? raw.languages : [],
		workAuthorization: isOptionalString(raw.workAuthorization) ? (raw.workAuthorization ?? null) : null,
		customAnswers: isCustomAnswerArray(raw.customAnswers) ? raw.customAnswers : [],
	};
}

export const applicationApplyProcedures = {
	// The redesign's apply: a finished jobseeker profile, a live posting, and
	// — when the posting has screening on — the answers, checked against
	// exactly what the employer asked. Applying twice is fine: the second
	// time just says so.
	apply: protectedProcedure
		.input(z.object({ jobId: z.string().min(1), screeningAnswers: z.unknown().optional() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const [profile] = (await db
				.select({ id: jobseekerProfile.id, resumeUrl: jobseekerProfile.resumeUrl, resumeFileName: jobseekerProfile.resumeFileName })
				.from(jobseekerProfile)
				.where(eq(jobseekerProfile.userId, userId))
				.limit(1)) as AnyDb[];
			if (!profile) throw new ORPCError("BAD_REQUEST", { message: "Finish your profile before applying." });

			const [posting] = (await db.select().from(job).where(liveJobWhere(eq(job.id, input.jobId))).limit(1)) as AnyDb[];
			if (!posting) throw new ORPCError("BAD_REQUEST", { message: "This posting isn't accepting applications." });

			// Only trusted when the posting actually has screening on.
			let screeningAnswers: ScreeningAnswers | null = null;
			let screeningEligible: boolean | null = null;
			let screeningPreferredMet: number | null = null;
			let screeningPreferredTotal: number | null = null;
			if (posting.screeningEnabled) {
				screeningAnswers = readScreeningAnswers(input.screeningAnswers);
				const check = screeningEligibilityCheck(screeningRequirementsOf(posting), screeningAnswers);
				screeningEligible = check.eligible;
				screeningPreferredMet = check.preferredMet;
				screeningPreferredTotal = check.preferredTotal;
			}

			const [existing] = (await db
				.select({ id: application.id, status: application.status })
				.from(application)
				.where(and(eq(application.jobId, input.jobId), eq(application.userId, userId)))
				.limit(1)) as AnyDb[];
			// One they withdrew is reopened by applying again (v1 lets them reapply).
			const reopening = existing?.status === APPLICATION_STATUS.WITHDRAWN;
			if (existing && !reopening) return { ok: true as const, alreadyApplied: true };

			const id = reopening ? (existing.id as string) : crypto.randomUUID();
			const now = sqliteNow();
			const values = {
				status: APPLICATION_STATUS.RECEIVED,
				resumeFileUrl: profile.resumeUrl ?? null,
				resumeFileName: profile.resumeFileName ?? null,
				screeningAnswers,
				screeningEligible,
				screeningPreferredMet,
				screeningPreferredTotal,
				dateApplied: now,
				updatedAt: now,
			};
			await db.batch([
				reopening
					? db.update(application).set(values).where(eq(application.id, id))
					: db.insert(application).values({ id, jobId: input.jobId, userId, createdAt: now, ...values }),
				db.insert(applicationStages).values({
					id: crypto.randomUUID(),
					applicationId: id,
					stageName: APPLICATION_STATUS.RECEIVED,
					status: "active",
					createdAt: now,
					updatedAt: now,
				}),
			]);
			// The redesign tells the job's hiring team: Owners, Admins and its Hiring managers.
			const ctx = await applicationNotificationContext(db, id);
			if (ctx) {
				await notify(db, await jobNotificationRecipients(db, ctx.organizationId, ctx.jobId), "employer", {
					type: "new_application",
					params: { job: ctx.jobTitle, applicant: ctx.applicantName },
					link: `/employer/applicants?jobId=${ctx.jobId}`,
					jobId: ctx.jobId,
					applicationId: id,
				});
			}
			return { ok: true as const, alreadyApplied: false };
		}),

	// Which postings the signed-in jobseeker has applied to (the redesign's
	// getAppliedJobPostingIds), for the job list's "Applied" buttons.
	appliedJobIds: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const rows = (await db
			.select({ jobId: application.jobId })
			.from(application)
			// Not the ones they withdrew: those can be applied to again.
			.where(and(eq(application.userId, context.session.user.id), ne(application.status, APPLICATION_STATUS.WITHDRAWN)))) as {
			jobId: string;
		}[];
		return [...new Set(rows.map((r) => r.jobId))];
	}),
};
