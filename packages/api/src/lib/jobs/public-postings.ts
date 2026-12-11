import { jobseekerProfile, member, organization } from "@jobgiga-app/db/schema/auth";
import { industries } from "@jobgiga-app/db/schema/industries";
import { job, JOB_STATUS } from "@jobgiga-app/db/schema/jobs";
import { and, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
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
import { type CustomQuestion, type PublicCustomQuestion, toPublicQuestion } from "../../shared/screening-questions";
import { toWorkArrangement } from "../../shared/application-status";
import { acceptedWorkAuthorizations, MIN_YEARS_BY_EXPERIENCE_TYPE } from "../employer/dashboard";
import { canonicalizeSkill } from "../matching/skills-taxonomy";
import { fileUrl } from "../uploads";
import { notPastExpirySql } from "./expiry-dates";
import { namesByJob, postingFromRow } from "./posting";
import { inChunks } from "./queries";
import { hasCompanyAccess } from "../employer/has-access";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// The redesign's jobseeker-facing postings (lib/public-data.ts
// getPublicActivePostings, lib/job-postings.ts getActiveJobPostingBySlug) on
// v1's `job`: the posting in the redesign's shape, its company and its
// public "Posted by" contact. The screening questions' right answers never
// leave the server (stripCustomQuestionAnswers).

/** v1's live jobs: published (the redesign's "active"), switched on and not past their closing date. */
export function liveJobWhere(extra?: SQL): SQL {
	// A company a platform admin suspended (v1's organization.status) shows no jobs.
	const live = and(
		eq(job.status, JOB_STATUS.PUBLISHED),
		eq(job.isActive, true),
		// The scheduler marks it "expired" within minutes; until then it's already off the site.
		notPastExpirySql(),
		sql`${job.organizationId} not in (select "id" from "organization" where "status" = 'suspended')`,
	) as SQL;
	return extra ? (and(live, extra) as SQL) : live;
}

/**
 * Postings with their company and "Posted by" contact (name, position and
 * photo only), newest first. `stripAnswers`: replace the custom screening
 * questions with what a jobseeker may see.
 */
export async function loadPostingRows(db: AnyDb, origin: string, where: SQL, opts: { stripAnswers: boolean }) {
	const rows = (await db
		.select({ job, companyName: organization.displayName, companyLogo: organization.companyLogo, v1Industry: industries.name })
		.from(job)
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.leftJoin(industries, eq(industries.id, job.industryId))
		.where(where)
		.orderBy(desc(job.createdAt))) as AnyDb[];
	const ids = rows.map((r) => r.job.id as string);
	const [skills, benefits] = await Promise.all([namesByJob(db, ids, "skills"), namesByJob(db, ids, "benefits")]);
	const contactIds = [...new Set(rows.map((r) => r.job.contactUserId).filter(Boolean))] as string[];
	const contacts = (await inChunks(contactIds, (chunk) =>
		db
			.select({
				organizationId: member.organizationId,
				userId: member.userId,
				name: member.name,
				position: member.positionTitle,
				avatarKey: member.avatarKey,
			})
			.from(member)
			.where(and(inArray(member.userId, chunk), eq(member.status, "active"), hasCompanyAccess())),
	)) as AnyDb[];
	return rows.map((r) => {
		const c = contacts.find((m) => m.userId === r.job.contactUserId && m.organizationId === r.job.organizationId);
		const posting = postingFromRow(r.job, { skills: skills.get(r.job.id) ?? [], benefits: benefits.get(r.job.id) ?? [] });
		return {
			posting: {
				...posting,
				// v1's older jobs have only the industry lookup.
				industry: posting.industry ?? ((r.v1Industry as string | null) || null),
				// Typed as the public shape; the superadmin's copy (stripAnswers false) also has the answers.
				customScreeningQuestions: (opts.stripAnswers
					? (posting.customScreeningQuestions as CustomQuestion[]).map(toPublicQuestion)
					: posting.customScreeningQuestions) as PublicCustomQuestion[],
				contact: c ? { name: c.name ?? "", position: c.position ?? null, avatarUrl: fileUrl(origin, c.avatarKey) } : null,
			},
			companyName: r.companyName as string,
			companyLogoUrl: fileUrl(origin, r.companyLogo),
		};
	});
}

export type PostingRow = Awaited<ReturnType<typeof loadPostingRows>>[number];

/** The requirements a posting screens applicants by (only languages have their own "Ask this" at apply time, as in the redesign). */
export function screeningRequirementsOf(row: AnyDb) {
	return {
		preferred: (row.screeningPreferred ?? []) as string[],
		minYearsExperience: (row.minYearsExperience as number | null) ?? null,
		minQualificationTier: (row.minQualificationTier as string | null) ?? null,
		drivingLicense: (row.drivingLicense as string | null) ?? null,
		languages: row.askLanguages ? ((row.languages ?? []) as { language: string; dialect?: string | null; level: string }[]) : [],
		workAuthorizations: (row.workAuthorizations ?? []) as string[],
		customQuestions: (row.customScreeningQuestions ?? []) as CustomQuestion[],
	};
}

export type JobseekerMatch = {
	score: number;
	eligible: boolean;
	// "workAuthorization" | "drivingLicense" — the web says why, in the page's language.
	ineligibleReasons: ("workAuthorization" | "drivingLicense")[];
	breakdown: MatchBreakdown;
};

/**
 * The redesign's scoreJobseekerForPosting (lib/jobseeker-match.ts): how well
 * one jobseeker fits one posting — the employer's Top Matches scoring run
 * from the jobseeker's side, on v1's columns (as computeMatchResults does).
 * Null when the user has no jobseeker profile.
 */
export async function scoreJobseekerForPosting(db: AnyDb, userId: string, row: PostingRow): Promise<JobseekerMatch | null> {
	const [profile] = (await db
		.select({
			workEligibility: jobseekerProfile.workEligibility,
			drivingLicense: jobseekerProfile.drivingLicense,
			professionalSkills: jobseekerProfile.professionalSkills,
			softSkills: jobseekerProfile.softSkills,
			otherSkills: jobseekerProfile.otherSkills,
			yearsExperience: jobseekerProfile.yearsExperience,
			preferredIndustry: jobseekerProfile.preferredIndustry,
			workArrangement: jobseekerProfile.workArrangement,
			desiredJobType: jobseekerProfile.desiredJobType,
		})
		.from(jobseekerProfile)
		.where(eq(jobseekerProfile.userId, userId))
		.limit(1)) as AnyDb[];
	if (!profile) return null;
	const [jobRow] = (await db
		.select({ workEligibility: job.work_eligibility, experienceTypeId: job.experienceTypeId })
		.from(job)
		.where(eq(job.id, row.posting.id))
		.limit(1)) as AnyDb[];
	const p = row.posting;
	const requiredWorkAuthorizations = p.workAuthorizations.length
		? p.workAuthorizations
		: acceptedWorkAuthorizations(jobRow?.workEligibility ?? "");
	const reasons: JobseekerMatch["ineligibleReasons"] = [];
	const workCheck = hardFilterCheck({
		requiredWorkAuthorizations,
		candidateWorkAuthorization: profile.workEligibility ?? "",
		requiredDrivingLicense: null,
		candidateDrivingLicense: null,
	});
	if (!workCheck.eligible) reasons.push("workAuthorization");
	const licenseCheck = hardFilterCheck({
		requiredWorkAuthorizations: [],
		candidateWorkAuthorization: "",
		requiredDrivingLicense: p.drivingLicense,
		candidateDrivingLicense: profile.drivingLicense ?? null,
	});
	if (!licenseCheck.eligible) reasons.push("drivingLicense");
	// One combined skills pool, as in the redesign (employers and jobseekers
	// file traits like "Communication" under different buckets).
	const allSkills = [...(profile.professionalSkills ?? []), ...(profile.softSkills ?? []), ...(profile.otherSkills ?? [])];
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
		employmentType: employmentTypeMatchScore(p.employmentType, profile.desiredJobType ?? ""),
	};
	const eligible = reasons.length === 0;
	return { score: eligible ? weightedScore(breakdown) : 0, eligible, ineligibleReasons: reasons, breakdown };
}
