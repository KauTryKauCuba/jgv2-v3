import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { jobseekerProfile, organization, user } from "./auth";
import { application } from "./jobs";

// The redesign's video pitch and AI interview tables
// (jobgigaredesign-main/src/lib/db/schema.ts: video_pitches,
// video_pitch_views, ai_interviews, ai_interview_questions), in v1's style
// (the user's choice): text ids, snake_case, text timestamps with
// datetime('now'), JSON lists in text columns, and foreign keys to v1's
// tables. Same columns and meanings as the redesign, except:
// - `file_name` / `media_file_name` → `media_key`: v3 keeps the file's
//   storage key (lib/uploads.ts), not a file on disk. Files are stored as
//   uploaded — no ffmpeg in the API — so a pitch is the browser's MP4/WebM.
// - `employer_profile_id` → `organization_id` (v1's company).
// - `job_application_id` → `application_id` (v1's application).
// - Postgres enums / arrays / jsonb → text (JSON where it was a list or an object).
// - Added: ai_interview_questions.speech_key — a 16 kHz mono WAV of the
//   answer that the browser makes, for MiMo's speech-to-text (the redesign
//   made it with ffmpeg on the server).

// ============================================
// Video pitch: a jobseeker's optional 60-second introduction video
// ============================================

// One per profile; recording a new one replaces it. Visible to the
// jobseeker and to employers they've applied to (lib/video-pitch.ts).
// `intro` and `strengths` are the jobseeker's own skimmable summary
// (strengths picked from their profile skills) — no AI involved.
export const videoPitches = sqliteTable(
	"video_pitches",
	{
		id: text("id").primaryKey(),
		jobseekerProfileId: text("jobseeker_profile_id")
			.notNull()
			.unique()
			.references(() => jobseekerProfile.id, { onDelete: "cascade" }),
		// The redesign's file_name: here the storage key ("video-pitches/<uuid>.mp4").
		mediaKey: text("media_key").notNull(),
		durationSeconds: integer("duration_seconds").notNull(),
		sizeBytes: integer("size_bytes").notNull(),
		intro: text("intro"),
		strengths: text("strengths", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
		// Off = hidden from employers (the intro/strengths too) without deleting it.
		visible: integer("visible", { mode: "boolean" }).notNull().default(true),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
	},
	(table) => [index("videoPitches_jobseekerProfileId_idx").on(table.jobseekerProfileId)],
);

// Which companies have watched a pitch — one row per company (the first
// watch): the jobseeker's "Watched by N employers" and the employer's
// "Watched" mark. Cleared when the jobseeker replaces their video.
export const videoPitchViews = sqliteTable(
	"video_pitch_views",
	{
		id: text("id").primaryKey(),
		videoPitchId: text("video_pitch_id")
			.notNull()
			.references(() => videoPitches.id, { onDelete: "cascade" }),
		// The redesign's employer_profile_id.
		organizationId: text("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		viewerUserId: text("viewer_user_id").references(() => user.id, { onDelete: "set null" }),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
	},
	(table) => [unique("video_pitch_views_pitch_organization_unique").on(table.videoPitchId, table.organizationId)],
);

// ============================================
// AI interview: a pre-interview screen sent to a shortlisted applicant
// ============================================

// 5 job-knowledge questions answered by short recordings, then transcribed
// and scored by AI against the key points the employer approved. One per
// application; an extension reuses the same row.
export const AI_INTERVIEW_STATUS = {
	INVITED: "invited",
	IN_PROGRESS: "in_progress",
	PROCESSING: "processing",
	COMPLETED: "completed",
	FAILED: "failed",
	EXPIRED: "expired",
	CANCELLED: "cancelled",
} as const;

export const aiInterviews = sqliteTable(
	"ai_interviews",
	{
		id: text("id").primaryKey(),
		// The redesign's job_application_id.
		applicationId: text("application_id")
			.notNull()
			.unique()
			.references(() => application.id, { onDelete: "cascade" }),
		createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
		// invited | in_progress | processing | completed | failed | expired | cancelled
		status: text("status").notNull().default(AI_INTERVIEW_STATUS.INVITED),
		// Per-answer time limit, chosen by the employer when sending.
		answerSeconds: integer("answer_seconds").notNull().default(30),
		deadlineAt: text("deadline_at").notNull(),
		inviteSentAt: text("invite_sent_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		// When the applicant ticked the consent box (recording + AI processing).
		consentAt: text("consent_at"),
		startedAt: text("started_at"),
		submittedAt: text("submitted_at"),
		completedAt: text("completed_at"),
		// The overall report (shared/ai-interview.ts AiInterviewReport) — advice for the employer, never a decision.
		report: text("report", { mode: "json" }).$type<Record<string, unknown> | null>(),
		failureReason: text("failure_reason"),
		// Recordings are deleted after this; transcripts, scores and the report stay.
		recordingsExpireAt: text("recordings_expire_at"),
		recordingsDeletedAt: text("recordings_deleted_at"),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
	},
	(table) => [index("aiInterviews_status_idx").on(table.status)],
);

// One row per question, carrying its answer too (an answer never exists
// without its question).
export const aiInterviewQuestions = sqliteTable(
	"ai_interview_questions",
	{
		id: text("id").primaryKey(),
		aiInterviewId: text("ai_interview_id")
			.notNull()
			.references(() => aiInterviews.id, { onDelete: "cascade" }),
		position: integer("position").notNull(),
		question: text("question").notNull(),
		// What a good answer covers — approved by the employer, used to score.
		keyPoints: text("key_points", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
		// The redesign's media_file_name: the answer's storage key
		// ("ai-interviews/<interview id>/<uuid>.webm"), as recorded.
		mediaKey: text("media_key"),
		// video | audio
		mediaKind: text("media_kind"),
		durationSeconds: integer("duration_seconds"),
		// v3: the answer as a 16 kHz mono WAV for speech-to-text (made in the browser).
		speechKey: text("speech_key"),
		// Takes used so far (a first take plus re-records).
		attempts: integer("attempts").notNull().default(0),
		answeredAt: text("answered_at"),
		transcript: text("transcript"),
		score: integer("score"),
		// shared/ai-interview.ts AiInterviewAnswerEvaluation.
		evaluation: text("evaluation", { mode: "json" }).$type<Record<string, unknown> | null>(),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
	},
	(table) => [
		unique("ai_interview_questions_position_unique").on(table.aiInterviewId, table.position),
		index("aiInterviewQuestions_aiInterviewId_idx").on(table.aiInterviewId),
	],
);
