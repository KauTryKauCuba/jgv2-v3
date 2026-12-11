import { jobseekerProfile, member, organization, organizationBadge } from "@jobgiga-app/db/schema/auth";
import {
	application,
	job,
	JOB_EVENT_TYPE,
	JOB_REPORT_REASONS,
	JOB_STATUS,
	jobEventLog,
	jobReport,
	savedJob,
} from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { loadEmployerAccess } from "../lib/employer/dashboard";
import { canViewJob, loadJobHiringManagers, setJobHiringManagers } from "../lib/employer/scope";
import { protectedProcedure, publicProcedure } from "../index";
import { hasFullAccess, loadCurrentCompany } from "../lib/employer/access";
import {
	benefitStatements,
	jobValuesFrom,
	namesByJob,
	postingFromRow,
	skillStatements,
	uniqueJobSlug,
} from "../lib/jobs/posting";
import { parsePostingBody } from "../lib/jobs/posting-input";
import { liveJobWhere, loadPostingRows, scoreJobseekerForPosting } from "../lib/jobs/public-postings";
import { inChunks, type JobCard, loadEmployerResponsiveness, loadJobCards } from "../lib/jobs/queries";
import { loadSavedJobs } from "../lib/jobs/saved";
import { queueAdminEmail } from "../lib/email/outbox";
import { hasCompanyAccess } from "../lib/employer/has-access";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed
// here, same as the other routers.
type AnyDb = any;

// v1's job router (packages/api/src/routers/job.ts), the parts the
// dashboards use so far, under v1's names. The rest (get, create, update,
// recordView, the admin and analytics calls) comes with Find Job, Post a job
// and Manage Job.

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}

// The signed-in employer's company, for the Manage Job / Post a job calls.
// `manage`: only owners and admins create, change or delete postings.
async function companyFor(
	db: AnyDb,
	userId: string,
	opts: { manage: boolean; message?: string; activeOrganizationId: string | null },
) {
	const company = await loadCurrentCompany(db, userId, opts.activeOrganizationId);
	if (!company) throw new ORPCError("BAD_REQUEST", { message: "Finish your company profile first." });
	if (opts.manage && !hasFullAccess(company.accessLevel)) {
		throw new ORPCError("FORBIDDEN", { message: opts.message ?? "Only an owner or admin can change job postings." });
	}
	return company;
}

// Postings → the redesign's shape, with skills, benefits and applicant counts.
async function toPostings(db: AnyDb, rows: AnyDb[]) {
	const ids = rows.map((r) => r.id as string);
	const [skillNames, benefitNames, counts] = await Promise.all([
		namesByJob(db, ids, "skills"),
		namesByJob(db, ids, "benefits"),
		inChunks(ids, (chunk) =>
			db
				.select({ jobId: application.jobId, n: count() })
				.from(application)
				.where(inArray(application.jobId, chunk))
				.groupBy(application.jobId),
		),
	]);
	const applicants = new Map((counts as { jobId: string; n: number }[]).map((c) => [c.jobId, c.n]));
	return rows.map((r) =>
		postingFromRow(r, {
			skills: skillNames.get(r.id) ?? [],
			benefits: benefitNames.get(r.id) ?? [],
			applicantCount: applicants.get(r.id) ?? 0,
		}),
	);
}

// The contact must be someone active on this company's team.
async function checkContact(db: AnyDb, organizationId: string, contactUserId: string | null | undefined) {
	if (!contactUserId) return contactUserId;
	const [row] = await db
		.select({ id: member.id })
		.from(member)
		.where(and(eq(member.organizationId, organizationId), eq(member.userId, contactUserId), eq(member.status, "active"), hasCompanyAccess()))
		.limit(1);
	return row ? contactUserId : null;
}

// The redesign's hiringManagerIds field: undefined = leave as is, an array
// of team-member ids = set to exactly those (checked in setJobHiringManagers).
function parseHiringManagerIds(value: unknown): string[] | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) bad("Invalid hiring managers.");
	return value as string[];
}

async function hiringManagerIdsOf(db: AnyDb, origin: string, jobId: string) {
	return ((await loadJobHiringManagers(db, origin, [jobId])).get(jobId) ?? []).map((m) => m.teamMemberId);
}

function badge(db: AnyDb, organizationId: string, badgeKey: string) {
	return db.insert(organizationBadge).values({ id: crypto.randomUUID(), organizationId, badgeKey }).onConflictDoNothing();
}

