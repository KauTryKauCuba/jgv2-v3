import { jobseekerProfile, organization, user } from "@jobgiga-app/db/schema/auth";
import { application, job, JOB_STATUS } from "@jobgiga-app/db/schema/jobs";
import { eq, inArray } from "drizzle-orm";
import { toPostingStatus, toWorkArrangement } from "../../shared/application-status";
import {
	type CriteriaFlags,
	employmentTypeMatchScore,
	experienceFitScore,
	hardFilterCheck,
	industryMatchScore,
	MATCH_WEIGHTS,
	type MatchBreakdown,
	type MatchComponent,
	PREFERRED_MAX_BONUS,
	type ScreeningAnswers,
	type ScreeningItemResult,
	screeningEligibilityCheck,
	skillsOverlapScore,
	weightedScore,
	withCriteriaDefaults,
	withPreferredBonus,
	workArrangementMatchScore,
} from "../../shared/matching";
import { type CustomQuestion, isScorableQuestion } from "../../shared/screening-questions";
import { acceptedWorkAuthorizations, MIN_YEARS_BY_EXPERIENCE_TYPE } from "../employer/dashboard";
import { liveJobWhere, loadPostingRows, screeningRequirementsOf } from "../jobs/public-postings";
import { inChunks } from "../jobs/queries";
import { canonicalizeSkill } from "../matching/skills-taxonomy";
import { SAMPLE_ID_PREFIX } from "../sample-data";
import { fileUrl } from "../uploads";

// The redesign's lib/match-map.ts (the superadmin's Matching page) on v1's
// tables: every live posting scored against every jobseeker profile with the
// same scoring the job pages use (scoreJobseekerForPosting in
// lib/jobs/public-postings.ts), so the numbers here agree with what
// jobseekers see. Employer "Top Matches" also uses applicants' screening
// answers and the company's criteria switches — shown per applicant below.
// Labels and rules are the web's (translated); this returns values and keys.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

/** The redesign's JOB_ALERT_MIN_SCORE: the score a new-job alert needs. */
export const JOB_ALERT_MIN_SCORE = 70;
/** Weakest eligible match still drawn on the map — the page's slider starts higher. */
export const MAP_MIN_SCORE = 40;

export type MapJob = { id: string; title: string; slug: string; companyName: string; sample: boolean };
export type MapSeeker = { id: string; name: string; avatarUrl: string | null; targetRole: string; sample: boolean };
export type MapEdge = { job: string; seeker: string; score: number };

const isSample = (id: string) => id.startsWith(SAMPLE_ID_PREFIX);

// ---- Loading ---------------------------------------------------------------

type Posting = Awaited<ReturnType<typeof loadPostings>>[number];
type Seeker = Awaited<ReturnType<typeof loadSeekers>>[number];
type Application = Awaited<ReturnType<typeof loadApplications>>[number];

/** Postings in the redesign's shape, with what v1's own columns add for scoring, and the company's criteria. */
async function loadPostings(db: AnyDb, origin: string, which: { id: string } | { status: "active" | "pending" }) {
	const where =
		"id" in which ? eq(job.id, which.id) : which.status === "active" ? liveJobWhere() : eq(job.status, JOB_STATUS.PENDING);
	const rows = await loadPostingRows(db, origin, where, { stripAnswers: false });
	const ids = rows.map((r) => r.posting.id);
	const extras = (await inChunks(ids, (chunk) =>
		db
			.select({
				id: job.id,
				status: job.status,
				workEligibility: job.work_eligibility,
				experienceTypeId: job.experienceTypeId,
				criteria: organization.smartMatchCriteria,
			})
			.from(job)
			.innerJoin(organization, eq(organization.id, job.organizationId))
			.where(inArray(job.id, chunk)),
	)) as AnyDb[];
	const extraById = new Map(extras.map((e) => [e.id as string, e]));
	return rows.map(({ posting, companyName }) => {
		const extra = extraById.get(posting.id);
		return {
			posting,
			companyName,
			status: toPostingStatus((extra?.status as string) ?? ""),
			// Post a job's own list, else what v1's local / international means.
			requiredWorkAuthorizations: posting.workAuthorizations.length
				? posting.workAuthorizations
				: acceptedWorkAuthorizations((extra?.workEligibility as string) ?? ""),
			// v1's older jobs have only an experience type.
			minYears: posting.minYearsExperience ?? MIN_YEARS_BY_EXPERIENCE_TYPE[extra?.experienceTypeId as number] ?? null,
			criteria: withCriteriaDefaults(extra?.criteria as Partial<CriteriaFlags> | null),
		};
	});
}

