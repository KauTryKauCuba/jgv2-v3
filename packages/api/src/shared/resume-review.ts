// The redesign's src/lib/resume-review-shared.ts — the shape of one Resume
// Review, shared by the API (which builds and stores it, see
// lib/resume-review/review.ts) and the page that shows it.
//
// Changed for v3: the checks worked out without the AI (page count, contact
// details, privacy) and the "profile vs resume" notes are stored as keys and
// values instead of English sentences, so the web shows them in the page's
// language (resumeReview.checks.*, resumeReview.profileNotes.*). The AI's own
// text (summary, notes, suggestions) is in the resume's language, as in the
// redesign.

/** Reviews a jobseeker can run per rolling 24 hours. */
export const RESUME_REVIEW_DAILY_LIMIT = 3;

export const REVIEW_SCORE_KEYS = ["clarity", "impact", "skills", "ats", "completeness"] as const;
export type ReviewScoreKey = (typeof REVIEW_SCORE_KEYS)[number];

export type ReviewImprovement = {
	priority: "high" | "medium" | "low";
	/** Which part of the resume, e.g. "Work experience". */
	section: string;
	/** The exact line it's about — checked against the resume, or null for something missing. */
	quote: string | null;
	issue: string;
	suggestion: string;
};

/**
 * A quick yes/no check worked out without the AI. `key` is length | email |
 * phone | privacy; `pages` / `words` carry the numbers the length check
 * quotes (pages when it's a PDF, words otherwise).
 */
export type ReviewCheck = { key: "length" | "email" | "phone" | "privacy"; ok: boolean; pages?: number; words?: number };

/** Where their JobGiga profile and their resume disagree. */
export type ReviewProfileNote =
	| { kind: "years"; profileYears: number; resumeYears: number }
	| { kind: "skills"; skills: string[] };

export type ResumeReviewResult = {
	version: 1;
	/** 0–100, the average of `scores`. */
	overall: number;
	summary: string;
	scores: { key: ReviewScoreKey; score: number; note: string }[];
	strengths: { title: string; detail: string }[];
	improvements: ReviewImprovement[];
	checks: ReviewCheck[];
	/** Skills live JobGiga jobs that suit them ask for, which the resume doesn't mention. */
	skillGaps: { jobsLookedAt: number; skills: { skill: string; jobs: number }[] };
	profileNotes: ReviewProfileNote[];
};

/**
 * One colour per suggestion, matching its highlight on the resume — soft
 * fills that keep the text readable, with a stronger edge/number colour.
 */
export const HIGHLIGHT_COLORS = [
	{ fill: "rgba(245, 180, 0, 0.30)", edge: "#C99A1E" },
	{ fill: "rgba(47, 128, 237, 0.22)", edge: "#2F80ED" },
	{ fill: "rgba(124, 92, 209, 0.22)", edge: "#7C5CD1" },
	{ fill: "rgba(47, 158, 86, 0.22)", edge: "#2F9E56" },
	{ fill: "rgba(229, 72, 77, 0.20)", edge: "#E5484D" },
	{ fill: "rgba(0, 137, 144, 0.22)", edge: "#008990" },
] as const;

export const highlightColor = (index: number) => HIGHLIGHT_COLORS[index % HIGHLIGHT_COLORS.length]!;

/** A friendly word for the overall score — the web shows resumeReview.band.<tone>. */
export function scoreBand(score: number): "great" | "good" | "work" {
	if (score >= 80) return "great";
	if (score >= 60) return "good";
	return "work";
}
