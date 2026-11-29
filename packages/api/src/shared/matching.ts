// The redesign's Smart Match scoring (src/lib/matching.ts), ported as-is:
// the weights, the criteria flags, the scoring functions and the apply-time
// screening check (screeningEligibilityCheck). Client-safe.
import { formatLanguageRequirement, sameLanguage } from "./languages";
import { type CustomAnswer, type CustomQuestion, isScorableQuestion, questionType } from "./screening-questions";

export const MATCH_WEIGHTS = {
	skills: 0.35,
	softSkills: 0.1,
	experience: 0.15,
	niceToHaveSkills: 0.1,
	industry: 0.1,
	workArrangement: 0.1,
	employmentType: 0.1,
} as const;

export type MatchComponent = keyof typeof MATCH_WEIGHTS;
export type MatchBreakdown = Record<MatchComponent, number | null>;

// Saved on organization.smart_match_criteria. The 7 MatchComponent keys gate
// weightedScore(); the 2 hard-filter keys gate hardFilterCheck().
export type CriteriaFlags = Record<MatchComponent | "workAuthorization" | "drivingLicense", boolean>;

export const DEFAULT_CRITERIA: CriteriaFlags = {
	skills: true,
	softSkills: true,
	experience: true,
	niceToHaveSkills: true,
	industry: true,
	workArrangement: true,
	employmentType: true,
	workAuthorization: true,
	drivingLicense: true,
};

export const CRITERIA_KEYS = Object.keys(DEFAULT_CRITERIA) as (keyof CriteriaFlags)[];

// A saved object may predate a criterion — missing keys count as on.
export function withCriteriaDefaults(stored: Partial<CriteriaFlags> | null | undefined): CriteriaFlags {
	return { ...DEFAULT_CRITERIA, ...(stored ?? {}) };
}

function normalize(value: string): string {
	return value.trim().toLowerCase();
}

/** Share (0..1) of the required skills the candidate has; null when none are required. */
export function skillsOverlapScore(
	required: string[],
	have: string[],
	canonicalize: (skill: string) => string = normalize,
): number | null {
	if (required.length === 0) return null;
	const haveSet = new Set(have.map(canonicalize));
	const matched = required.filter((skill) => haveSet.has(canonicalize(skill))).length;
	return matched / required.length;
}

export function experienceFitScore(minYearsRequired: number | null, candidateYears: number): number | null {
	if (!minYearsRequired || minYearsRequired <= 0) return null;
	return Math.min(candidateYears / minYearsRequired, 1);
}

export function industryMatchScore(postingIndustry: string | null, candidateIndustry: string): number | null {
	if (!postingIndustry) return null;
	return normalize(postingIndustry) === normalize(candidateIndustry) ? 1 : 0;
}

export function workArrangementMatchScore(postingArrangement: string, candidateArrangement: string): number {
	return postingArrangement === candidateArrangement ? 1 : 0;
}

export function employmentTypeMatchScore(postingType: string, candidateType: string): number {
	return normalize(postingType) === normalize(candidateType) ? 1 : 0;
}

export function hardFilterCheck(params: {
	requiredWorkAuthorizations: string[];
	candidateWorkAuthorization: string;
	requiredDrivingLicense: string | null;
	candidateDrivingLicense: string | null;
	enabledWorkAuthorization?: boolean;
	enabledDrivingLicense?: boolean;
}): { eligible: boolean; reasons: string[] } {
	const reasons: string[] = [];
	if (
		params.enabledWorkAuthorization !== false &&
		params.requiredWorkAuthorizations.length > 0 &&
		!params.requiredWorkAuthorizations.includes(params.candidateWorkAuthorization)
	) {
		reasons.push("Work authorization doesn't match what this posting accepts");
	}
	if (
		params.enabledDrivingLicense !== false &&
		params.requiredDrivingLicense &&
		params.candidateDrivingLicense !== params.requiredDrivingLicense
	) {
		reasons.push("Doesn't hold the required driving license");
	}
	return { eligible: reasons.length === 0, reasons };
}