async function loadSeekers(db: AnyDb, origin: string, seekerId?: string) {
	const query = db
		.select({
			id: jobseekerProfile.id,
			userId: jobseekerProfile.userId,
			fullName: jobseekerProfile.fullName,
			accountName: user.name,
			avatarKey: jobseekerProfile.avatarKey,
			accountImage: user.image,
			targetRole: jobseekerProfile.jobTitle,
			jobAlertsEnabled: jobseekerProfile.jobAlertsEnabled,
			discoverable: jobseekerProfile.discoverable,
			icVerification: jobseekerProfile.verificationStatus,
			deletedAt: user.deletedAt,
			workAuthorization: jobseekerProfile.workEligibility,
			drivingLicense: jobseekerProfile.drivingLicense,
			professionalSkills: jobseekerProfile.professionalSkills,
			softSkills: jobseekerProfile.softSkills,
			otherSkills: jobseekerProfile.otherSkills,
			yearsExperience: jobseekerProfile.yearsExperience,
			preferredIndustry: jobseekerProfile.preferredIndustry,
			workArrangement: jobseekerProfile.workArrangement,
			employmentType: jobseekerProfile.desiredJobType,
			// Shown as "not used for matching" — never scored.
			location: jobseekerProfile.location,
			expectedSalaryMin: jobseekerProfile.expectedSalaryFrom,
			expectedSalaryMax: jobseekerProfile.expectedSalaryTo,
			noticePeriod: jobseekerProfile.noticePeriod,
		})
		.from(jobseekerProfile)
		.innerJoin(user, eq(user.id, jobseekerProfile.userId));
	const rows = (await (seekerId ? query.where(eq(jobseekerProfile.id, seekerId)) : query)) as AnyDb[];
	return rows.map((r) => ({
		id: r.id as string,
		userId: r.userId as string,
		name: ((r.fullName as string) || (r.accountName as string) || "") as string,
		avatarUrl: fileUrl(origin, r.avatarKey) ?? ((r.accountImage as string | null) || null),
		targetRole: (r.targetRole as string | null) ?? "",
		jobAlertsEnabled: Boolean(r.jobAlertsEnabled),
		discoverable: Boolean(r.discoverable),
		icVerified: r.icVerification === "verified",
		deleted: !!r.deletedAt,
		workAuthorization: (r.workAuthorization as string | null) ?? "",
		drivingLicense: (r.drivingLicense as string | null) || null,
		professionalSkills: (r.professionalSkills ?? []) as string[],
		softSkills: (r.softSkills ?? []) as string[],
		otherSkills: (r.otherSkills ?? []) as string[],
		yearsExperience: (r.yearsExperience as number | null) ?? 0,
		preferredIndustry: (r.preferredIndustry as string | null) ?? "",
		workArrangement: (r.workArrangement as string | null) ?? "",
		employmentType: (r.employmentType as string | null) ?? "",
		location: (r.location as string | null) ?? "",
		expectedSalaryMin: (r.expectedSalaryMin as number | null) ?? null,
		expectedSalaryMax: (r.expectedSalaryMax as number | null) ?? null,
		noticePeriod: (r.noticePeriod as string | null) ?? null,
	}));
}

