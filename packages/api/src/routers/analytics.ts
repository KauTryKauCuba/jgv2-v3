import { jobseekerProfile, user } from "@jobgiga-app/db/schema/auth";
import { interviews } from "@jobgiga-app/db/schema/interviews";
import { application, applicationStages, job } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { loadApplicantRows } from "../lib/applicants/rows";
import { computeMatchResults, loadEmployerAccess } from "../lib/employer/dashboard";
import { canViewJob } from "../lib/employer/scope";
import { inChunks } from "../lib/jobs/queries";
import { toIso, toPipelineStatus } from "../shared/application-status";
import { EVALUATION_CRITERIA } from "../shared/interview-evaluation";
import { MALAYSIA_STATES } from "../shared/malaysia";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's hr-manager/analytics and hr-manager/score-board, kept to what v3
// has data for (the user's choice):
// - Jobs: the hiring funnel (job.views → applied → shortlisted → interviewed
//   → hired; v3 doesn't count clicks), time to apply, latest applications,
//   the live postings.
// - Interviews: the summary, applied vs scheduled by month, peak interview
//   hours, how fast the company first responds to an applicant.
// - Applicants by state (from where they live).
// - Scoreboard: interviewed candidates ranked by their panel's 5-point
//   scorecards (v1 ranked by its evaluation form).
// Not ported: device mix (v3 doesn't record devices), spend/ROI and
// visibility (no billing yet), v1's Reports tab (hidden in production there).
// Owners and Admins see every job; Hiring managers their own; Panel members
// can't open it. Worked out on each load — nothing new is stored.

const DAY = 24 * 60 * 60 * 1000;
const STAGE_ORDER = ["applied", "screened", "shortlisted", "interview", "interviewed", "evaluation", "evaluated", "offer", "hired"];
const reached = (status: string, stage: string) => STAGE_ORDER.indexOf(status) >= STAGE_ORDER.indexOf(stage);

const APPLY_BUCKETS = [
	{ key: "0-1", max: 1 },
	{ key: "2-3", max: 3 },
	{ key: "4-7", max: 7 },
	{ key: "8-14", max: 14 },
	{ key: "15-30", max: 30 },
	{ key: "30+", max: Number.POSITIVE_INFINITY },
];
const RESPONSE_BUCKETS = [
	{ key: "under1", max: 1 },
	{ key: "1to3", max: 3 },
	{ key: "3to7", max: 7 },
	{ key: "7to14", max: 14 },
	{ key: "over14", max: Number.POSITIVE_INFINITY },
];

const ms = (v: string | null | undefined) => (v ? Date.parse(toIso(v)) : Number.NaN);

/** Malaysia's clock — interviews are shown in MYT. */
const mytHour = (iso: string) => (new Date(iso).getUTCHours() + 8) % 24;
const mytMonth = (t: number) => new Date(t + 8 * 60 * 60 * 1000).toISOString().slice(0, 7);

function stateOf(location: string | null | undefined): string | null {
	if (!location) return null;
	const parts = location.split(",").map((p) => p.trim().toLowerCase());
	for (const part of parts.reverse()) {
		const hit = MALAYSIA_STATES.find((s) => s.toLowerCase() === part || part.endsWith(s.toLowerCase()));
		if (hit) return hit;
	}
	return null;
}

async function requireAnalyticsAccess(context: { db: unknown; session: { user: { id: string } }; activeOrganizationId?: string | null }) {
	const db = context.db as AnyDb;
	const access = await loadEmployerAccess(db, context.session.user.id, context.activeOrganizationId);
	if (!access) throw new ORPCError("NOT_FOUND", { message: "Not found." });
	if (!access.canManage) throw new ORPCError("FORBIDDEN", { message: "Panel members can't open analytics." });
	const jobs = (
		(await db
			.select({
				id: job.id,
				title: job.title,
				status: job.status,
				isActive: job.isActive,
				views: job.views,
				publishedAt: job.publishedAt,
				createdAt: job.createdAt,
				closingDate: job.closingDate,
			})
			.from(job)
			.where(eq(job.organizationId, access.organizationId))) as AnyDb[]
	).filter((j) => canViewJob(access.scope, j.id));
	return { db, access, jobs };
}

