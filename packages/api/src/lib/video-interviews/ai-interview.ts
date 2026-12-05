import { organization } from "@jobgiga-app/db/schema/auth";
import { application, job } from "@jobgiga-app/db/schema/jobs";
import { AI_INTERVIEW_STATUS, aiInterviewQuestions, aiInterviews } from "@jobgiga-app/db/schema/video-interviews";
import { and, asc, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import type { AiKeys } from "../../context";
import {
	AI_INTERVIEW_MAX_ATTEMPTS,
	AI_INTERVIEW_RETENTION_DAYS,
	type AiInterviewAnswerEvaluation,
	type AiInterviewReport,
	type AiInterviewStatus,
	type EmployerAiInterview,
	type JobseekerAiInterview,
	type JobseekerAiInterviewSummary,
} from "../../shared/ai-interview";
import { toIso } from "../../shared/application-status";
import { inChunks } from "../jobs/queries";
import { namesByJob } from "../jobs/posting";
import type { Storage } from "../storage/types";
import { hasSpeech, scoreInterview, transcribeAnswer } from "./ai-interview-ai";
import { deleteStoredMedia, mediaUrl } from "./video-pitch";
import { applicationNotificationContext, jobNotificationRecipients, notify } from "../notifications/notify";

// The redesign's src/lib/ai-interview.ts on v3's tables and storage:
// - Expiry is applied whenever an interview is read (no background job).
// - Recordings past their retention are purged opportunistically on reads.
// - Processing (transcribe every answer, score all five in one call) runs
//   after the response — `waitUntil` on Cloudflare, a plain promise on Bun —
//   and a run the server lost is picked up again when the employer looks.
// Not ported: the orphaned-folder sweep (the storage module can't list files).

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export type InterviewRow = typeof aiInterviews.$inferSelect;
type QuestionRow = typeof aiInterviewQuestions.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;
const TRANSCRIPTION_ROUNDS = 3;
const TRANSCRIPTION_ROUND_PAUSE_MS = 8000;

/** SQLite's datetime('now') format, matching v1's text timestamps. */
export const sqliteTime = (date: Date) => date.toISOString().replace("T", " ").slice(0, 19);
export const sqliteNow = () => sqliteTime(new Date());
const ms = (value: string | null | undefined) => new Date(toIso(value)).getTime();
const isoOrNull = (value: string | null | undefined) => (value ? toIso(value) : null);

/** Turns an overdue invite into "expired" (checked whenever it is read — no background job). */
export async function applyExpiry(db: AnyDb, interview: InterviewRow): Promise<InterviewRow> {
	if (
		(interview.status === AI_INTERVIEW_STATUS.INVITED || interview.status === AI_INTERVIEW_STATUS.IN_PROGRESS) &&
		ms(interview.deadlineAt) < Date.now()
	) {
		const now = sqliteNow();
		const [updated] = (await db
			.update(aiInterviews)
			.set({ status: AI_INTERVIEW_STATUS.EXPIRED, updatedAt: now })
			.where(
				and(
					eq(aiInterviews.id, interview.id),
					inArray(aiInterviews.status, [AI_INTERVIEW_STATUS.INVITED, AI_INTERVIEW_STATUS.IN_PROGRESS]),
				),
			)
			.returning()) as InterviewRow[];
		return updated ?? { ...interview, status: AI_INTERVIEW_STATUS.EXPIRED };
	}
	return interview;
}

/** Every stored file of one interview's answers (recordings and speech-to-text WAVs). */
export async function deleteInterviewMedia(db: AnyDb, storage: Storage | undefined, interviewId: string) {
	const rows = (await db
		.select({ mediaKey: aiInterviewQuestions.mediaKey, speechKey: aiInterviewQuestions.speechKey })
		.from(aiInterviewQuestions)
		.where(eq(aiInterviewQuestions.aiInterviewId, interviewId))) as { mediaKey: string | null; speechKey: string | null }[];
	await Promise.all(rows.flatMap((r) => [deleteStoredMedia(storage, r.mediaKey), deleteStoredMedia(storage, r.speechKey)]));
}

let lastPurge = 0;
/**
 * Deletes recordings past their retention period (transcripts, scores and
 * the report stay). Runs opportunistically, at most every 10 minutes per
 * server process, whenever interviews are read.
 */
export async function purgeExpiredRecordings(db: AnyDb, storage: Storage | undefined) {
	if (Date.now() - lastPurge < 10 * 60 * 1000) return;
	lastPurge = Date.now();
	try {
		const due = (await db
			.select({ id: aiInterviews.id })
			.from(aiInterviews)
			.where(
				and(
					isNotNull(aiInterviews.recordingsExpireAt),
					lt(aiInterviews.recordingsExpireAt, sqliteNow()),
					isNull(aiInterviews.recordingsDeletedAt),
				),
			)) as { id: string }[];
		for (const { id } of due) {
			await deleteInterviewMedia(db, storage, id);
			await db.batch([
				db.update(aiInterviewQuestions).set({ mediaKey: null, speechKey: null }).where(eq(aiInterviewQuestions.aiInterviewId, id)),
				db.update(aiInterviews).set({ recordingsDeletedAt: sqliteNow() }).where(eq(aiInterviews.id, id)),
			]);
		}
	} catch (err) {
		console.error("Failed to purge AI interview recordings", err);
	}
}

function toEmployerShape(origin: string, interview: InterviewRow, questions: QuestionRow[]): EmployerAiInterview {
	const recordingsDeleted = interview.recordingsDeletedAt !== null;
	return {
		id: interview.id,
		applicationId: interview.applicationId,
		status: interview.status as AiInterviewStatus,
		answerSeconds: interview.answerSeconds,
		deadlineAt: toIso(interview.deadlineAt),
		inviteSentAt: toIso(interview.inviteSentAt),
		submittedAt: isoOrNull(interview.submittedAt),
		completedAt: isoOrNull(interview.completedAt),
		recordingsExpireAt: isoOrNull(interview.recordingsExpireAt),
		recordingsDeleted,
		failureReason: interview.failureReason ?? null,
		report: (interview.report as AiInterviewReport | null) ?? null,
		questions: questions.map((q) => {
			const hasRecording = !!q.mediaKey && !recordingsDeleted;
			return {
				id: q.id,
				position: q.position,
				question: q.question,
				keyPoints: q.keyPoints ?? [],
				answered: q.answeredAt !== null,
				mediaKind: q.mediaKind === "video" || q.mediaKind === "audio" ? q.mediaKind : null,
				durationSeconds: q.durationSeconds ?? null,
				hasRecording,
				mediaUrl: hasRecording && q.mediaKey ? mediaUrl(origin, q.mediaKey) : null,
				transcript: q.transcript ?? null,
				score: q.score ?? null,
				evaluation: (q.evaluation as AiInterviewAnswerEvaluation | null) ?? null,
			};
		}),
	};
}

export async function loadQuestions(db: AnyDb, interviewId: string): Promise<QuestionRow[]> {
	return (await db
		.select()
		.from(aiInterviewQuestions)
		.where(eq(aiInterviewQuestions.aiInterviewId, interviewId))
		.orderBy(asc(aiInterviewQuestions.position))) as QuestionRow[];
}

/** Used by procedures that need "is there already an open one for this application". */
export async function getInterviewRowByApplication(db: AnyDb, applicationId: string): Promise<InterviewRow | null> {
	const [row] = (await db.select().from(aiInterviews).where(eq(aiInterviews.applicationId, applicationId)).limit(1)) as InterviewRow[];
	return row ? applyExpiry(db, row) : null;
}

/** The AI interview for one application, as the employer sees it (or null). Access is checked by the caller. */
export async function getEmployerAiInterview(
	db: AnyDb,
	origin: string,
	storage: Storage | undefined,
	applicationId: string,
): Promise<EmployerAiInterview | null> {
	void purgeExpiredRecordings(db, storage);
	const interview = await getInterviewRowByApplication(db, applicationId);
	if (!interview) return null;
	return toEmployerShape(origin, interview, await loadQuestions(db, interview.id));
}

/** The raw row plus its application and job, for the owning-company and owner checks. */
export async function getAiInterviewContext(db: AnyDb, interviewId: string) {
	const [row] = (await db
		.select({
			interview: aiInterviews,
			applicationId: application.id,
			applicantUserId: application.userId,
			applicationStatus: application.status,
			jobId: job.id,
			organizationId: job.organizationId,
		})
		.from(aiInterviews)
		.innerJoin(application, eq(aiInterviews.applicationId, application.id))
		.innerJoin(job, eq(application.jobId, job.id))
		.where(eq(aiInterviews.id, interviewId))
		.limit(1)) as {
		interview: InterviewRow;
		applicationId: string;
		applicantUserId: string;
		applicationStatus: string;
		jobId: string;
		organizationId: string;
	}[];
	if (!row) return null;
	return { ...row, interview: await applyExpiry(db, row.interview) };
}

/** The AI interview as its applicant sees it. Null unless it belongs to this jobseeker. */
export async function getJobseekerAiInterview(db: AnyDb, interviewId: string, userId: string): Promise<JobseekerAiInterview | null> {
	const ctx = await getAiInterviewContext(db, interviewId);
	if (!ctx || ctx.applicantUserId !== userId) return null;
	const [posting] = (await db
		.select({ title: job.title, companyName: organization.displayName })
		.from(job)
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.where(eq(job.id, ctx.jobId))
		.limit(1)) as { title: string | null; companyName: string | null }[];
	const questions = await loadQuestions(db, ctx.interview.id);
	return {
		id: ctx.interview.id,
		status: ctx.interview.status as AiInterviewStatus,
		answerSeconds: ctx.interview.answerSeconds,
		deadlineAt: toIso(ctx.interview.deadlineAt),
		consented: ctx.interview.consentAt !== null,
		// The web shows "this role" / "the company" (translated) when these are empty.
		jobTitle: posting?.title ?? "",
		companyName: posting?.companyName ?? "",
		questions: questions.map((q) => ({
			id: q.id,
			position: q.position,
			question: q.question,
			answered: q.answeredAt !== null,
			attemptsLeft: Math.max(0, AI_INTERVIEW_MAX_ATTEMPTS - q.attempts),
		})),
	};
}

/** One short line per application, for the jobseeker's Applications page. */
export async function getJobseekerAiInterviewSummaries(db: AnyDb, applicationIds: string[]) {
	const out: Record<string, JobseekerAiInterviewSummary> = {};
	const rows = (await inChunks(applicationIds, (chunk) =>
		db.select().from(aiInterviews).where(inArray(aiInterviews.applicationId, chunk)),
	)) as InterviewRow[];
	for (const row of rows) {
		const interview = await applyExpiry(db, row);
		out[interview.applicationId] = {
			id: interview.id,
			status: interview.status as AiInterviewStatus,
			deadlineAt: toIso(interview.deadlineAt),
		};
	}
	return out;
}

// ───────────────────────── Processing ─────────────────────────

const running = new Set<string>();

async function failInterview(db: AnyDb, interviewId: string, reason: string) {
	await db
		.update(aiInterviews)
		.set({ status: AI_INTERVIEW_STATUS.FAILED, failureReason: reason, updatedAt: sqliteNow() })
		.where(and(eq(aiInterviews.id, interviewId), eq(aiInterviews.status, AI_INTERVIEW_STATUS.PROCESSING)));
}

/**
 * The redesign's processInterview: transcribes every answer that has no
 * transcript yet, scores all five in one call and saves the report. Safe to
 * run again (a retry, or a stuck run): finished transcripts are kept, and
 * only one run per interview happens at a time in this process.
 */
export async function processInterview(db: AnyDb, ai: AiKeys, storage: Storage | undefined, interviewId: string) {
	if (running.has(interviewId)) return;
	running.add(interviewId);
	try {
		const [row] = (await db
			.select({
				interview: aiInterviews,
				jobId: job.id,
				title: job.title,
				description: job.description,
			})
			.from(aiInterviews)
			.innerJoin(application, eq(aiInterviews.applicationId, application.id))
			.innerJoin(job, eq(application.jobId, job.id))
			.where(eq(aiInterviews.id, interviewId))
			.limit(1)) as { interview: InterviewRow; jobId: string; title: string; description: string }[];
		if (!row || row.interview.status !== AI_INTERVIEW_STATUS.PROCESSING) return;
		const userId = row.interview.createdByUserId;

		// Answers missing a transcript are transcribed together. The connection
		// to the speech service drops now and then, so a few rounds are tried
		// (only the answers still missing) before the employer is shown a failure.
		let failed: { position: number; error: string } | null = null;
		for (let round = 0; round < TRANSCRIPTION_ROUNDS; round++) {
			if (round > 0) await new Promise((resolve) => setTimeout(resolve, TRANSCRIPTION_ROUND_PAUSE_MS));
			const pending = (await loadQuestions(db, interviewId)).filter((q) => q.mediaKey && q.transcript === null);
			if (pending.length === 0) {
				failed = null;
				break;
			}
			const results = await Promise.all(
				pending.map(async (q) => {
					const wav = q.speechKey && storage ? await storage.read(q.speechKey) : null;
					if (!wav) return { q, error: "Couldn't read the recording." };
					const result = await transcribeAnswer(db, ai, wav, { userId });
					if (!result.ok) return { q, error: result.error };
					// Silence or noise comes back as a stray syllable — stored as no speech.
					await db
						.update(aiInterviewQuestions)
						.set({ transcript: hasSpeech(result.transcript) ? result.transcript : "", speechKey: null })
						.where(eq(aiInterviewQuestions.id, q.id));
					// The WAV was only for speech-to-text; the recording itself stays.
					await deleteStoredMedia(storage, q.speechKey);
					return { q, error: null };
				}),
			);
			const firstFailure = results.find((r) => r.error);
			failed = firstFailure ? { position: firstFailure.q.position, error: firstFailure.error as string } : null;
			if (!failed) break;
		}
		if (failed) {
			await failInterview(db, interviewId, `Couldn't transcribe the answer to question ${failed.position}: ${failed.error}`);
			return;
		}

		const ready = await loadQuestions(db, interviewId);
		const skills = (await namesByJob(db, [row.jobId], "skills")).get(row.jobId) ?? [];
		const scored = await scoreInterview(
			db,
			ai,
			{
				job: { title: row.title, description: row.description, skills },
				answers: ready.map((q) => ({
					position: q.position,
					question: q.question,
					keyPoints: q.keyPoints ?? [],
					transcript: q.transcript ?? "",
				})),
			},
			userId,
		);
		if (!scored.ok) {
			await failInterview(db, interviewId, scored.error);
			return;
		}

		const now = new Date();
		const updates = ready
			.map((q) => {
				const evaluation = scored.evaluations.get(q.position);
				return evaluation
					? db.update(aiInterviewQuestions).set({ score: evaluation.score, evaluation }).where(eq(aiInterviewQuestions.id, q.id))
					: null;
			})
			.filter(Boolean);
		await db.batch([
			...updates,
			db
				.update(aiInterviews)
				.set({
					status: AI_INTERVIEW_STATUS.COMPLETED,
					report: scored.report,
					failureReason: null,
					completedAt: sqliteTime(now),
					recordingsExpireAt: sqliteTime(new Date(now.getTime() + AI_INTERVIEW_RETENTION_DAYS * DAY_MS)),
					updatedAt: sqliteTime(now),
				})
				.where(and(eq(aiInterviews.id, interviewId), eq(aiInterviews.status, AI_INTERVIEW_STATUS.PROCESSING))),
		]);
		// The redesign tells the hiring team "AI interview report ready" — only
		// when this run is the one that finished it.
		const [done] = (await db
			.select({ applicationId: aiInterviews.applicationId, completedAt: aiInterviews.completedAt })
			.from(aiInterviews)
			.where(and(eq(aiInterviews.id, interviewId), eq(aiInterviews.status, AI_INTERVIEW_STATUS.COMPLETED)))
			.limit(1)) as { applicationId: string; completedAt: string | null }[];
		if (done && done.completedAt === sqliteTime(now)) {
			const ctx = await applicationNotificationContext(db, done.applicationId);
			if (ctx) {
				await notify(db, await jobNotificationRecipients(db, ctx.organizationId, ctx.jobId), "employer", {
					type: "ai_interview_ready",
					params: { applicant: ctx.applicantName, job: ctx.jobTitle },
					link: `/employer/applicants?applicantId=${done.applicationId}`,
					jobId: ctx.jobId,
					applicationId: done.applicationId,
				});
			}
		}
	} catch (err) {
		console.error("AI interview processing failed", err);
		await failInterview(db, interviewId, "Something went wrong while analysing the answers.").catch(() => {});
	} finally {
		running.delete(interviewId);
	}
}

/**
 * An interview stuck in "processing" with nothing running (the server was
 * restarted mid-run) is picked up again whenever the employer looks at it.
 */
export function isStuckProcessing(interview: InterviewRow) {
	return (
		interview.status === AI_INTERVIEW_STATUS.PROCESSING &&
		!running.has(interview.id) &&
		Date.now() - ms(interview.updatedAt) > 3 * 60 * 1000
	);
}