/** v1 keys applications by user, not jobseeker profile. */
async function loadApplications(db: AnyDb, where: { jobId: string } | { userId: string }) {
	return (await db
		.select({
			jobId: application.jobId,
			userId: application.userId,
			screeningAnswers: application.screeningAnswers,
			screeningEligible: application.screeningEligible,
			screeningPreferredMet: application.screeningPreferredMet,
			screeningPreferredTotal: application.screeningPreferredTotal,
		})
		.from(application)
		.where("jobId" in where ? eq(application.jobId, where.jobId) : eq(application.userId, where.userId))) as {
		jobId: string;
		userId: string;
		screeningAnswers: ScreeningAnswers | null;
		screeningEligible: boolean | null;
		screeningPreferredMet: number | null;
		screeningPreferredTotal: number | null;
	}[];
}

const toMapJob = (p: Posting): MapJob => ({
	id: p.posting.id,
	title: p.posting.title,
	slug: p.posting.slug,
	companyName: p.companyName,
	sample: isSample(p.posting.id),
});

const toMapSeeker = (s: Seeker): MapSeeker => ({
	id: s.id,
	name: s.name,
	avatarUrl: s.avatarUrl,
	targetRole: s.targetRole,
	sample: isSample(s.id) || isSample(s.userId),
});

// ---- Scoring ---------------------------------------------------------------

/** The redesign's scoreJobseekerForPosting for one loaded posting and profile. */
function scoreOne(p: Posting, s: Seeker) {
	const { eligible, reasons } = hardFilterCheck({
		requiredWorkAuthorizations: p.requiredWorkAuthorizations,
		candidateWorkAuthorization: s.workAuthorization,
		requiredDrivingLicense: p.posting.drivingLicense,
		candidateDrivingLicense: s.drivingLicense,
	});
	// One combined skills pool, as in the redesign.
	const allSkills = [...s.professionalSkills, ...s.softSkills, ...s.otherSkills];
	const breakdown: MatchBreakdown = {
		skills: skillsOverlapScore(p.posting.skills, allSkills, canonicalizeSkill),
		softSkills: skillsOverlapScore(p.posting.softSkills, allSkills, canonicalizeSkill),
		niceToHaveSkills: skillsOverlapScore(p.posting.niceToHaveSkills, allSkills, canonicalizeSkill),
		experience: experienceFitScore(p.minYears, s.yearsExperience),
		industry: industryMatchScore(p.posting.industry, s.preferredIndustry),
		workArrangement: workArrangementMatchScore(toWorkArrangement(p.posting.workArrangement), s.workArrangement),
		employmentType: employmentTypeMatchScore(p.posting.employmentType, s.employmentType),
	};
	return { score: eligible ? weightedScore(breakdown) : 0, eligible, ineligibleReasons: reasons, breakdown };
}

export type ComponentDetail =
	| {
			kind: "skills";
			/** `via` is how the jobseeker wrote it when that differs (e.g. "ReactJS" for "React"). */
			matched: { skill: string; via: string | null }[];
			missing: string[];
	  }
	// Raw values (years, an industry, or an arrangement / employment type code) — the web words them.
	| { kind: "compare"; wanted: string | number; has: string | number };

export type ScoredComponent = {
	key: MatchComponent;
	weight: number;
	/** 0..1, or null when the posting doesn't set this (left out of the score). */
	value: number | null;
	/** Points this part adds to the 0–100 fit score, after re-balancing across the parts that apply. */
	points: number | null;
	detail: ComponentDetail | null;
	/** The company switched this criterion off — ignored in their Top Matches only. */
	companyOff: boolean;
};

/** How an applicant shows in the employer's Top Matches — screening answers decide eligibility there. */
export type ApplicantView = {
	score: number;
	eligible: boolean;
	reasons: string[];
	screening: { items: ScreeningItemResult[]; preferredMet: number; preferredTotal: number; bonus: number } | null;
};

export type PairDetail = {
	/** What the jobseeker sees — 0 when a hard filter fails. */
	score: number;
	/** The weighted score before hard filters, so an ineligible but strong fit still shows. */
	fitScore: number;
	eligible: boolean;
	ineligibleReasons: string[];
	applied: boolean;
	/** Would get a new-job alert (the redesign's rule; v3 doesn't send alerts yet). */
	getsAlert: boolean;
	alertsOn: boolean;
	components: ScoredComponent[];
	applicant: ApplicantView | null;
};

