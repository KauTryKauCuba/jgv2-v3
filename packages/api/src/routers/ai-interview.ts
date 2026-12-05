import { AI_INTERVIEW_STATUS, aiInterviewQuestions, aiInterviews } from "@jobgiga-app/db/schema/video-interviews";
import { application } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { extensionForMime } from "../lib/uploads";
import { loadEmployerApplication } from "../lib/video-interviews/access";
import { draftInterviewQuestions } from "../lib/video-interviews/ai-interview-ai";
import {
	deleteInterviewMedia,
	getAiInterviewContext,
	getEmployerAiInterview,
	getInterviewRowByApplication,
	getJobseekerAiInterview,
	getJobseekerAiInterviewSummaries,
	isStuckProcessing,
	processInterview,
	sqliteNow,
	sqliteTime,
} from "../lib/video-interviews/ai-interview";
import { deleteStoredMedia } from "../lib/video-interviews/video-pitch";
import {
	AI_INTERVIEW_ANSWER_SECONDS,
	AI_INTERVIEW_DEADLINE_DAYS,
	AI_INTERVIEW_MAX_ATTEMPTS,
	AI_INTERVIEW_MAX_KEY_POINT_LENGTH,
	AI_INTERVIEW_MAX_KEY_POINTS,
	AI_INTERVIEW_MAX_QUESTION_LENGTH,
	AI_INTERVIEW_MAX_SPEECH_BYTES,
	AI_INTERVIEW_MAX_UPLOAD_BYTES,
	AI_INTERVIEW_QUESTION_COUNT,
	type AiInterviewDraftQuestion,
} from "../shared/ai-interview";
import { toPipelineStatus } from "../shared/application-status";
import { applicationNotificationContext, notify } from "../lib/notifications/notify";

// The redesign's AI interview routes as oRPC procedures, same rules and
// messages:
// - employer: api/employer/ai-interviews (GET → forApplication, POST → send),
//   …/draft (draft), …/[id] (PATCH → update: cancel / extend / retry), and
//   …/[id]/media/[questionId] — v3's /files route, which checks the same
//   scope (apps/server/src/app.ts).
// - jobseeker: api/jobseeker/ai-interviews/[id]/{start,answers/[questionId],submit},
//   the room page's loader (get) and My Applications' summaries.
// Different on purpose (no ffmpeg in the API): an answer is stored as the
// browser recorded it, and the browser also sends a 16 kHz WAV of it for
// speech-to-text. The answer's length is read from that WAV.
// Not ported: the notifications and invite emails (v3 has neither yet).

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

const DAY_MS = 24 * 60 * 60 * 1000;
const ANSWER_TYPES = ["video/webm", "video/mp4", "audio/webm", "audio/mp4", "audio/ogg"];

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}
function conflict(message: string): never {
	throw new ORPCError("CONFLICT", { message });
}
function notFound(): never {
	throw new ORPCError("NOT_FOUND", { message: "Not found." });
}

function parseQuestions(value: AiInterviewDraftQuestion[]): AiInterviewDraftQuestion[] | null {
	if (value.length !== AI_INTERVIEW_QUESTION_COUNT) return null;
	const out: AiInterviewDraftQuestion[] = [];
	for (const q of value) {
		const question = q.question.replace(/\s+/g, " ").trim();
		if (!question || question.length > AI_INTERVIEW_MAX_QUESTION_LENGTH) return null;
		const keyPoints = q.keyPoints.map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => p.length > 0);
		if (keyPoints.length === 0 || keyPoints.length > AI_INTERVIEW_MAX_KEY_POINTS) return null;
		if (keyPoints.some((p) => p.length > AI_INTERVIEW_MAX_KEY_POINT_LENGTH)) return null;
		out.push({ question, keyPoints });
	}
	return out;
}

function typeFromName(name: string): string {
	const ext = name.split(".").pop()?.toLowerCase() ?? "";
	return ({ webm: "video/webm", mp4: "video/mp4", m4a: "audio/mp4", weba: "audio/webm", ogg: "audio/ogg" } as Record<string, string>)[ext] ?? "";
}