// Lowest to highest, so a candidate's tier/level only needs to rank at or
// above the posting's requirement, not match it exactly.
const QUALIFICATION_TIER_RANK: Record<string, number> = {
	SPM: 0,
	STPM: 1,
	Diploma: 2,
	Degree: 3,
	Master: 4,
	PhD: 5,
	Other: 0,
};
const LANGUAGE_LEVEL_RANK: Record<string, number> = {
	basic: 0,
	conversational: 1,
	fluent: 2,
	native: 3,
};

/** One screening requirement's outcome, for showing every question — passed ones too. */
export type ScreeningItemResult = { label: string; preferred: boolean; met: boolean };

/** What a jobseeker answered when applying (application.screening_answers). */
export type ScreeningAnswers = {
	yearsExperience: number | null;
	qualificationTier: string | null;
	drivingLicense: string | null;
	languages: { language: string; dialect?: string | null; level: string }[];
	workAuthorization: string | null;
	customAnswers: CustomAnswer[];
};

/** "permanent_resident" → "Permanent resident", for enum values in screening labels. */
const plainValue = (value: string) => {
	const text = value.replace(/_/g, " ");
	return text.charAt(0).toUpperCase() + text.slice(1);
};

// Apply-time screening: checks the answers a jobseeker gave when applying
// against exactly the requirements the employer set on the posting — only
// requirements that are actually set are checked. Labels and reasons are in
// English, as in the redesign (they go into the Excel export).
export function screeningEligibilityCheck(
	requirements: {
		minYearsExperience: number | null;
		minQualificationTier: string | null;
		drivingLicense: string | null;
		languages: { language: string; dialect?: string | null; level: string }[];
		workAuthorizations: string[];
		customQuestions: CustomQuestion[];
		// Built-in requirements marked "Preferred" — scored, never gating.
		preferred?: string[];
	},
	answers: ScreeningAnswers,
): { eligible: boolean; reasons: string[]; preferredMet: number; preferredTotal: number; items: ScreeningItemResult[] } {
	// A Preferred requirement that's missed doesn't count against eligibility;
	// it only lowers how many preferred ones the applicant met.
	const reasons: string[] = [];
	const items: ScreeningItemResult[] = [];
	let preferredMet = 0;
	let preferredTotal = 0;
	const preferredKeys = new Set(requirements.preferred ?? []);
	const record = (key: string | null, label: string, preferred: boolean, failures: string[]) => {
		const isPreferred = preferred || (key !== null && preferredKeys.has(key));
		items.push({ label, preferred: isPreferred, met: failures.length === 0 });
		if (isPreferred) {
			preferredTotal += 1;
			if (failures.length === 0) preferredMet += 1;
			return;
		}
		reasons.push(...failures);
	};

	if (requirements.minYearsExperience !== null) {
		const failures =
			answers.yearsExperience === null || answers.yearsExperience < requirements.minYearsExperience
				? [`Doesn't meet the minimum ${requirements.minYearsExperience} years of experience`]
				: [];
		record("yearsExperience", `${requirements.minYearsExperience}+ years of experience`, false, failures);
	}

	if (requirements.minQualificationTier) {
		const requiredRank = QUALIFICATION_TIER_RANK[requirements.minQualificationTier] ?? 0;
		const answerRank = answers.qualificationTier ? (QUALIFICATION_TIER_RANK[answers.qualificationTier] ?? -1) : -1;
		record(
			"qualificationTier",
			`Education: ${requirements.minQualificationTier} or higher`,
			false,
			answerRank < requiredRank ? [`Doesn't meet the minimum education level (${requirements.minQualificationTier})`] : [],
		);
	}

	// Shared with hardFilterCheck, so the two checks can't drift apart.
	if (requirements.workAuthorizations.length > 0) {
		record(
			"workAuthorization",
			`Work authorization: ${requirements.workAuthorizations.map(plainValue).join(", ")}`,
			false,
			hardFilterCheck({
				requiredWorkAuthorizations: requirements.workAuthorizations,
				candidateWorkAuthorization: answers.workAuthorization ?? "",
				requiredDrivingLicense: null,
				candidateDrivingLicense: null,
			}).reasons,
		);
	}
	if (requirements.drivingLicense) {
		record(
			"drivingLicense",
			`Driving licence: ${plainValue(requirements.drivingLicense)}`,
			false,
			hardFilterCheck({
				requiredWorkAuthorizations: [],
				candidateWorkAuthorization: "",
				requiredDrivingLicense: requirements.drivingLicense,
				candidateDrivingLicense: answers.drivingLicense,
			}).reasons,
		);
	}

	// All the language requirements count as one: met only if every one is.
	const languageFailures: string[] = [];
	for (const required of requirements.languages) {
		const requiredRank = LANGUAGE_LEVEL_RANK[required.level] ?? 0;
		// The language by meaning, not spelling ("BM" answers "Malay"), and the same dialect.
		const answer = answers.languages.find(
			(l) =>
				sameLanguage(l.language, required.language) &&
				(l.dialect ?? "").toLowerCase() === (required.dialect ?? "").toLowerCase(),
		);
		const answerRank = answer ? (LANGUAGE_LEVEL_RANK[answer.level] ?? -1) : -1;
		if (answerRank < requiredRank) {
			languageFailures.push(
				`Doesn't meet the required ${formatLanguageRequirement(required.language, required.dialect)} level (${required.level})`,
			);
		}
	}
	if (requirements.languages.length > 0) {
		const label = `Languages: ${requirements.languages
			.map((l) => `${formatLanguageRequirement(l.language, l.dialect)}: ${l.level}`)
			.join(", ")}`;
		record("languages", label, false, languageFailures);
	}

	for (const question of requirements.customQuestions) {
		// Short answers (and choice/number questions with nothing to check
		// against) are read by the employer — they never pass or fail anyone.
		if (!isScorableQuestion(question)) continue;
		const answer = answers.customAnswers.find((a) => a.questionId === question.id);
		let met: boolean;
		switch (questionType(question)) {
			case "choice":
				met = !!answer?.choice && (question.acceptedOptions ?? []).includes(answer.choice);
				break;
			case "number":
				met = typeof answer?.number === "number" && answer.number >= (question.minNumber ?? 0);
				break;
			default:
				met = !!answer && answer.answer === question.requiredAnswer;
		}
		record(
			null,
			question.question,
			question.preferred === true,
			met ? [] : [`"${question.question}" doesn't match what this posting requires`],
		);
	}

	return { eligible: reasons.length === 0, reasons, preferredMet, preferredTotal, items };
}

// A small boost for the preferred requirements an applicant met: up to
// +PREFERRED_MAX_BONUS points when they met all of them, capped at 100.
export const PREFERRED_MAX_BONUS = 10;
export function withPreferredBonus(score: number, met: number | null, total: number | null): number {
	if (!met || !total) return score;
	return Math.min(100, score + Math.round((PREFERRED_MAX_BONUS * met) / total));
}

// Reweights across the components that have a value, so a posting missing a
// signal isn't penalised. A switched-off criterion is left out the same way.
export function weightedScore(breakdown: MatchBreakdown, enabled?: Partial<CriteriaFlags>): number {
	let weightedSum = 0;
	let totalWeight = 0;
	for (const key of Object.keys(MATCH_WEIGHTS) as MatchComponent[]) {
		if (enabled?.[key] === false) continue;
		const value = breakdown[key];
		if (value === null) continue;
		const weight = MATCH_WEIGHTS[key];
		weightedSum += weight * value;
		totalWeight += weight;
	}
	if (totalWeight === 0) return 0;
	return Math.round((weightedSum / totalWeight) * 100);
}