function skillDetail(wanted: string[], have: string[]): ComponentDetail {
	// The jobseeker's own spelling for each canonical skill, to show aliases.
	const haveByCanon = new Map<string, string>();
	for (const h of have) if (!haveByCanon.has(canonicalizeSkill(h))) haveByCanon.set(canonicalizeSkill(h), h);
	const matched: { skill: string; via: string | null }[] = [];
	const missing: string[] = [];
	for (const skill of wanted) {
		const theirs = haveByCanon.get(canonicalizeSkill(skill));
		if (theirs === undefined) missing.push(skill);
		else matched.push({ skill, via: theirs.trim().toLowerCase() === skill.trim().toLowerCase() ? null : theirs });
	}
	return { kind: "skills", matched, missing };
}

/** Mirrors computeMatchResults (lib/employer/dashboard.ts) for one applicant — the employer's Top Matches. */
function applicantView(p: Posting, s: Seeker, breakdown: MatchBreakdown, app: Application): ApplicantView {
	const check =
		p.posting.screeningEnabled && app.screeningAnswers
			? screeningEligibilityCheck(screeningRequirementsOf(p.posting), app.screeningAnswers)
			: null;
	// The verdict saved when they applied is what Top Matches trusts; the
	// re-run above only explains it question by question.
	const screened = app.screeningEligible === null || app.screeningEligible === undefined ? null : Boolean(app.screeningEligible);
	const { eligible, reasons } =
		screened === false
			? { eligible: false, reasons: check?.reasons.length ? check.reasons : ["Doesn't meet this posting's screening requirements"] }
			: screened === true
				? { eligible: true, reasons: [] as string[] }
				: hardFilterCheck({
						requiredWorkAuthorizations: p.requiredWorkAuthorizations,
						candidateWorkAuthorization: s.workAuthorization,
						requiredDrivingLicense: p.posting.drivingLicense,
						candidateDrivingLicense: s.drivingLicense,
						enabledWorkAuthorization: p.criteria.workAuthorization,
						enabledDrivingLicense: p.criteria.drivingLicense,
					});
	const base = weightedScore(breakdown, p.criteria);
	const score = withPreferredBonus(base, app.screeningPreferredMet, app.screeningPreferredTotal);
	return {
		score,
		eligible,
		reasons,
		screening: check
			? {
					items: check.items,
					preferredMet: app.screeningPreferredMet ?? check.preferredMet,
					preferredTotal: app.screeningPreferredTotal ?? check.preferredTotal,
					bonus: score - base,
				}
			: null,
	};
}

const COMPONENT_KEYS = Object.keys(MATCH_WEIGHTS) as MatchComponent[];

function scorePair(p: Posting, s: Seeker, app: Application | undefined): PairDetail {
	const match = scoreOne(p, s);
	const allSkills = [...s.professionalSkills, ...s.softSkills, ...s.otherSkills];
	const posting = p.posting;
	const details: Record<MatchComponent, ComponentDetail | null> = {
		skills: posting.skills.length ? skillDetail(posting.skills, allSkills) : null,
		softSkills: posting.softSkills.length ? skillDetail(posting.softSkills, allSkills) : null,
		niceToHaveSkills: posting.niceToHaveSkills.length ? skillDetail(posting.niceToHaveSkills, allSkills) : null,
		experience: p.minYears ? { kind: "compare", wanted: p.minYears, has: s.yearsExperience } : null,
		industry: posting.industry ? { kind: "compare", wanted: posting.industry, has: s.preferredIndustry } : null,
		workArrangement: { kind: "compare", wanted: toWorkArrangement(posting.workArrangement), has: s.workArrangement },
		employmentType: { kind: "compare", wanted: posting.employmentType, has: s.employmentType },
	};
	// Same re-balancing as weightedScore(): only the parts that apply share the 100 points.
	const totalWeight = COMPONENT_KEYS.reduce((sum, k) => sum + (match.breakdown[k] === null ? 0 : MATCH_WEIGHTS[k]), 0);
	const components = COMPONENT_KEYS.map((key): ScoredComponent => {
		const value = match.breakdown[key];
		return {
			key,
			weight: MATCH_WEIGHTS[key],
			value,
			points: value === null || totalWeight === 0 ? null : (value * MATCH_WEIGHTS[key] * 100) / totalWeight,
			detail: details[key],
			companyOff: !p.criteria[key],
		};
	});
	return {
		score: match.score,
		fitScore: weightedScore(match.breakdown),
		eligible: match.eligible,
		ineligibleReasons: match.ineligibleReasons,
		applied: !!app,
		// The redesign's sendJobAlertsForPosting filter.
		getsAlert: s.jobAlertsEnabled && match.eligible && match.score >= JOB_ALERT_MIN_SCORE && !app,
		alertsOn: s.jobAlertsEnabled,
		components,
		applicant: app ? applicantView(p, s, match.breakdown, app) : null,
	};
}