/** Seconds of audio in a 16-bit PCM WAV (its "data" chunk), or null if it isn't one. */
function wavSeconds(bytes: Uint8Array): number | null {
	if (bytes.length < 44) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const tag = (at: number) => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);
	if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
	let byteRate = 0;
	let offset = 12;
	while (offset + 8 <= bytes.length) {
		const id = tag(offset);
		const size = view.getUint32(offset + 4, true);
		if (id === "fmt ") byteRate = view.getUint32(offset + 16, true);
		if (id === "data") return byteRate > 0 ? Math.min(size, bytes.length - offset - 8) / byteRate : null;
		offset += 8 + size + (size % 2);
	}
	return null;
}

/** The employer's application, or 404 (the redesign's loadEmployerApplication). */
async function requireEmployerApplication(context: { db: unknown; session: { user: { id: string } }; activeOrganizationId: string | null }, applicationId: string) {
	const found = await loadEmployerApplication(context.db as AnyDb, context.session.user.id, context.activeOrganizationId, applicationId);
	if (!found) notFound();
	return found;
}

/** The redesign's loadJobseekerInterview: one AI interview, only if it is addressed to this jobseeker. */
async function requireJobseekerInterview(db: AnyDb, userId: string, interviewId: string) {
	const ctx = await getAiInterviewContext(db, interviewId);
	if (!ctx || ctx.applicantUserId !== userId) notFound();
	return ctx;
}

const EXPIRED_MESSAGE = "The deadline has passed. Ask the employer for more time.";

/** The redesign's AI interview messages to the applicant (invite, new deadline, cancelled). */
async function notifyApplicant(
	db: AnyDb,
	applicationId: string,
	message: { type: "ai_interview_invite" | "ai_interview_extended" | "ai_interview_cancelled"; deadlineDay?: string; link: string },
) {
	const ctx = await applicationNotificationContext(db, applicationId);
	if (!ctx) return;
	await notify(db, [ctx.jobseekerUserId], "jobseeker", {
		type: message.type,
		params: {
			company: ctx.companyName,
			job: ctx.jobTitle,
			count: AI_INTERVIEW_QUESTION_COUNT,
			...(message.deadlineDay ? { deadlineDay: message.deadlineDay } : {}),
		},
		link: message.link,
		jobId: ctx.jobId,
		applicationId,
	});
}