export const analyticsRouter = {
	overview: protectedProcedure.input(z.object({ jobId: z.string().optional() })).handler(async ({ input, context }) => {
		const { db, jobs: allJobs } = await requireAnalyticsAccess(context);
		const jobs = input.jobId ? allJobs.filter((j) => j.id === input.jobId) : allJobs;
		const jobIds = jobs.map((j) => j.id as string);
		const jobById = new Map(jobs.map((j) => [j.id as string, j]));

		const apps = (await inChunks(jobIds, (chunk) =>
			db
				.select({
					id: application.id,
					jobId: application.jobId,
					status: application.status,
					dateApplied: application.dateApplied,
					name: jobseekerProfile.fullName,
					accountName: user.name,
					location: jobseekerProfile.location,
				})
				.from(application)
				.innerJoin(user, eq(user.id, application.userId))
				.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, application.userId))
				.where(inArray(application.jobId, chunk)),
		)) as AnyDb[];
		const appIds = apps.map((a) => a.id as string);
		const [stages, ivs] = await Promise.all([
			inChunks(appIds, (chunk) =>
				db
					.select({ applicationId: applicationStages.applicationId, stageName: applicationStages.stageName, createdAt: applicationStages.createdAt })
					.from(applicationStages)
					.where(inArray(applicationStages.applicationId, chunk)),
			) as Promise<AnyDb[]>,
			inChunks(jobIds, (chunk) =>
				db
					.select({
						id: interviews.id,
						applicationId: interviews.applicationId,
						scheduledAt: interviews.scheduledAt,
						createdAt: interviews.createdAt,
						result: interviews.result,
						candidateResponse: interviews.candidateResponse,
					})
					.from(interviews)
					.where(inArray(interviews.jobId, chunk)),
			) as Promise<AnyDb[]>,
		]);

		// Furthest stage each applicant ever reached (a rejection after an
		// interview still counts as interviewed).
		const furthest = new Map<string, string>();
		for (const a of apps) furthest.set(a.id, toPipelineStatus(a.status));
		for (const s of stages) {
			const st = toPipelineStatus(s.stageName);
			const cur = furthest.get(s.applicationId) ?? "applied";
			if (STAGE_ORDER.indexOf(st) > STAGE_ORDER.indexOf(cur)) furthest.set(s.applicationId, st);
		}
		const interviewedApps = new Set(ivs.map((i) => i.applicationId as string));
		const count = (stage: string) => apps.filter((a) => reached(furthest.get(a.id) ?? "applied", stage) || (stage === "interview" && interviewedApps.has(a.id))).length;

		const views = jobs.reduce((sum, j) => sum + Number(j.views ?? 0), 0);
		const applied = apps.length;
		const shortlisted = count("shortlisted");
		const interviewed = count("interview");
		const hired = apps.filter((a) => toPipelineStatus(a.status) === "hired").length;
		const live = jobs.filter((j) => j.status === "published" && j.isActive !== false);

		// Time to apply: days from the job going live to each application.
		const applyDays = apps
			.map((a) => {
				const j = jobById.get(a.jobId);
				const start = ms(j?.publishedAt) || ms(j?.createdAt);
				const at = ms(a.dateApplied);
				// Before the job went live (sample or moved-over data): not a real wait.
				return Number.isNaN(start) || Number.isNaN(at) || at < start ? null : (at - start) / DAY;
			})
			.filter((d): d is number => d !== null);
		const applyTime = {
			averageDays: applyDays.length ? Math.round((applyDays.reduce((a, b) => a + b, 0) / applyDays.length) * 10) / 10 : null,
			buckets: APPLY_BUCKETS.map((b, i) => ({
				key: b.key,
				count: applyDays.filter((d) => d <= b.max && (i === 0 || d > APPLY_BUCKETS[i - 1]!.max)).length,
			})),
		};

		const latest = [...apps]
			.sort((a, b) => ms(b.dateApplied) - ms(a.dateApplied))
			.slice(0, 6)
			.map((a) => ({
				id: a.id as string,
				name: ((a.name as string | null) || (a.accountName as string | null)) ?? "",
				jobTitle: (jobById.get(a.jobId)?.title as string) ?? "",
				appliedAt: toIso(a.dateApplied),
				status: toPipelineStatus(a.status),
			}));

		const postings = live
			.map((j) => ({
				id: j.id as string,
				title: j.title as string,
				views: Number(j.views ?? 0),
				applicants: apps.filter((a) => a.jobId === j.id).length,
				publishedAt: j.publishedAt ? toIso(j.publishedAt) : null,
				closingDate: (j.closingDate as string | null) ?? null,
			}))
			.sort((a, b) => b.applicants - a.applicants);

		// Interviews.
		const interviewSummary = {
			scheduled: ivs.length,
			accepted: ivs.filter((i) => i.candidateResponse === "accepted").length,
			attended: ivs.filter((i) => i.result === "attended" || i.result === "passed" || i.result === "failed").length,
			noShow: ivs.filter((i) => i.result === "no_show").length,
		};
		const now = Date.now();
		const months: string[] = [];
		for (let k = 5; k >= 0; k--) {
			const d = new Date(now + 8 * 60 * 60 * 1000);
			d.setUTCDate(1);
			d.setUTCMonth(d.getUTCMonth() - k);
			months.push(d.toISOString().slice(0, 7));
		}
		const appliedVsScheduled = months.map((m) => ({
			month: m,
			applied: apps.filter((a) => !Number.isNaN(ms(a.dateApplied)) && mytMonth(ms(a.dateApplied)) === m).length,
			scheduled: ivs.filter((i) => !Number.isNaN(ms(i.createdAt)) && mytMonth(ms(i.createdAt)) === m).length,
		}));
		const peakHours = Array.from({ length: 24 }, (_, h) => ({
			hour: h,
			count: ivs.filter((i) => i.scheduledAt && mytHour(toIso(i.scheduledAt)) === h).length,
		}));

		// First response: the applicant's first stage after "received".
		const firstMove = new Map<string, number>();
		for (const s of stages) {
			if (toPipelineStatus(s.stageName) === "applied") continue;
			const t = ms(s.createdAt);
			if (Number.isNaN(t)) continue;
			const cur = firstMove.get(s.applicationId);
			if (cur === undefined || t < cur) firstMove.set(s.applicationId, t);
		}
		const responseDays: number[] = [];
		for (const a of apps) {
			const moved = firstMove.get(a.id);
			const at = ms(a.dateApplied);
			if (moved !== undefined && !Number.isNaN(at)) responseDays.push(Math.max(0, (moved - at) / DAY));
		}
		const responseTime = {
			averageDays: responseDays.length ? Math.round((responseDays.reduce((a, b) => a + b, 0) / responseDays.length) * 10) / 10 : null,
			waiting: apps.filter((a) => !firstMove.has(a.id) && toPipelineStatus(a.status) === "applied").length,
			buckets: RESPONSE_BUCKETS.map((b, i) => ({
				key: b.key,
				count: responseDays.filter((d) => d < b.max && (i === 0 || d >= RESPONSE_BUCKETS[i - 1]!.max)).length,
			})),
		};

		// Where applicants live, by state.
		const byState = new Map<string, number>();
		let unknown = 0;
		for (const a of apps) {
			const s = stateOf(a.location);
			if (s) byState.set(s, (byState.get(s) ?? 0) + 1);
			else unknown++;
		}
		const states = [...byState.entries()].map(([state, n]) => ({ state, count: n })).sort((a, b) => b.count - a.count);
		const regions = { top: states.slice(0, 7), others: states.slice(7).reduce((s, r) => s + r.count, 0) + unknown };

		return {
			jobs: allJobs.map((j) => ({ id: j.id as string, title: j.title as string })),
			summary: { liveJobs: live.length, views, applied, shortlisted, interviewed, hired },
			funnel: { views, applied, shortlisted, interviewed, hired },
			applyTime,
			latest,
			postings,
			interviewSummary,
			appliedVsScheduled,
			peakHours,
			responseTime,
			regions,
		};
	}),

	// v1's Scoreboard: candidates with scorecards in their current round,
	// best average first.
	scoreboard: protectedProcedure.input(z.object({ jobId: z.string().optional() })).handler(async ({ input, context }) => {
		const { db, access, jobs } = await requireAnalyticsAccess(context);
		const [rows, matches] = await Promise.all([
			loadApplicantRows(db, context.origin, access.organizationId, { jobId: input.jobId, scope: access.scope }),
			computeMatchResults(db, context.origin, access.organizationId, access.criteria, access.scope),
		]);
		const matchOf = new Map(matches.map((m) => [m.applicationId, m.score]));
		const candidates = rows
			.filter((r) => r.evaluations.length > 0)
			.map((r) => {
				const averages: Record<string, number> = {};
				for (const c of EVALUATION_CRITERIA) {
					const v = r.evaluation?.scores[c];
					if (typeof v === "number") averages[c] = v;
				}
				const vals = Object.values(averages);
				const panel = r.application.interviewDetails?.interviewerUserIds ?? [];
				return {
					applicationId: r.application.id,
					name: r.applicantName,
					avatarUrl: r.applicantAvatarUrl,
					jobTitle: r.jobPostingTitle,
					status: r.application.status,
					round: r.evaluation?.round ?? null,
					averages,
					overall: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0,
					recommendation: r.evaluation?.recommendation ?? null,
					panelSize: Math.max(panel.length, r.evaluations.length),
					submitted: r.evaluations.length,
					match: matchOf.get(r.application.id) ?? null,
					evaluations: r.evaluations.map((e) => ({
						name: e.evaluatorName ?? "",
						scores: e.scores,
						recommendation: e.recommendation,
						notes: e.notes,
					})),
				};
			})
			.sort((a, b) => b.overall - a.overall || (b.match ?? 0) - (a.match ?? 0));
		return { jobs: jobs.map((j) => ({ id: j.id as string, title: j.title as string })), candidates };
	}),
};