const byEligibleThenFit = (a: PairDetail, b: PairDetail) => Number(b.eligible) - Number(a.eligible) || b.fitScore - a.fitScore;

// ---- The map -----------------------------------------------------------------

/** Every live posting × every jobseeker — the eligible pairs at MAP_MIN_SCORE or above. */
export async function getMatchMap(db: AnyDb, origin: string) {
	const [postings, pending, seekers] = await Promise.all([
		loadPostings(db, origin, { status: "active" }),
		loadPostings(db, origin, { status: "pending" }),
		loadSeekers(db, origin),
	]);
	const edges: MapEdge[] = [];
	for (const p of postings) {
		for (const s of seekers) {
			const { score, eligible } = scoreOne(p, s);
			if (eligible && score >= MAP_MIN_SCORE) edges.push({ job: p.posting.id, seeker: s.id, score });
		}
	}
	return {
		jobs: postings.map(toMapJob),
		/** Waiting for superadmin review — not on the map, but previewable in the explorer. */
		pendingJobs: pending.map(toMapJob),
		seekers: seekers.map(toMapSeeker),
		edges,
		alertMinScore: JOB_ALERT_MIN_SCORE,
	};
}

// ---- One posting, every jobseeker -------------------------------------------

/** One scored part as the posting defines it. `jobValue` is a list for skill parts, a raw value otherwise, null when not set. */
export type MatchParameter = {
	key: MatchComponent;
	jobValue: string[] | string | number | null;
	weight: number;
	/** Share of the 100 points once skipped parts are left out, or null when skipped. */
	effectiveWeight: number | null;
	companyOff: boolean;
};

