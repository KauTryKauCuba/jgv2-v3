import { relations, sql } from "drizzle-orm";
import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { jobseekerProfile } from "./auth";
import { job } from "./jobs";

// The jobseeker's own tools from the redesign (the user's choice: the
// redesign's tables, in v1's style) — Cover Letters and Resume Review.
// v1 has neither. Mapping from the redesign's src/lib/db/schema.ts:
// - uuid ids → text ids (crypto.randomUUID()), as every v3 table.
// - timestamptz → SQLite text "YYYY-MM-DD HH:MM:SS" (datetime('now')); the
//   API sends them through toIso() before they reach the browser.
// - jsonb → text in JSON mode.
// - jobseeker_profile_id points at v1's jobseeker_profile (cascade on
//   delete, as in the redesign).
// Resume Designer saves nothing of its own: it edits the profile and builds
// the resume in the browser.

// The redesign's cover_letters: many per jobseeker, one per letter they've
// generated, editable afterwards. In the redesign a letter isn't tied to a
// posting (they paste in any job); v3 adds `job_id` for when they pick one of
// JobGiga's live postings to write for — null when pasted, and set to null if
// that posting is deleted (the letter keeps its own copy of the text).
export const coverLetters = sqliteTable(
	"cover_letters",
	{
		id: text("id").primaryKey(),
		jobseekerProfileId: text("jobseeker_profile_id")
			.notNull()
			.references(() => jobseekerProfile.id, { onDelete: "cascade" }),
		// v3 addition (see above).
		jobId: text("job_id").references(() => job.id, { onDelete: "set null" }),
		companyName: text("company_name").notNull(),
		jobTitle: text("job_title").notNull(),
		// What the letter was written from (pasted, or the picked posting's
		// description as plain text) — Regenerate rewrites from it.
		jobPostingText: text("job_posting_text").notNull(),
		// The letter itself, as sanitized rich-text HTML.
		content: text("content").notNull(),
		createdAt: text("created_at")
			.notNull()
			.default(sql`(datetime('now'))`),
		updatedAt: text("updated_at")
			.notNull()
			.default(sql`(datetime('now'))`),
	},
	(table) => [index("cover_letters_profile_created_idx").on(table.jobseekerProfileId, table.createdAt)],
);

// The redesign's resume_reviews: the AI's feedback on the jobseeker's
// uploaded resume, one row per review run. The page shows the newest, and
// `resume_url` (the storage key of the resume reviewed — the same value as
// jobseeker_profile.resume_url at the time) says which upload it was for, so
// a newer upload shows as "not reviewed yet" instead of reusing stale
// feedback. `result` is the review as JSON (ResumeReviewResult in
// packages/api/src/shared/resume-review.ts).
export const resumeReviews = sqliteTable(
	"resume_reviews",
	{
		id: text("id").primaryKey(),
		jobseekerProfileId: text("jobseeker_profile_id")
			.notNull()
			.references(() => jobseekerProfile.id, { onDelete: "cascade" }),
		resumeUrl: text("resume_url").notNull(),
		result: text("result", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
		createdAt: text("created_at")
			.notNull()
			.default(sql`(datetime('now'))`),
	},
	(table) => [index("resume_reviews_profile_created_idx").on(table.jobseekerProfileId, table.createdAt)],
);

export const coverLettersRelations = relations(coverLetters, ({ one }) => ({
	jobseekerProfile: one(jobseekerProfile, {
		fields: [coverLetters.jobseekerProfileId],
		references: [jobseekerProfile.id],
	}),
	job: one(job, { fields: [coverLetters.jobId], references: [job.id] }),
}));

export const resumeReviewsRelations = relations(resumeReviews, ({ one }) => ({
	jobseekerProfile: one(jobseekerProfile, {
		fields: [resumeReviews.jobseekerProfileId],
		references: [jobseekerProfile.id],
	}),
}));