export const jobRouter = {
	// Live jobs, newest first — v1's job.list, without its filters yet (they
	// come with the Find Job page). Each row is what the redesign's job cards
	// show, plus the company's typical reply time.
	list: publicProcedure
		.input(z.object({ limit: z.number().int().min(1).max(100).default(50) }).optional())
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const jobs: JobCard[] = await loadJobCards(
				db,
				// Live jobs — and none from a suspended company.
				liveJobWhere(),
				input?.limit ?? 50,
			);
			const responsiveness = await loadEmployerResponsiveness(
				db,
				jobs.map((j) => j.organizationId),
			);
			return jobs.map((j) => ({ ...j, responsiveness: responsiveness.get(j.organizationId) ?? null }));
		}),

	// The redesign's jobseeker landing list (getPublicActivePostings): every
	// live posting, newest first, in its job_postings shape with the company
	// and the "Posted by" contact. Public, as in the redesign; the screening
	// questions' right answers are left out.
	listPublic: publicProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		return loadPostingRows(db, context.origin, liveJobWhere(), { stripAnswers: true });
	}),

	// The redesign's /jobseeker/jobs/[slug] page data (v1's job.get): one live
	// posting by its slug (or id, for v1's older jobs without one), with the
	// signed-in jobseeker's match, the company's reply speed and whether it's
	// saved. Only live postings have a page.
	get: protectedProcedure.input(z.object({ slug: z.string().min(1).max(200) })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const [row] = await loadPostingRows(db, context.origin, liveJobWhere(or(eq(job.slug, input.slug), eq(job.id, input.slug))), {
			stripAnswers: true,
		});
		if (!row) throw new ORPCError("NOT_FOUND", { message: "This posting isn't available." });
		const [match, responsiveness, [saved]] = await Promise.all([
			scoreJobseekerForPosting(db, userId, row),
			loadEmployerResponsiveness(db, [row.posting.employerProfileId]),
			db
				.select({ id: savedJob.id })
				.from(savedJob)
				.where(and(eq(savedJob.jobId, row.posting.id), eq(savedJob.userId, userId)))
				.limit(1) as Promise<AnyDb[]>,
		]);
		return {
			...row,
			match,
			responsiveness: responsiveness.get(row.posting.employerProfileId) ?? null,
			saved: Boolean(saved),
		};
	}),

	// v1's job.recordView, with the redesign's rule (POST
	// /api/jobseeker/job-postings/[id]/view): only a signed-in jobseeker's
	// views count, once each — v1's job.views goes up on their first view of
	// a live posting, and v1's job_event_log keeps who viewed. Anyone else is
	// a no-op.
	recordView: publicProcedure.input(z.object({ jobId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const userId = context.session?.user.id;
		if (!userId) return { ok: true as const, tracked: false };
		const [profile] = await db
			.select({ id: jobseekerProfile.id })
			.from(jobseekerProfile)
			.where(eq(jobseekerProfile.userId, userId))
			.limit(1);
		if (!profile) return { ok: true as const, tracked: false };
		const [live] = await db.select({ id: job.id }).from(job).where(liveJobWhere(eq(job.id, input.jobId))).limit(1);
		if (!live) return { ok: true as const, tracked: false };
		// One statement, so two tabs opening at once still count once.
		const inserted = (await db.all(sql`
			insert into ${jobEventLog} (id, job_id, event_type, user_id)
			select ${crypto.randomUUID()}, ${input.jobId}, ${JOB_EVENT_TYPE.VIEW}, ${userId}
			where not exists (
				select 1 from ${jobEventLog}
				where job_id = ${input.jobId} and user_id = ${userId} and event_type = ${JOB_EVENT_TYPE.VIEW}
			)
			returning id`)) as unknown[];
		if (inserted.length > 0) {
			await db
				.update(job)
				.set({ views: sql`COALESCE(${job.views}, 0) + 1` })
				.where(eq(job.id, input.jobId));
		}
		return { ok: true as const, tracked: true };
	}),

	// The redesign's POST /api/jobseeker/job-postings/[id]/report: a
	// jobseeker reports a posting for the superadmin Reports queue. One per
	// jobseeker per posting — reporting again replaces the reason. It never
	// flags the posting by itself.
	report: protectedProcedure
		.input(z.object({ jobId: z.string(), reason: z.string(), details: z.string().max(2000).nullish() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const [profile] = await db
				.select({ id: jobseekerProfile.id })
				.from(jobseekerProfile)
				.where(eq(jobseekerProfile.userId, userId))
				.limit(1);
			if (!profile) bad("Finish your profile before reporting a posting.");
			const [posting] = await db.select({ id: job.id }).from(job).where(eq(job.id, input.jobId)).limit(1);
			if (!posting) throw new ORPCError("NOT_FOUND", { message: "This posting no longer exists." });
			if (!(JOB_REPORT_REASONS as readonly string[]).includes(input.reason)) {
				bad("Choose a reason for reporting this posting.");
			}
			const details = input.details?.trim() || null;
			await db
				.insert(jobReport)
				.values({ id: crypto.randomUUID(), jobId: input.jobId, userId, reason: input.reason, details })
				.onConflictDoUpdate({
					target: [jobReport.jobId, jobReport.userId],
					set: { reason: input.reason, details, createdAt: sql`datetime('now')`, updatedAt: sql`datetime('now')` },
				});
			return { ok: true as const };
		}),

	// v1's job.bookmark.* — the redesign's heart button (SaveJobButton).
	bookmark: {
		save: protectedProcedure.input(z.object({ jobId: z.string() })).handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const [jobRow] = await db
				.select({ id: job.id })
				.from(job)
				.where(liveJobWhere(eq(job.id, input.jobId)))
				.limit(1);
			// The redesign's rule: only live postings can be newly saved (not a suspended company's).
			if (!jobRow) {
				throw new ORPCError("NOT_FOUND", { message: "This job isn't available to save." });
			}
			const [existing] = await db
				.select({ id: savedJob.id })
				.from(savedJob)
				.where(and(eq(savedJob.jobId, input.jobId), eq(savedJob.userId, userId)))
				.limit(1);
			// Saving twice is fine: the heart just stays on.
			if (existing) return { saved: true as const };
			await db.insert(savedJob).values({ id: crypto.randomUUID(), jobId: input.jobId, userId });
			return { saved: true as const };
		}),

		unsave: protectedProcedure.input(z.object({ jobId: z.string() })).handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			await db
				.delete(savedJob)
				.where(and(eq(savedJob.jobId, input.jobId), eq(savedJob.userId, context.session.user.id)));
			return { saved: false as const };
		}),

		// The signed-in user's saved jobs, newest first, with what the Saved
		// Jobs page shows (the dashboard only reads jobId). Un-saving works
		// for closed postings too, so they can be cleared from the list.
		listSavedJobs: protectedProcedure.handler(async ({ context }) => {
			return loadSavedJobs(context.db as AnyDb, context.session.user.id);
		}),
	},

	// ── Manage Job / Post a job (the redesign's /api/employer/job-postings) ──

	// v1's job.listOrgJobs: the company's postings, newest first, in the
	// redesign's shape with applicant and view counts.
	listOrgJobs: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const access = await loadEmployerAccess(db, context.session.user.id, context.activeOrganizationId);
		if (!access) return { postings: [] };
		const rows = (await db
			.select()
			.from(job)
			.where(eq(job.organizationId, access.organizationId))
			.orderBy(desc(job.createdAt))) as AnyDb[];
		// A Hiring manager sees the postings they're assigned to (the redesign's scope).
		return { postings: await toPostings(db, rows.filter((r) => canViewJob(access.scope, r.id))) };
	}),

	// v1's job.getForEdit: one posting, for reopening a draft or editing.
	getForEdit: protectedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const company = await companyFor(db, context.session.user.id, { activeOrganizationId: context.activeOrganizationId, manage: false });
		const [row] = await db
			.select()
			.from(job)
			.where(and(eq(job.id, input.id), eq(job.organizationId, company.organizationId)))
			.limit(1);
		if (!row) throw new ORPCError("NOT_FOUND", { message: "Not found." });
		const [posting] = await toPostings(db, [row]);
		return { posting: { ...posting!, hiringManagerIds: await hiringManagerIdsOf(db, context.origin, row.id) } };
	}),

	// v1's job.create: a new posting, saved as a draft or sent for review
	// ("pending" — an admin publishes it, as in v1 and the redesign).
	create: protectedProcedure.input(z.record(z.string(), z.unknown())).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const company = await companyFor(db, userId, { activeOrganizationId: context.activeOrganizationId, manage: true, message: "Only an owner or admin can post jobs." });
		// A company a platform admin suspended can't post (v1's organization.status).
		const [org] = (await db
			.select({ status: organization.status })
			.from(organization)
			.where(eq(organization.id, company.organizationId))
			.limit(1)) as { status: string }[];
		if (org?.status === "suspended") {
			throw new ORPCError("FORBIDDEN", { message: "Your company is suspended, so it can't post jobs. Contact JobGiga support." });
		}
		const parsed = parsePostingBody(input, { mode: "create" });
		if (!parsed.ok) bad(parsed.error);
		const managerIds = parseHiringManagerIds(input.hiringManagerIds);
		const f = parsed.fields;
		f.contactUserId = await checkContact(db, company.organizationId, f.contactUserId);

		const id = crypto.randomUUID();
		const values = await jobValuesFrom(db, f);
		const slug = await uniqueJobSlug(db, company.companyName, f.title as string);
		const [skillsQ, benefitsQ] = await Promise.all([
			skillStatements(db, id, f.skills ?? []),
			benefitStatements(db, id, company.organizationId, f.benefits ?? []),
		]);
		await db.batch([
			db.insert(job).values({
				...values,
				id,
				organizationId: company.organizationId,
				slug,
				createdById: userId,
			}),
			...skillsQ,
			...benefitsQ,
			badge(db, company.organizationId, "first_job_posted"),
			...(f.screeningEnabled ? [badge(db, company.organizationId, "screening_enabled")] : []),
		]);
		if (managerIds) {
			const set = await setJobHiringManagers(db, {
				organizationId: company.organizationId,
				jobId: id,
				jobTitle: f.title as string,
				memberIds: managerIds,
				actorUserId: userId,
			});
			if (!set.ok) bad(set.error);
		}
		const [row] = await db.select().from(job).where(eq(job.id, id)).limit(1);
		// v1's admin alert: a new posting awaiting approval (not a draft).
		if (row?.status === JOB_STATUS.PENDING) {
			await queueAdminEmail(db, "admin_job_pending", { job: row.title, company: company.companyName }, "/superadmin/job-postings");
		}
		const [posting] = await toPostings(db, [row]);
		return { posting: { ...posting!, hiringManagerIds: await hiringManagerIdsOf(db, context.origin, id) } };
	}),

	// v1's job.update: change any fields sent; status can go to draft,
	// pending (resubmit) or closed.
	update: protectedProcedure
		.input(z.object({ id: z.string() }).catchall(z.unknown()))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const company = await companyFor(db, context.session.user.id, { activeOrganizationId: context.activeOrganizationId, manage: true });
			const [existing] = await db
				.select()
				.from(job)
				.where(and(eq(job.id, input.id), eq(job.organizationId, company.organizationId)))
				.limit(1);
			if (!existing) throw new ORPCError("NOT_FOUND", { message: "Not found." });
			// Audit trail: the posting as it was.
			context.audit.set({
				organizationId: company.organizationId,
				oldValues: { title: existing.title, status: existing.status, salaryMin: existing.salaryMin, salaryMax: existing.salaryMax, workArrangement: existing.work_arrangement },
			});
			const { id, hiringManagerIds, ...body } = input;
			const managerIds = parseHiringManagerIds(hiringManagerIds);
			const parsed = parsePostingBody(body, { mode: "update", screeningEnabledBefore: Boolean(existing.screeningEnabled) });
			if (!parsed.ok) bad(parsed.error);
			const f = parsed.fields;
			if (f.contactUserId !== undefined) f.contactUserId = await checkContact(db, company.organizationId, f.contactUserId);

			const values = await jobValuesFrom(db, f);
			const [skillsQ, benefitsQ] = await Promise.all([
				f.skills !== undefined ? skillStatements(db, id, f.skills) : [],
				f.benefits !== undefined ? benefitStatements(db, id, company.organizationId, f.benefits) : [],
			]);
			const screeningOn = f.screeningEnabled ?? Boolean(existing.screeningEnabled);
			await db.batch([
				db.update(job).set(values).where(eq(job.id, id)),
				...skillsQ,
				...benefitsQ,
				...(screeningOn ? [badge(db, company.organizationId, "screening_enabled")] : []),
			]);
			if (managerIds) {
				const set = await setJobHiringManagers(db, {
					organizationId: company.organizationId,
					jobId: id,
					jobTitle: (f.title as string | undefined) ?? (existing.title as string),
					memberIds: managerIds,
					actorUserId: context.session.user.id,
				});
				if (!set.ok) bad(set.error);
			}
			const [row] = await db.select().from(job).where(eq(job.id, id)).limit(1);
			// v1's admin alerts: sent for review, or a live posting edited back into review.
			if (row?.status === JOB_STATUS.PENDING && existing.status !== JOB_STATUS.PENDING) {
				await queueAdminEmail(
					db,
					existing.status === JOB_STATUS.PUBLISHED ? "admin_job_edited" : "admin_job_pending",
					{ job: row.title, company: company.companyName },
					"/superadmin/job-postings",
				);
			}
			const [posting] = await toPostings(db, [row]);
			return { posting: { ...posting!, hiringManagerIds: await hiringManagerIdsOf(db, context.origin, id) } };
		}),

	// v1's job.delete: removes the posting (its applications go with it).
	delete: protectedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const company = await companyFor(db, context.session.user.id, { activeOrganizationId: context.activeOrganizationId, manage: true });
		const [gone] = (await db
			.select({ title: job.title, status: job.status })
			.from(job)
			.where(and(eq(job.id, input.id), eq(job.organizationId, company.organizationId)))
			.limit(1)) as AnyDb[];
		context.audit.set({ organizationId: company.organizationId, oldValues: gone ?? null });
		await db.delete(job).where(and(eq(job.id, input.id), eq(job.organizationId, company.organizationId)));
		return { ok: true as const };
	}),
};