export async function getPostingMatchDetail(db: AnyDb, origin: string, postingId: string) {
	const [[p], seekers, applied] = await Promise.all([
		loadPostings(db, origin, { id: postingId }),
		loadSeekers(db, origin),
		loadApplications(db, { jobId: postingId }),
	]);
	if (!p) return null;
	const byUser = new Map(applied.map((a) => [a.userId, a]));
	const rows = seekers
		.map((s) => ({ seeker: toMapSeeker(s), ...scorePair(p, s, byUser.get(s.userId)) }))
		.sort(byEligibleThenFit);

	const posting = p.posting;
	const jobValues: Record<MatchComponent, string[] | string | number | null> = {
		skills: posting.skills.length ? posting.skills : null,
		softSkills: posting.softSkills.length ? posting.softSkills : null,
		niceToHaveSkills: posting.niceToHaveSkills.length ? posting.niceToHaveSkills : null,
		experience: p.minYears || null,
		industry: posting.industry ?? null,
		workArrangement: toWorkArrangement(posting.workArrangement),
		employmentType: posting.employmentType,
	};
	const setWeight = COMPONENT_KEYS.reduce((sum, k) => sum + (jobValues[k] === null ? 0 : MATCH_WEIGHTS[k]), 0);
	const parameters = COMPONENT_KEYS.map(
		(key): MatchParameter => ({
			key,
			jobValue: jobValues[key],
			weight: MATCH_WEIGHTS[key],
			effectiveWeight: jobValues[key] === null || setWeight === 0 ? null : MATCH_WEIGHTS[key] / setWeight,
			companyOff: !p.criteria[key],
		}),
	);
	const requirements = screeningRequirementsOf(posting);

	return {
		job: {
			...toMapJob(p),
			status: p.status,
			requirements: { workAuthorizations: p.requiredWorkAuthorizations, drivingLicense: posting.drivingLicense ?? null },
			hardFiltersOff: { workAuthorization: !p.criteria.workAuthorization, drivingLicense: !p.criteria.drivingLicense },
			parameters,
			screening: {
				enabled: Boolean(posting.screeningEnabled),
				// Checking blank answers lists every scored requirement in the check's own words.
				requirements: posting.screeningEnabled
					? screeningEligibilityCheck(requirements, {
							yearsExperience: null,
							qualificationTier: null,
							drivingLicense: null,
							languages: [],
							workAuthorization: null,
							customAnswers: [],
						}).items.map(({ label, preferred }) => ({ label, preferred }))
					: [],
				/** Questions shown to the employer but never pass/fail anyone (short answers). */
				unscored: posting.screeningEnabled
					? (posting.customScreeningQuestions as CustomQuestion[]).filter((q) => !isScorableQuestion(q)).map((q) => q.question)
					: [],
				preferredMaxBonus: PREFERRED_MAX_BONUS,
			},
		},
		rows,
		alertMinScore: JOB_ALERT_MIN_SCORE,
	};
}

// ---- One jobseeker, every live posting --------------------------------------

export async function getSeekerMatchDetail(db: AnyDb, origin: string, seekerId: string) {
	const [[s], postings] = await Promise.all([loadSeekers(db, origin, seekerId), loadPostings(db, origin, { status: "active" })]);
	if (!s) return null;
	const applied = await loadApplications(db, { userId: s.userId });
	const byJob = new Map(applied.map((a) => [a.jobId, a]));
	const rows = postings.map((p) => ({ job: toMapJob(p), ...scorePair(p, s, byJob.get(p.posting.id)) })).sort(byEligibleThenFit);
	return {
		seeker: {
			...toMapSeeker(s),
			alertsOn: s.jobAlertsEnabled,
			/** What matching reads from their profile (raw values — the web words them). */
			used: {
				skills: s.professionalSkills,
				softSkills: s.softSkills,
				otherSkills: s.otherSkills,
				yearsExperience: s.yearsExperience,
				preferredIndustry: s.preferredIndustry,
				workArrangement: s.workArrangement,
				employmentType: s.employmentType,
				workAuthorization: s.workAuthorization,
				drivingLicense: s.drivingLicense,
			},
			/** On their profile, but never compared with a job. */
			notUsed: {
				location: s.location,
				expectedSalaryMin: s.expectedSalaryMin,
				expectedSalaryMax: s.expectedSalaryMax,
				targetRole: s.targetRole,
				noticePeriod: s.noticePeriod,
			},
		},
		rows,
		alertMinScore: JOB_ALERT_MIN_SCORE,
	};
}

// ---- Job alerts --------------------------------------------------------------

/**
 * The redesign's sendJobAlertsForPosting filter: jobseekers with alerts on
 * who are an eligible match at JOB_ALERT_MIN_SCORE or above and haven't
 * applied. The same rule as the Matching page's "gets an alert".
 */
export async function jobAlertMatches(db: AnyDb, origin: string, jobId: string) {
	const [p] = await loadPostings(db, origin, { id: jobId });
	if (!p || p.status !== "active") return null;
	const [seekers, apps] = await Promise.all([loadSeekers(db, origin), loadApplications(db, { jobId })]);
	const applied = new Set(apps.map((a) => a.userId));
	const matches: { userId: string; score: number }[] = [];
	for (const s of seekers) {
		if (!s.jobAlertsEnabled || applied.has(s.userId)) continue;
		const { score, eligible } = scoreOne(p, s);
		if (eligible && score >= JOB_ALERT_MIN_SCORE) matches.push({ userId: s.userId, score });
	}
	return {
		posting: { id: p.posting.id, title: p.posting.title, slug: p.posting.slug, location: p.posting.location ?? "" },
		companyName: p.companyName,
		matches,
	};
}

