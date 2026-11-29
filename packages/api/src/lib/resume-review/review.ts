import { jobseekerProfile } from "@jobgiga-app/db/schema/auth";
import { resumeReviews } from "@jobgiga-app/db/schema/jobseeker-tools";
import { job } from "@jobgiga-app/db/schema/jobs";
import { and, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { toWorkArrangement } from "../../shared/application-status";
import {
	employmentTypeMatchScore,
	experienceFitScore,
	hardFilterCheck,
	industryMatchScore,
	type MatchBreakdown,
	skillsOverlapScore,
	weightedScore,
	workArrangementMatchScore,
} from "../../shared/matching";
import {
	REVIEW_SCORE_KEYS,
	RESUME_REVIEW_DAILY_LIMIT,
	type ResumeReviewResult,
	type ReviewCheck,
	type ReviewImprovement,
	type ReviewProfileNote,
} from "../../shared/resume-review";
import { type ProviderRaceAttempt, raceChatProviders } from "../ai/provider-race";
import { logAiUsage } from "../ai/usage";
import { acceptedWorkAuthorizations, MIN_YEARS_BY_EXPERIENCE_TYPE } from "../employer/dashboard";
import { liveJobWhere, loadPostingRows } from "../jobs/public-postings";
import { inChunks } from "../jobs/queries";
import { canonicalizeSkill } from "../matching/skills-taxonomy";
import { extractPdfTextAndPages, extractResumeText } from "../resume/extract-text";
import type { Storage } from "../storage/types";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// The redesign's src/lib/resume-review.ts: friendly AI feedback on a
// jobseeker's uploaded resume, plus checks the AI isn't needed for (page
// count, contact details, privacy) and JobGiga-specific ones (skills suitable
// live jobs ask for, profile vs resume). The prompt, limits and error
// messages are the redesign's. Changed for v3:
// - MiMo only (provider-race.ts), with a clearly labelled sample review
//   (devStub) when no MiMo key is set.
// - The resume is read from storage by its key (jobseeker_profile.resume_url).
// - The quick checks and profile notes are stored as keys + numbers, so the
//   web words them in the page's language (see shared/resume-review.ts).

const DAY_MS = 24 * 60 * 60 * 1000;
// Plenty for a resume; keeps a pasted-in thesis from blowing up the prompt.
const MAX_RESUME_CHARS = 14000;
// Less readable text than this and it's almost certainly a scanned image.
const MIN_READABLE_CHARS = 250;
// How many of the best-matching live jobs feed "skills employers are asking for".
const SKILL_GAP_JOBS = 10;

/** SQLite's "YYYY-MM-DD HH:MM:SS" (UTC) for a moment — created_at is compared as text. */
function sqliteTime(ms: number) {
	return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

type ReviewProfile = {
	id: string;
	resumeUrl: string | null;
	resumeFileName: string | null;
	targetRole: string | null;
	yearsExperience: number | null;
	professionalSkills: string[];
	softSkills: string[];
	otherSkills: string[];
	preferredIndustry: string | null;
	workArrangement: string | null;
	employmentType: string | null;
	workAuthorization: string | null;
	drivingLicense: string | null;
};

export async function loadReviewProfile(db: AnyDb, userId: string): Promise<ReviewProfile | null> {
	const [p] = (await db
		.select({
			id: jobseekerProfile.id,
			resumeUrl: jobseekerProfile.resumeUrl,
			resumeFileName: jobseekerProfile.resumeFileName,
			targetRole: jobseekerProfile.jobTitle,
			yearsExperience: jobseekerProfile.yearsExperience,
			professionalSkills: jobseekerProfile.professionalSkills,
			softSkills: jobseekerProfile.softSkills,
			otherSkills: jobseekerProfile.otherSkills,
			preferredIndustry: jobseekerProfile.preferredIndustry,
			workArrangement: jobseekerProfile.workArrangement,
			employmentType: jobseekerProfile.desiredJobType,
			workAuthorization: jobseekerProfile.workEligibility,
			drivingLicense: jobseekerProfile.drivingLicense,
		})
		.from(jobseekerProfile)
		.where(eq(jobseekerProfile.userId, userId))
		.limit(1)) as AnyDb[];
	if (!p) return null;
	return {
		...p,
		professionalSkills: p.professionalSkills ?? [],
		softSkills: p.softSkills ?? [],
		otherSkills: p.otherSkills ?? [],
	};
}

/** Which kind of file it is, for reading text and for the viewer. */
export function resumeKind(resumeUrl: string | null, fileName: string | null): "pdf" | "docx" | null {
	const hint = `${fileName ?? ""} ${resumeUrl?.slice(0, 120) ?? ""}`.toLowerCase();
	if (hint.includes(".pdf") || hint.includes("application/pdf")) return "pdf";
	if (hint.includes(".docx") || hint.includes("wordprocessingml")) return "docx";
	return null;
}

/** The stored resume's bytes, by its storage key. */
export async function loadResumeFile(storage: Storage | undefined, resumeKey: string | null): Promise<Uint8Array | null> {
	if (!resumeKey || !storage) return null;
	return storage.read(resumeKey);
}

export async function reviewsUsedToday(db: AnyDb, profileId: string): Promise<number> {
	const [row] = (await db
		.select({ n: count() })
		.from(resumeReviews)
		.where(and(eq(resumeReviews.jobseekerProfileId, profileId), gt(resumeReviews.createdAt, sqliteTime(Date.now() - DAY_MS))))) as {
		n: number;
	}[];
	return row?.n ?? 0;
}

export async function getLatestResumeReview(db: AnyDb, profileId: string) {
	const [row] = (await db
		.select({ resumeUrl: resumeReviews.resumeUrl, result: resumeReviews.result, createdAt: resumeReviews.createdAt })
		.from(resumeReviews)
		.where(eq(resumeReviews.jobseekerProfileId, profileId))
		.orderBy(desc(resumeReviews.createdAt), desc(sql`rowid`))
		.limit(1)) as AnyDb[];
	return row ? { resumeUrl: row.resumeUrl as string, result: row.result as ResumeReviewResult, createdAt: row.createdAt as string } : null;
}

// ---- Checks the AI isn't needed for ---------------------------------------

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const MY_MOBILE_RE = /\+?6?0[\s-]?1\d[\s-]?\d{3,4}[\s-]?\d{3,4}/;
// Any other number: digits with spaces or hyphens, all on one line.
const NUMBER_RUN_RE = /\+?\d[\d -]{7,}\d/g;
// Counted by its digits, so a date range like "2018 - 2021" (8) isn't taken for a phone.
const hasPhoneNumber = (text: string) =>
	MY_MOBILE_RE.test(text) ||
	(text.match(NUMBER_RUN_RE) ?? []).some((run) => {
		const digits = run.replace(/\D/g, "").length;
		return digits >= 9 && digits <= 15;
	});
// Malaysian IC number: YYMMDD-PB-####.
const IC_RE = /\b\d{6}[\s-]?\d{2}[\s-]?\d{4}\b/;

function quickChecks(text: string, pages: number | null): ReviewCheck[] {
	const words = text.split(/\s+/).filter(Boolean).length;
	const checks: ReviewCheck[] = [];
	if (pages !== null) {
		checks.push({ key: "length", ok: pages <= 2, pages });
	} else if (words > 1100) {
		checks.push({ key: "length", ok: false, words });
	}
	checks.push(
		{ key: "email", ok: EMAIL_RE.test(text) },
		{ key: "phone", ok: hasPhoneNumber(text) },
		// "ok" = no IC number spotted.
		{ key: "privacy", ok: !IC_RE.test(text) },
	);
	return checks;
}

// ---- "Skills employers on JobGiga are asking for" ---------------------------

const normalizeText = (value: string) => ` ${value.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim()} `;

/** The redesign's scoreJobseekerForPosting, for one already-loaded profile (see lib/jobs/public-postings.ts). */
function matchFor(
	profile: ReviewProfile,
	p: Awaited<ReturnType<typeof loadPostingRows>>[number]["posting"],
	jobRow: { workEligibility: string | null; experienceTypeId: number | null } | undefined,
) {
	const requiredWorkAuthorizations = p.workAuthorizations.length
		? p.workAuthorizations
		: acceptedWorkAuthorizations(jobRow?.workEligibility ?? "");
	const eligible = hardFilterCheck({
		requiredWorkAuthorizations,
		candidateWorkAuthorization: profile.workAuthorization ?? "",
		requiredDrivingLicense: p.drivingLicense,
		candidateDrivingLicense: profile.drivingLicense ?? null,
	}).eligible;
	const allSkills = [...profile.professionalSkills, ...profile.softSkills, ...profile.otherSkills];
	const breakdown: MatchBreakdown = {
		skills: skillsOverlapScore(p.skills, allSkills, canonicalizeSkill),
		softSkills: skillsOverlapScore(p.softSkills, allSkills, canonicalizeSkill),
		niceToHaveSkills: skillsOverlapScore(p.niceToHaveSkills, allSkills, canonicalizeSkill),
		experience: experienceFitScore(
			p.minYearsExperience ?? MIN_YEARS_BY_EXPERIENCE_TYPE[jobRow?.experienceTypeId as number] ?? null,
			profile.yearsExperience ?? 0,
		),
		industry: industryMatchScore(p.industry, profile.preferredIndustry ?? ""),
		workArrangement: workArrangementMatchScore(toWorkArrangement(p.workArrangement), profile.workArrangement ?? ""),
		employmentType: employmentTypeMatchScore(p.employmentType, profile.employmentType ?? ""),
	};
	return { eligible, score: eligible ? weightedScore(breakdown) : 0 };
}

async function skillGaps(db: AnyDb, origin: string, profile: ReviewProfile, resumeText: string) {
	const rows = await loadPostingRows(db, origin, liveJobWhere(), { stripAnswers: true });
	const ids = rows.map((r) => r.posting.id);
	const jobRows = (await inChunks(ids, (chunk) =>
		db
			.select({ id: job.id, workEligibility: job.work_eligibility, experienceTypeId: job.experienceTypeId })
			.from(job)
			.where(inArray(job.id, chunk)),
	)) as AnyDb[];
	const jobById = new Map(jobRows.map((j) => [j.id as string, j]));

	// The live jobs that suit them best, by the same score job pages show.
	const suitable = rows
		.map((r) => ({ p: r.posting, match: matchFor(profile, r.posting, jobById.get(r.posting.id)) }))
		.filter(({ match }) => match.eligible && match.score >= 40)
		.sort((a, b) => b.match.score - a.match.score)
		.slice(0, SKILL_GAP_JOBS);

	const text = normalizeText(resumeText);
	const profileSkills = new Set(
		[...profile.professionalSkills, ...profile.softSkills, ...profile.otherSkills].map(canonicalizeSkill),
	);
	const onResume = (skill: string) => text.includes(normalizeText(skill));
	const counts = new Map<string, { skill: string; jobs: number }>();
	for (const { p } of suitable) {
		for (const skill of new Set(p.skills)) {
			const key = canonicalizeSkill(skill);
			if (onResume(skill)) continue;
			const entry = counts.get(key) ?? { skill, jobs: 0 };
			entry.jobs += 1;
			counts.set(key, entry);
		}
	}
	return {
		jobsLookedAt: suitable.length,
		// Most-asked first; ones already on their profile (just not the resume) first among equals.
		skills: [...counts.entries()]
			.sort(([ka, a], [kb, b]) => b.jobs - a.jobs || Number(profileSkills.has(kb)) - Number(profileSkills.has(ka)))
			.slice(0, 8)
			.map(([, v]) => v),
	};
}

// ---- The AI review ---------------------------------------------------------

const SYSTEM_PROMPT = `You are a warm, practical career coach reviewing a jobseeker's resume for JobGiga, a Malaysian job platform. Be encouraging and specific — talk to them as "you", in plain friendly language, never harsh or robotic. Write in the same language as the resume (English, or Bahasa Malaysia if the resume is in BM).

Respond with ONLY a json object, exactly this shape:
{
  "summary": "2 short sentences: an honest, encouraging overall impression",
  "scores": {
    "clarity": {"score": 0-100, "note": "one short sentence"},
    "impact": {"score": 0-100, "note": "one short sentence"},
    "skills": {"score": 0-100, "note": "one short sentence"},
    "ats": {"score": 0-100, "note": "one short sentence"},
    "completeness": {"score": 0-100, "note": "one short sentence"}
  },
  "strengths": [{"title": "short", "detail": "one sentence"}],
  "improvements": [{"priority": "high|medium|low", "section": "e.g. Work experience", "quote": "exact text copied from the resume, or null", "issue": "what to improve and why, one or two sentences", "suggestion": "a concrete fix — ideally a rewritten line they can use"}],
  "estimatedYearsExperience": number or null
}

Scores: clarity = structure, order and readability; impact = achievements and results rather than duties; skills = relevant skills and keywords recruiters search for; ats = how easily hiring software can read it (plain headings, no text in images or complex columns, standard section names); completeness = contact details, dates, education and the essentials. Use the full range honestly — a typical decent resume lands around 60-75.

Rules:
- 2 to 3 strengths, 3 to 6 improvements, most important first.
- "quote" must be copied EXACTLY from the resume text (under 160 characters), or null when the point is about something missing.
- Never invent facts, numbers, employers or achievements. In rewrites, use placeholders like [number], [%] or [result] for anything you don't know.
- Don't comment on age, gender, race, religion or marital status — except to suggest leaving such personal details off.
- Keep every string short and easy to read on a phone.`;

const clampScore = (v: unknown) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const str = (v: unknown, max = 600) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const normalizeForQuote = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();

/** Turns the AI's JSON into a safe review — dropping any "quote" that isn't really in their resume. */
function parseAiReview(content: string, resumeText: string) {
	const raw = JSON.parse(content) as Record<string, unknown>;
	const rawScores = (raw.scores ?? {}) as Record<string, { score?: unknown; note?: unknown }>;
	const scores = REVIEW_SCORE_KEYS.map((key) => ({
		key,
		score: clampScore(rawScores[key]?.score),
		note: str(rawScores[key]?.note, 200),
	}));
	const haystack = normalizeForQuote(resumeText);
	const improvements: ReviewImprovement[] = (Array.isArray(raw.improvements) ? raw.improvements : [])
		.map((i: Record<string, unknown>) => {
			const quote = str(i.quote, 200);
			return {
				priority: (["high", "medium", "low"].includes(i.priority as string) ? i.priority : "medium") as ReviewImprovement["priority"],
				section: str(i.section, 60) || "General",
				quote: quote || null,
				issue: str(i.issue, 400),
				suggestion: str(i.suggestion, 500),
			};
		})
		// A point about a specific line has to be about a line that's really there.
		.filter((i) => i.issue && i.suggestion && (!i.quote || haystack.includes(normalizeForQuote(i.quote))))
		.slice(0, 6);
	const strengths = (Array.isArray(raw.strengths) ? raw.strengths : [])
		.map((s: Record<string, unknown>) => ({ title: str(s.title, 80), detail: str(s.detail, 300) }))
		.filter((s) => s.title)
		.slice(0, 3);
	const years = Number(raw.estimatedYearsExperience);
	return {
		summary: str(raw.summary, 400),
		scores,
		strengths,
		improvements,
		estimatedYears:
			raw.estimatedYearsExperience !== null && Number.isFinite(years) && years >= 0 && years < 60 ? Math.round(years) : null,
	};
}

function profileNotes(profile: ReviewProfile, resumeText: string, estimatedYears: number | null): ReviewProfileNote[] {
	const notes: ReviewProfileNote[] = [];
	const profileYears = profile.yearsExperience ?? 0;
	if (estimatedYears !== null && Math.abs(estimatedYears - profileYears) >= 2) {
		notes.push({ kind: "years", profileYears, resumeYears: estimatedYears });
	}
	const text = normalizeText(resumeText);
	const missing = profile.professionalSkills.filter((s) => !text.includes(normalizeText(s))).slice(0, 5);
	if (missing.length > 0) notes.push({ kind: "skills", skills: missing });
	return notes;
}

// Dev-mode only (no MiMo key): a clearly labelled sample review. Its first
// suggestion quotes the resume's first real line, so the highlight on the
// resume can be tried too.
function sampleReview(resumeText: string) {
	const firstLine =
		resumeText
			.split("\n")
			.map((l) => l.trim())
			.find((l) => l.length >= 12 && l.length < 120) ?? null;
	return JSON.stringify({
		summary: "SAMPLE REVIEW — no AI key is set, so this feedback isn't real. It shows how a review will look.",
		scores: {
			clarity: { score: 72, note: "Sample note: sections are easy to follow." },
			impact: { score: 58, note: "Sample note: add results, not just duties." },
			skills: { score: 66, note: "Sample note: list the tools you use." },
			ats: { score: 80, note: "Sample note: plain headings read well." },
			completeness: { score: 70, note: "Sample note: dates and contact details are there." },
		},
		strengths: [
			{ title: "Sample strength", detail: "A clear layout that's easy to skim." },
			{ title: "Sample strength two", detail: "Your most recent role is near the top." },
		],
		improvements: [
			{
				priority: "high",
				section: "Work experience",
				quote: firstLine,
				issue: "Sample suggestion: this line could say what changed because of your work.",
				suggestion: "Led [task], which improved [result] by [%].",
			},
			{
				priority: "medium",
				section: "Skills",
				quote: null,
				issue: "Sample suggestion: name the software you use day to day.",
				suggestion: "Skills: Microsoft Excel, Canva, [tool]",
			},
			{
				priority: "low",
				section: "Summary",
				quote: null,
				issue: "Sample suggestion: a two-line summary at the top helps recruiters.",
				suggestion: "[Role] with [number] years in [industry], known for [strength].",
			},
		],
		estimatedYearsExperience: null,
	});
}

export type ReviewOutcome = { ok: true; result: ResumeReviewResult; createdAt: string } | { ok: false; error: string; status: number };

/** Runs one review of the jobseeker's current resume and saves it. */
export async function runResumeReview(params: {
	db: AnyDb;
	storage: Storage | undefined;
	origin: string;
	mimoKey: string | null;
	userId: string;
	profile: ReviewProfile;
}): Promise<ReviewOutcome> {
	const { db, profile } = params;
	if (!profile.resumeUrl) {
		return { ok: false, error: "Upload your resume first, then we can review it.", status: 400 };
	}
	if ((await reviewsUsedToday(db, profile.id)) >= RESUME_REVIEW_DAILY_LIMIT) {
		return {
			ok: false,
			error: `You've used today's ${RESUME_REVIEW_DAILY_LIMIT} reviews. Come back tomorrow — your latest review is still here.`,
			status: 429,
		};
	}

	const kind = resumeKind(profile.resumeUrl, profile.resumeFileName);
	const file = await loadResumeFile(params.storage, profile.resumeUrl);
	if (!file || !kind) {
		return { ok: false, error: "We couldn't open your resume. Try uploading it again as a PDF.", status: 400 };
	}

	let text: string;
	let pages: number | null = null;
	try {
		if (kind === "pdf") {
			const pdf = await extractPdfTextAndPages(file);
			text = pdf.text.trim();
			pages = pdf.pages;
		} else {
			text = (await extractResumeText(file, "resume.docx")).trim();
		}
	} catch {
		return { ok: false, error: "We couldn't read your resume. Try uploading it again as a PDF.", status: 400 };
	}
	if (text.length < MIN_READABLE_CHARS) {
		return {
			ok: false,
			error:
				"We could hardly find any text in your resume — it may be a scanned image or photo. Hiring software can't read those either, so try exporting it as a PDF from Word or Google Docs, then upload it again.",
			status: 400,
		};
	}

	const startedAt = Date.now();
	const attempts: Promise<ProviderRaceAttempt>[] = [];
	const [ai, gaps] = await Promise.all([
		raceChatProviders({
			systemPrompt: SYSTEM_PROMPT,
			userContent: `The jobseeker is aiming for: ${profile.targetRole || "not stated"}.\n\nResume text:\n${text.slice(0, MAX_RESUME_CHARS)}`,
			mimoKey: params.mimoKey,
			temperature: 0.3,
			maxTokens: 1800,
			taskLabel: "resume review",
			notConfiguredError: "Resume Review isn't available right now.",
			collectedAttempts: attempts,
			devStub: () => sampleReview(text),
		}),
		skillGaps(db, params.origin, profile, text),
	]);

	// Log each attempt's real usage, not just the winner's.
	const settled = await Promise.allSettled(attempts);
	await Promise.all(
		settled
			.filter((r): r is PromiseFulfilledResult<ProviderRaceAttempt> => r.status === "fulfilled")
			.map((r) =>
				logAiUsage(db, {
					feature: "resume_review",
					provider: r.value.provider,
					model: r.value.model,
					promptTokens: r.value.usage?.prompt_tokens ?? null,
					completionTokens: r.value.usage?.completion_tokens ?? null,
					totalTokens: r.value.usage?.total_tokens ?? null,
					durationMs: Date.now() - startedAt,
					userId: params.userId,
				}),
			),
	).catch((err) => console.error("AI usage logging failed:", err));

	if (!ai.ok) return { ok: false, error: "Our reviewer is busy right now. Please try again in a minute.", status: 502 };

	let parsed: ReturnType<typeof parseAiReview>;
	try {
		parsed = parseAiReview(ai.content, text);
		if (!parsed.summary || parsed.improvements.length === 0) throw new Error("incomplete");
	} catch {
		return { ok: false, error: "Something went wrong while reviewing. Please try again.", status: 502 };
	}

	const result: ResumeReviewResult = {
		version: 1,
		overall: Math.round(parsed.scores.reduce((sum, s) => sum + s.score, 0) / parsed.scores.length),
		summary: parsed.summary,
		scores: parsed.scores,
		strengths: parsed.strengths,
		improvements: parsed.improvements,
		checks: quickChecks(text, pages),
		skillGaps: gaps,
		profileNotes: profileNotes(profile, text, parsed.estimatedYears),
	};
	const [row] = (await db
		.insert(resumeReviews)
		.values({ id: crypto.randomUUID(), jobseekerProfileId: profile.id, resumeUrl: profile.resumeUrl, result })
		.returning({ createdAt: resumeReviews.createdAt })) as AnyDb[];
	return { ok: true, result, createdAt: row?.createdAt as string };
}