export const aiInterviewRouter = {
	// ── Employer ──────────────────────────────────────────────────────────

	// GET api/employer/ai-interviews: the AI interview for one application (null if none was sent).
	forApplication: protectedProcedure.input(z.object({ applicationId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const found = await requireEmployerApplication(context, input.applicationId);
		const interview = await getEmployerAiInterview(db, context.origin, context.storage, found.application.id);
		// A run the server lost (restarted mid-analysis) is picked up again.
		if (interview && found.canManage) {
			const row = await getInterviewRowByApplication(db, found.application.id);
			if (row && isStuckProcessing(row)) context.waitUntil(processInterview(db, context.ai, context.storage, row.id));
		}
		return {
			interview,
			canManage: found.canManage,
			applicationStatus: toPipelineStatus(found.application.status),
		};
	}),

	// POST …/draft: drafts the five questions for the employer to review. Nothing is saved or sent.
	draft: protectedProcedure.input(z.object({ applicationId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const found = await requireEmployerApplication(context, input.applicationId);
		if (!found.canManage) throw new ORPCError("FORBIDDEN", { message: "You can't send an AI interview for this candidate." });
		if (toPipelineStatus(found.application.status) !== "shortlisted") {
			conflict("An AI interview can be sent to shortlisted applicants.");
		}
		const result = await draftInterviewQuestions(db, context.ai, context.session.user.id, {
			title: found.application.postingTitle,
			description: found.application.postingDescription,
			responsibilities: found.application.postingResponsibilities,
			skills: found.application.postingSkills,
		});
		if (!result.ok) throw new ORPCError(result.status >= 500 ? "BAD_GATEWAY" : "BAD_REQUEST", { message: result.error });
		return { questions: result.questions };
	}),

	// POST api/employer/ai-interviews: sends it — saves the approved questions.
	send: protectedProcedure
		.input(
			z.object({
				applicationId: z.string(),
				questions: z.array(z.object({ question: z.string(), keyPoints: z.array(z.string()) })),
				answerSeconds: z.number(),
				deadlineDays: z.number(),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const found = await requireEmployerApplication(context, input.applicationId);
			if (!found.canManage) throw new ORPCError("FORBIDDEN", { message: "You can't send an AI interview for this candidate." });
			if (toPipelineStatus(found.application.status) !== "shortlisted") {
				conflict("An AI interview can be sent to shortlisted applicants.");
			}
			const questions = parseQuestions(input.questions);
			if (!questions) bad(`Send exactly ${AI_INTERVIEW_QUESTION_COUNT} questions, each with at least one key point.`);
			if (!(AI_INTERVIEW_ANSWER_SECONDS as readonly number[]).includes(input.answerSeconds)) bad("Invalid answer length.");
			if (!(AI_INTERVIEW_DEADLINE_DAYS as readonly number[]).includes(input.deadlineDays)) bad("Invalid deadline.");

			// One per application. A cancelled, expired or failed one is replaced;
			// anything still open or finished is not.
			const existing = await getInterviewRowByApplication(db, found.application.id);
			if (existing) {
				if (
					existing.status === AI_INTERVIEW_STATUS.CANCELLED ||
					existing.status === AI_INTERVIEW_STATUS.EXPIRED ||
					existing.status === AI_INTERVIEW_STATUS.FAILED
				) {
					await deleteInterviewMedia(db, context.storage, existing.id);
					await db.delete(aiInterviews).where(eq(aiInterviews.id, existing.id));
				} else {
					conflict("This applicant already has an AI interview.");
				}
			}

			const interviewId = crypto.randomUUID();
			const now = new Date();
			try {
				await db.batch([
					db.insert(aiInterviews).values({
						id: interviewId,
						applicationId: found.application.id,
						createdByUserId: context.session.user.id,
						answerSeconds: input.answerSeconds,
						deadlineAt: sqliteTime(new Date(now.getTime() + input.deadlineDays * DAY_MS)),
						inviteSentAt: sqliteTime(now),
					}),
					...questions.map((q, i) =>
						db.insert(aiInterviewQuestions).values({
							id: crypto.randomUUID(),
							aiInterviewId: interviewId,
							position: i + 1,
							question: q.question,
							keyPoints: q.keyPoints,
						}),
					),
				]);
			} catch {
				// The unique(application) constraint: two clicks, or two teammates, at once.
				conflict("This applicant already has an AI interview.");
			}
			// The redesign tells the applicant here, in the app and by email —
			// v3 sends the in-app notification only (no emails yet).
			await notifyApplicant(db, found.application.id, {
				type: "ai_interview_invite",
				deadlineDay: new Date(now.getTime() + input.deadlineDays * DAY_MS).toISOString(),
				link: `/jobseeker/ai-interview/${interviewId}`,
			});
			return { interview: await getEmployerAiInterview(db, context.origin, context.storage, found.application.id) };
		}),

	// PATCH …/[id]: cancel an open one, give an open or expired one a new
	// deadline, or run the analysis again after it failed.
	update: protectedProcedure
		.input(z.object({ id: z.string(), action: z.enum(["cancel", "extend", "retry"]), deadlineDays: z.number().optional() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const ctx = await getAiInterviewContext(db, input.id);
			if (!ctx) notFound();
			const found = await requireEmployerApplication(context, ctx.applicationId);
			if (found.application.organizationId !== ctx.organizationId) notFound();
			if (!found.canManage) throw new ORPCError("FORBIDDEN", { message: "You can't change this AI interview." });
			const { interview } = ctx;
			const id = interview.id;

			if (input.action === "cancel") {
				if (interview.status !== AI_INTERVIEW_STATUS.INVITED && interview.status !== AI_INTERVIEW_STATUS.IN_PROGRESS) {
					conflict("Only an open AI interview can be cancelled.");
				}
				const cancelled = (await db
					.update(aiInterviews)
					.set({ status: AI_INTERVIEW_STATUS.CANCELLED, updatedAt: sqliteNow() })
					.where(and(eq(aiInterviews.id, id), eq(aiInterviews.status, interview.status)))
					.returning({ id: aiInterviews.id })) as { id: string }[];
				// The applicant finished (or it changed some other way) in the
				// meantime — leave their recordings alone.
				if (cancelled.length === 0) conflict("This AI interview just changed — refresh to see where it stands.");
				// Whatever they had recorded is no longer needed.
				await deleteInterviewMedia(db, context.storage, id);
				await db.update(aiInterviewQuestions).set({ mediaKey: null, speechKey: null }).where(eq(aiInterviewQuestions.aiInterviewId, id));
				await notifyApplicant(db, ctx.applicationId, { type: "ai_interview_cancelled", link: "/jobseeker/applications" });
			} else if (input.action === "extend") {
				if (
					interview.status !== AI_INTERVIEW_STATUS.INVITED &&
					interview.status !== AI_INTERVIEW_STATUS.IN_PROGRESS &&
					interview.status !== AI_INTERVIEW_STATUS.EXPIRED
				) {
					conflict("This AI interview can't be extended.");
				}
				if (!(AI_INTERVIEW_DEADLINE_DAYS as readonly unknown[]).includes(input.deadlineDays)) bad("Invalid deadline.");
				const deadline = new Date(Date.now() + (input.deadlineDays as number) * DAY_MS);
				await db
					.update(aiInterviews)
					.set({
						deadlineAt: sqliteTime(deadline),
						// An expired one picks up where it stopped.
						status: interview.consentAt ? AI_INTERVIEW_STATUS.IN_PROGRESS : AI_INTERVIEW_STATUS.INVITED,
						updatedAt: sqliteNow(),
					})
					.where(eq(aiInterviews.id, id));
				await notifyApplicant(db, ctx.applicationId, {
					type: "ai_interview_extended",
					deadlineDay: deadline.toISOString(),
					link: `/jobseeker/ai-interview/${id}`,
				});
			} else {
				if (interview.status !== AI_INTERVIEW_STATUS.FAILED) conflict("Only a failed analysis can be run again.");
				await db
					.update(aiInterviews)
					.set({ status: AI_INTERVIEW_STATUS.PROCESSING, failureReason: null, updatedAt: sqliteNow() })
					.where(and(eq(aiInterviews.id, id), eq(aiInterviews.status, AI_INTERVIEW_STATUS.FAILED)));
				context.waitUntil(processInterview(db, context.ai, context.storage, id));
			}
			return { interview: await getEmployerAiInterview(db, context.origin, context.storage, ctx.applicationId) };
		}),

	// ── Jobseeker ─────────────────────────────────────────────────────────

	// The room page (src/app/jobseeker/ai-interview/[id]/page.tsx): only the person it was sent to.
	get: protectedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
		const interview = await getJobseekerAiInterview(context.db as AnyDb, input.id, context.session.user.id);
		if (!interview) notFound();
		return interview;
	}),

	// My Applications' AI interview card: one short line per application.
	mySummaries: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const rows = (await db
			.select({ id: application.id })
			.from(application)
			.where(eq(application.userId, context.session.user.id))) as { id: string }[];
		return getJobseekerAiInterviewSummaries(
			db,
			rows.map((r) => r.id),
		);
	}),

	// …/start: the applicant ticks the consent box (recording + AI processing) and begins.
	start: protectedProcedure.input(z.object({ id: z.string(), consent: z.boolean() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const ctx = await requireJobseekerInterview(db, userId, input.id);
		if (input.consent !== true) bad("Please tick the box to agree before you start.");
		const { interview } = ctx;
		if (interview.status === AI_INTERVIEW_STATUS.EXPIRED) conflict(EXPIRED_MESSAGE);
		if (interview.status !== AI_INTERVIEW_STATUS.INVITED && interview.status !== AI_INTERVIEW_STATUS.IN_PROGRESS) {
			conflict("This AI interview isn't open.");
		}
		const now = sqliteNow();
		await db
			.update(aiInterviews)
			.set({
				status: AI_INTERVIEW_STATUS.IN_PROGRESS,
				// Keep the first consent time if they come back later.
				consentAt: interview.consentAt ?? now,
				startedAt: interview.startedAt ?? now,
				updatedAt: now,
			})
			.where(
				and(eq(aiInterviews.id, interview.id), inArray(aiInterviews.status, [AI_INTERVIEW_STATUS.INVITED, AI_INTERVIEW_STATUS.IN_PROGRESS])),
			);
		return getJobseekerAiInterview(db, interview.id, userId);
	}),

	// …/answers/[questionId]: saves one recorded answer. Recording again
	// replaces the previous take, up to the limit.
	saveAnswer: protectedProcedure
		.input(
			z.object({
				id: z.string(),
				questionId: z.string(),
				media: z.instanceof(File),
				video: z.boolean(),
				// The answer as a 16 kHz mono WAV, made in the browser (no ffmpeg in the API).
				speech: z.instanceof(File),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const ctx = await requireJobseekerInterview(db, userId, input.id);
			const { interview } = ctx;
			if (interview.status === AI_INTERVIEW_STATUS.EXPIRED) conflict(EXPIRED_MESSAGE);
			if (interview.status !== AI_INTERVIEW_STATUS.IN_PROGRESS || !interview.consentAt) conflict("Start the interview first.");

			const [question] = (await db
				.select({ id: aiInterviewQuestions.id, attempts: aiInterviewQuestions.attempts })
				.from(aiInterviewQuestions)
				.where(and(eq(aiInterviewQuestions.id, input.questionId), eq(aiInterviewQuestions.aiInterviewId, interview.id)))
				.limit(1)) as { id: string; attempts: number }[];
			if (!question) notFound();
			if (question.attempts >= AI_INTERVIEW_MAX_ATTEMPTS) conflict("You've used all your takes for this question.");

			const file = input.media;
			if (!file || file.size === 0) bad("No recording received.");
			if (file.size > AI_INTERVIEW_MAX_UPLOAD_BYTES || input.speech.size > AI_INTERVIEW_MAX_SPEECH_BYTES) {
				throw new ORPCError("PAYLOAD_TOO_LARGE", { message: "That recording is too large. Try again." });
			}
			// Bun's multipart parser types a file by its name's extension, so the
			// type the browser sent may arrive as e.g. video/webm for an audio-only take.
			let type = (file.type || typeFromName(file.name)).split(";")[0]!.trim().toLowerCase();
			if (!input.video) type = type.replace(/^video\//, "audio/");
			if (!ANSWER_TYPES.includes(type)) bad("We couldn't process that recording. Try again.");
			const speech = new Uint8Array(await input.speech.arrayBuffer());
			const seconds = wavSeconds(speech);
			// What the redesign's ffmpeg probe checked: there is sound, and it fits the time limit.
			if (seconds === null || seconds < 0.3) bad("We couldn't hear any sound in that recording. Try again.");
			// A little slack for recorder/encoder rounding.
			if (seconds > interview.answerSeconds + 5) {
				bad(`That answer is longer than ${interview.answerSeconds} seconds. Record a shorter one.`);
			}
			const kind: "video" | "audio" = input.video && type.startsWith("video/") ? "video" : "audio";
			const durationSeconds = Math.max(1, Math.round(Math.min(seconds, interview.answerSeconds)));
			if (!context.storage) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "File storage isn't set up." });

			const folder = `ai-interviews/${interview.id}`;
			const mediaKey = `${folder}/${crypto.randomUUID()}.${extensionForMime(type)}`;
			const speechKey = `${folder}/${crypto.randomUUID()}.wav`;
			await context.storage.save(mediaKey, new Uint8Array(await file.arrayBuffer()), type);
			await context.storage.save(speechKey, speech, "audio/wav");

			const [previous] = (await db
				.select({ mediaKey: aiInterviewQuestions.mediaKey, speechKey: aiInterviewQuestions.speechKey })
				.from(aiInterviewQuestions)
				.where(eq(aiInterviewQuestions.id, question.id))
				.limit(1)) as { mediaKey: string | null; speechKey: string | null }[];
			// Re-checked in the same statement (D1 has no locks): the interview
			// must still be open, and the take count only goes up while below
			// the limit — so a submit or cancel in the meantime, or two quick
			// uploads, can't slip past.
			const saved = (await db
				.update(aiInterviewQuestions)
				.set({
					mediaKey,
					mediaKind: kind,
					durationSeconds,
					speechKey,
					attempts: sql`${aiInterviewQuestions.attempts} + 1`,
					answeredAt: sqliteNow(),
					transcript: null,
					score: null,
					evaluation: null,
				})
				.where(
					and(
						eq(aiInterviewQuestions.id, question.id),
						lt(aiInterviewQuestions.attempts, AI_INTERVIEW_MAX_ATTEMPTS),
						sql`exists (select 1 from ${aiInterviews} where ${aiInterviews.id} = ${interview.id} and ${aiInterviews.status} = ${AI_INTERVIEW_STATUS.IN_PROGRESS})`,
					),
				)
				.returning({ id: aiInterviewQuestions.id })) as { id: string }[];
			if (saved.length === 0) {
				await deleteStoredMedia(context.storage, mediaKey);
				await deleteStoredMedia(context.storage, speechKey);
				const [live] = (await db.select({ status: aiInterviews.status }).from(aiInterviews).where(eq(aiInterviews.id, interview.id)).limit(1)) as {
					status: string;
				}[];
				conflict(
					live?.status !== AI_INTERVIEW_STATUS.IN_PROGRESS
						? "This interview has already been submitted or closed."
						: "You've used all your takes for this question.",
				);
			}
			// The earlier take is replaced.
			await deleteStoredMedia(context.storage, previous?.mediaKey);
			await deleteStoredMedia(context.storage, previous?.speechKey);
			return getJobseekerAiInterview(db, interview.id, userId);
		}),

	// …/submit: every question must be answered. The answers are then
	// transcribed and scored after the response.
	submit: protectedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const ctx = await requireJobseekerInterview(db, userId, input.id);
		const { interview } = ctx;
		if (interview.status === AI_INTERVIEW_STATUS.EXPIRED) conflict(EXPIRED_MESSAGE);
		if (interview.status !== AI_INTERVIEW_STATUS.IN_PROGRESS) conflict("This AI interview isn't open.");
		const questions = (await db
			.select({ answeredAt: aiInterviewQuestions.answeredAt })
			.from(aiInterviewQuestions)
			.where(eq(aiInterviewQuestions.aiInterviewId, interview.id))) as { answeredAt: string | null }[];
		if (questions.some((q) => q.answeredAt === null)) bad("Answer every question before you finish.");

		const now = sqliteNow();
		const moved = (await db
			.update(aiInterviews)
			.set({ status: AI_INTERVIEW_STATUS.PROCESSING, submittedAt: now, updatedAt: now })
			.where(and(eq(aiInterviews.id, interview.id), eq(aiInterviews.status, AI_INTERVIEW_STATUS.IN_PROGRESS)))
			.returning({ id: aiInterviews.id })) as { id: string }[];
		if (moved.length > 0) context.waitUntil(processInterview(db, context.ai, context.storage, interview.id));
		return getJobseekerAiInterview(db, interview.id, userId);
	}),
};