// ---- Search talent (v1's jobseeker.searchTalent) -------------------------------

/** v1's searchTalentJobTitlesOverlap: one title contains the other (either way). */
function titlesOverlap(a: string, b: string) {
	const x = a.toLowerCase().trim();
	const y = b.toLowerCase().trim();
	if (!x || !y) return false;
	return x === y || x.includes(y) || y.includes(x);
}

export type TalentCandidate = {
	profileId: string;
	userId: string;
	name: string;
	avatarUrl: string | null;
	targetRole: string;
	location: string;
	yearsExperience: number;
	skills: string[];
	workArrangement: string;
	employmentType: string;
	expectedSalaryMin: number | null;
	expectedSalaryMax: number | null;
	job: { id: string; title: string };
	score: number;
	eligible: boolean;
	applied: boolean;
	sample: boolean;
	// An admin verified their IC (v1's account verification) — the badge only.
	icVerified: boolean;
};

/**
 * v1's talent pool: jobseekers who applied to one of these live jobs, or
 * whose target role overlaps one of their titles — minus anyone who switched
 * off "Let employers find me" or deleted their account. Each is scored (the
 * redesign's match rules) against their best-fitting job among `jobIds`.
 */
export async function talentPool(db: AnyDb, origin: string, jobIds: string[]): Promise<TalentCandidate[]> {
	if (jobIds.length === 0) return [];
	const allLive = await loadPostings(db, origin, { status: "active" });
	const postings = allLive.filter((p) => jobIds.includes(p.posting.id));
	if (postings.length === 0) return [];
	const [seekers, apps] = await Promise.all([
		loadSeekers(db, origin),
		inChunks(
			postings.map((p) => p.posting.id),
			(chunk) =>
				db
					.select({ jobId: application.jobId, userId: application.userId })
					.from(application)
					.where(inArray(application.jobId, chunk)) as Promise<{ jobId: string; userId: string }[]>,
		),
	]);
	const appliedTo = new Map<string, Set<string>>();
	for (const a of apps) appliedTo.set(a.userId, (appliedTo.get(a.userId) ?? new Set()).add(a.jobId));

	const out: TalentCandidate[] = [];
	for (const s of seekers) {
		if (!s.discoverable || s.deleted) continue;
		const applied = appliedTo.get(s.userId) ?? new Set<string>();
		const pool = postings.filter((p) => applied.has(p.posting.id) || titlesOverlap(s.targetRole, p.posting.title));
		if (pool.length === 0) continue;
		let best: { p: Posting; score: number; eligible: boolean } | null = null;
		for (const p of pool) {
			const m = scoreOne(p, s);
			if (!best || Number(m.eligible) - Number(best.eligible) > 0 || (m.eligible === best.eligible && m.score > best.score)) {
				best = { p, score: m.score, eligible: m.eligible };
			}
		}
		if (!best) continue;
		out.push({
			profileId: s.id,
			userId: s.userId,
			name: s.name,
			avatarUrl: s.avatarUrl,
			targetRole: s.targetRole,
			location: s.location,
			yearsExperience: s.yearsExperience,
			skills: [...s.professionalSkills, ...s.softSkills].slice(0, 8),
			workArrangement: s.workArrangement,
			employmentType: s.employmentType,
			expectedSalaryMin: s.expectedSalaryMin,
			expectedSalaryMax: s.expectedSalaryMax,
			job: { id: best.p.posting.id, title: best.p.posting.title },
			score: best.score,
			eligible: best.eligible,
			applied: applied.size > 0,
			sample: isSample(s.id) || isSample(s.userId),
			icVerified: s.icVerified,
		});
	}
	return out.sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.score - a.score);
}
