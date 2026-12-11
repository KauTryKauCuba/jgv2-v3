import { aiUsage } from "@jobgiga-app/db/schema/ai-usage";
import {
	accountDeletionRequests,
	jobseekerProfile,
	member,
	organization,
	organizationAddress,
	user,
	session,
} from "@jobgiga-app/db/schema/auth";
import { application, job, JOB_STATUS, jobReport, savedJob } from "@jobgiga-app/db/schema/jobs";
import { coverLetters } from "@jobgiga-app/db/schema/jobseeker-tools";
import { videoPitches } from "@jobgiga-app/db/schema/video-interviews";
import { notifications } from "@jobgiga-app/db/schema/notifications";
import { ORPCError } from "@orpc/server";
import { and, asc, count, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { decryptIcNumber } from "../lib/jobseeker/ic-number";
import { auditLogs } from "@jobgiga-app/db/schema/audit";
import { AUDITED_ACTION_KEYS } from "../lib/audit/actions";
import { adminProcedure } from "../index";
import { reviewAccountDeletionRequest } from "../lib/account/deletion";
import { estimateCostUsd } from "../lib/ai/cost";
import { loadCompanyLimitInfo, loadCompanyLimitInfoFor, MAX_COMPANY_LIMIT } from "../lib/employer/memberships";
import { namesByJob, postingFromRow } from "../lib/jobs/posting";
import { loadPostingRows } from "../lib/jobs/public-postings";
import {
	endOfMalaysiaDay,
	expiryAfter,
	getJobDays,
	jobExpiresAt,
	MAX_JOB_DAYS,
	MIN_JOB_DAYS,
	setJobDays,
} from "../lib/jobs/expiry";
import { inChunks, loadEmployerResponsiveness } from "../lib/jobs/queries";
import { fileUrl } from "../lib/uploads";
import { mediaUrl } from "../lib/video-interviews/video-pitch";
import {
	createTheme,
	deleteTheme,
	listThemes,
	removeThemeBannerImage,
	setThemeActive,
	setThemeBannerImage,
	THEME_BANNER_IMAGE_MAX_BYTES,
	updateTheme,
} from "../lib/site/themes";
import { findPreset, parseThemeInput, THEME_AUDIENCES } from "../shared/site-themes";
import { getMatchMap, getPostingMatchDetail, getSeekerMatchDetail } from "../lib/superadmin/match-map";
import {
	getWelcomeImages,
	resetWelcomeImage,
	setWelcomeImage,
	WELCOME_IMAGE_MAX_BYTES,
	WELCOME_ROLES,
} from "../lib/site/welcome-images";
import { toIso, toPipelineStatus, toPostingStatus, v1StatusesFor } from "../shared/application-status";
import { accountAudiences, companyOwnerUserIds, jobNotificationRecipients, notify } from "../lib/notifications/notify";
import { sendJobAlertsForPosting } from "../lib/notifications/job-alerts";
import { hasCompanyAccess } from "../lib/employer/has-access";
import { adminReferralProcedures } from "./referrals-admin";
import { adminPromoProcedures } from "./promo-grants";
import { adminPushProcedures } from "./push-notification";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed
// here, same as the other routers.
type AnyDb = any;

// The redesign's superadmin panel (app/superadmin/*, api/superadmin/*) on
// v1's tables, for v1's platform admins (user.role = "admin" — v1's
// adminProcedure). v1's own admin calls for the same jobs are
// job.listAllPendingJobs / job.adminUpdateJobStatus; these return the
// redesign's shapes instead, which its pages are built on.

const DAY = 24 * 60 * 60 * 1000;
// SQLite's datetime('now') format, for comparing with v1's text timestamps.
const sqliteTime = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 19);

async function countOf(query: Promise<{ value: number }[]>) {
	return (await query)[0]?.value ?? 0;
}

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}

// Postings with the company and the "Posted by" contact, in the redesign's
// getJobPostingsByStatus row shape: { posting, companyName, companyLogoUrl }.
async function postingRows(db: AnyDb, origin: string, v1Status: string) {
	return loadPostingRows(db, origin, eq(job.status, v1Status), { stripAnswers: false });
}

// The redesign's getJobPostingReports: every jobseeker report, one row per
// report, newest first (the page groups them by posting), from v3's
// job_report table. The reporter's name is their jobseeker profile's, else
// the account's.
async function reportRows(db: AnyDb) {
	const rows = (await db
		.select({
			id: jobReport.id,
			reason: jobReport.reason,
			details: jobReport.details,
			createdAt: jobReport.createdAt,
			postingId: job.id,
			postingTitle: job.title,
			postingStatus: job.status,
			companyName: organization.displayName,
			fullName: jobseekerProfile.fullName,
			accountName: user.name,
		})
		.from(jobReport)
		.innerJoin(job, eq(job.id, jobReport.jobId))
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.innerJoin(user, eq(user.id, jobReport.userId))
		.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, jobReport.userId))
		.orderBy(desc(jobReport.createdAt))) as AnyDb[];
	return rows.map((r) => ({
		report: { id: r.id as string, reason: r.reason as string, details: (r.details as string | null) ?? null, createdAt: toIso(r.createdAt) },
		postingId: r.postingId as string,
		postingTitle: r.postingTitle as string,
		postingStatus: toPostingStatus(r.postingStatus),
		companyName: r.companyName as string,
		reporterName: ((r.fullName as string | null) || (r.accountName as string | null)) ?? "",
	}));
}

function isOwner(context: { session: { user: { email: string } }; superadminOwnerEmails: string[] }) {
	return context.superadminOwnerEmails.includes(context.session.user.email.toLowerCase());
}

type AdminEntry = {
	/** The account's id, or null for an owner email nobody has signed up with yet. */
	userId: string | null;
	email: string;
	kind: "owner" | "admin";
	account: { name: string; avatarUrl: string | null } | null;
	/** An owner whose account isn't role "admin" yet can't open the panel. */
	hasAdminRole: boolean;
};

/** The redesign's listSuperadmins: owners first (in SUPERADMIN_EMAILS order), then admins by name. */
async function loadAdmins(db: AnyDb, origin: string, ownerEmails: string[]): Promise<AdminEntry[]> {
	const adminRows = (await db
		.select({ id: user.id, email: user.email, name: user.name, image: user.image, role: user.role })
		.from(user)
		.where(eq(user.role, "admin"))) as AnyDb[];
	const ownerRows = ownerEmails.length
		? ((await db
				.select({ id: user.id, email: user.email, name: user.name, image: user.image, role: user.role })
				.from(user)
				.where(inArray(sql`lower(${user.email})`, ownerEmails))) as AnyDb[])
		: [];
	const entry = (row: AnyDb, kind: "owner" | "admin"): AdminEntry => ({
		userId: row.id,
		email: (row.email as string).toLowerCase(),
		kind,
		account: { name: (row.name as string) || "", avatarUrl: fileUrl(origin, row.image) },
		hasAdminRole: row.role === "admin",
	});
	const owners = ownerEmails.map((email) => {
		const row = ownerRows.find((r) => (r.email as string).toLowerCase() === email);
		return row ? entry(row, "owner") : { userId: null, email, kind: "owner" as const, account: null, hasAdminRole: false };
	});
	const admins = adminRows
		.filter((r) => !ownerEmails.includes((r.email as string).toLowerCase()))
		.map((r) => entry(r, "admin"))
		.sort((a, b) => (a.account?.name || a.email).localeCompare(b.account?.name || b.email));
	return [...owners, ...admins];
}

export const adminRouter = {
	// v1's referral calls (referrals-admin.ts).
	...adminReferralProcedures,
	...adminPromoProcedures,
	...adminPushProcedures,
	// The redesign's /superadmin/dashboard: the review queue and how the
	// platform is being used. (Notifications aren't in v3 yet, so their
	// tile isn't either.)
	dashboard: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const now = Date.now();
		const weekAgo = sqliteTime(now - 7 * DAY);
		const threeDaysAgo = sqliteTime(now - 3 * DAY);
		const monthAgo = sqliteTime(now - 30 * DAY);
		const jobsWith = (status: string) => countOf(db.select({ value: count() }).from(job).where(eq(job.status, status)));
		const appsWith = (statuses: string[], extra?: ReturnType<typeof gt>) =>
			countOf(
				db
					.select({ value: count() })
					.from(application)
					.where(extra ? and(inArray(application.status, statuses), extra) : inArray(application.status, statuses)),
			);
		const [
			pending,
			active,
			flagged,
			rejected,
			employers,
			jobseekers,
			applications,
			applicationsThisWeek,
			interviews,
			hires,
			waitingLong,
			savedJobs,
			usageRows,
			deletionRequests,
			pendingIc,
		] = await Promise.all([
			jobsWith(JOB_STATUS.PENDING),
			jobsWith(JOB_STATUS.PUBLISHED),
			jobsWith(JOB_STATUS.FLAGGED),
			jobsWith(JOB_STATUS.REJECTED),
			countOf(db.select({ value: count() }).from(organization)),
			countOf(db.select({ value: count() }).from(jobseekerProfile)),
			countOf(db.select({ value: count() }).from(application)),
			countOf(db.select({ value: count() }).from(application).where(gt(application.dateApplied, weekAgo))),
			appsWith(v1StatusesFor("interview")),
			appsWith(v1StatusesFor("hired")),
			appsWith(v1StatusesFor("applied"), lt(application.dateApplied, threeDaysAgo)),
			countOf(db.select({ value: count() }).from(savedJob)),
			db
				.select({
					provider: aiUsage.provider,
					rows: sql<number>`count(*)`,
					promptTokens: sql<number>`coalesce(sum(${aiUsage.promptTokens}), 0)`,
					completionTokens: sql<number>`coalesce(sum(${aiUsage.completionTokens}), 0)`,
					callCount: sql<number>`coalesce(sum(${aiUsage.callCount}), 0)`,
					cachedTokens: sql<number>`coalesce(sum(${aiUsage.cachedTokens}), 0)`,
					actualCostUsd: sql<number | null>`sum(${aiUsage.actualCostUsd})`,
				})
				.from(aiUsage)
				.where(gt(aiUsage.createdAt, monthAgo))
				.groupBy(aiUsage.provider) as Promise<AnyDb[]>,
			countOf(
				db
					.select({ value: count() })
					.from(accountDeletionRequests)
					.where(
						and(eq(accountDeletionRequests.status, "pending"), eq(accountDeletionRequests.requiredApproverRole, "superadmin")),
					),
			),
			// v1's admin "Pending → IC": jobseekers waiting for IC verification.
			countOf(db.select({ value: count() }).from(jobseekerProfile).where(eq(jobseekerProfile.verificationStatus, "pending"))),
		]);
		// The redesign's "Cover letters written" tile (cover_letters, all time).
		const coverLetterCount = await countOf(db.select({ value: count() }).from(coverLetters));
		// The redesign's "Video pitches" tile (video_pitches, all time).
		const videoPitchCount = await countOf(db.select({ value: count() }).from(videoPitches));
		// The redesign's "Notifications sent this week" tile (the bell's messages).
		const notificationsThisWeek = await countOf(
			db.select({ value: count() }).from(notifications).where(gt(notifications.createdAt, weekAgo)),
		);
		const aiCostUsd = usageRows.reduce((sum, r) => {
			if (!r.provider || r.provider === "none" || r.provider === "stub") return sum;
			const calls = r.provider === "perplexity" ? r.callCount : r.rows;
			return sum + (r.actualCostUsd ?? estimateCostUsd(r.provider, r.promptTokens, r.completionTokens, calls, r.cachedTokens) ?? 0);
		}, 0);
		return {
			pending,
			active,
			flagged,
			rejected,
			employers,
			jobseekers,
			applications,
			applicationsThisWeek,
			interviews,
			hires,
			waitingLong,
			savedJobs,
			coverLetters: coverLetterCount,
			videoPitches: videoPitchCount,
			notificationsThisWeek,
			aiCostUsd,
			deletionRequests,
			pendingIc,
		};
	}),

	// The redesign's /superadmin/job-postings data: pending, active and
	// flagged postings, and the jobseekers' reports — plus v1's expired jobs
	// and how many days a newly approved job stays live.
	listJobPostings: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const [pending, active, flagged, expired, reports, jobDays] = await Promise.all([
			postingRows(db, context.origin, JOB_STATUS.PENDING),
			postingRows(db, context.origin, JOB_STATUS.PUBLISHED),
			postingRows(db, context.origin, JOB_STATUS.FLAGGED),
			postingRows(db, context.origin, JOB_STATUS.EXPIRED),
			reportRows(db),
			getJobDays(db),
		]);
		return { pending, active, flagged, expired, reports, jobDays };
	}),

	// v1's plan visibility_days, as one setting: how long a job stays live
	// after it's approved. Jobs already live keep their date.
	setJobDays: adminProcedure.input(z.object({ days: z.number() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		if (!(Number.isInteger(input.days) && input.days >= MIN_JOB_DAYS && input.days <= MAX_JOB_DAYS)) {
			bad(`Enter a whole number of days from ${MIN_JOB_DAYS} to ${MAX_JOB_DAYS}.`);
		}
		context.audit.set({ oldValues: { days: await getJobDays(db) } });
		await setJobDays(db, input.days);
		return { jobDays: input.days };
	}),

	// One job's closing date (v1's closing_date / validity), to extend or
	// shorten it: it closes at the end of that day, Malaysia time. Giving an
	// expired job a later date puts it back on the site.
	setJobExpiry: adminProcedure
		.input(z.object({ id: z.string(), date: z.string() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const [existing] = (await db
				.select({
					status: job.status,
					title: job.title,
					slug: job.slug,
					organizationId: job.organizationId,
					closingDate: job.closingDate,
					validity: job.validity,
				})
				.from(job)
				.where(eq(job.id, input.id))
				.limit(1)) as AnyDb[];
			if (!existing) throw new ORPCError("NOT_FOUND", { message: "Not found." });
			context.audit.set({ oldValues: { status: existing.status, expiresAt: jobExpiresAt(existing.closingDate, existing.validity) } });
			const allowed: string[] = [JOB_STATUS.PUBLISHED, JOB_STATUS.FLAGGED, JOB_STATUS.EXPIRED];
			if (!allowed.includes(existing.status)) bad("Only live, flagged or expired postings have a closing date.");
			const at = endOfMalaysiaDay(input.date);
			if (!at) bad("Choose a date.");
			const now = new Date();
			if (at <= now.toISOString()) bad("Choose today or a later date.");
			if (at > expiryAfter(now, MAX_JOB_DAYS + 1)) bad(`Choose a date within ${MAX_JOB_DAYS} days.`);
			const reopened = existing.status === JOB_STATUS.EXPIRED;
			await db
				.update(job)
				.set({ closingDate: at, validity: at, ...(reopened ? { status: JOB_STATUS.PUBLISHED } : {}) })
				.where(eq(job.id, input.id));
			// The company hears its job is live again.
			if (reopened) {
				await notify(db, await jobNotificationRecipients(db, existing.organizationId, input.id), "employer", {
					type: "job_approved",
					params: { job: existing.title },
					link: existing.slug ? `/employer/jobs/${existing.slug}` : "/employer/jobs",
					jobId: input.id,
				});
			}
			const [row] = await db.select().from(job).where(eq(job.id, input.id)).limit(1);
			const [skills, benefits] = await Promise.all([namesByJob(db, [input.id], "skills"), namesByJob(db, [input.id], "benefits")]);
			return { posting: postingFromRow(row, { skills: skills.get(input.id) ?? [], benefits: benefits.get(input.id) ?? [] }) };
		}),

	// The redesign's PATCH /api/superadmin/job-postings/:id — approve or
	// reject a pending posting, flag an active one. Approving publishes it
	// (v1's status "published", with published_at).
	updateJobPosting: adminProcedure
		.input(z.object({ id: z.string(), action: z.string(), reason: z.string().nullish() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const [existing] = await db.select({ status: job.status, title: job.title }).from(job).where(eq(job.id, input.id)).limit(1);
			context.audit.set({ oldValues: existing ?? null });
			if (!existing) throw new ORPCError("NOT_FOUND", { message: "Not found." });
			const reason = input.reason?.trim() ?? "";
			const now = sqliteTime(Date.now());
			if (input.action === "approve" || input.action === "reject") {
				if (existing.status !== JOB_STATUS.PENDING) bad("This posting isn't awaiting review.");
			} else if (input.action === "flag") {
				if (existing.status !== JOB_STATUS.PUBLISHED) bad("Only active postings can be flagged.");
			}
			let set: Record<string, unknown>;
			if (input.action === "approve") {
				set = { status: JOB_STATUS.PUBLISHED, isActive: true, publishedAt: now, rejectionReason: null, flagReason: null, flaggedAt: null };
				// v1: live for the plan's visibility days from publishing (v3: the
				// superadmin's default). An edit sent back for review keeps a date still ahead.
				const [dates] = (await db
					.select({ closingDate: job.closingDate, validity: job.validity })
					.from(job)
					.where(eq(job.id, input.id))
					.limit(1)) as AnyDb[];
				const current = jobExpiresAt(dates?.closingDate, dates?.validity);
				if (!current || current <= new Date().toISOString()) {
					const at = expiryAfter(new Date(), await getJobDays(db));
					set.closingDate = at;
					set.validity = at;
				}
			} else if (input.action === "reject") {
				if (!reason) bad("Give a reason for rejecting this posting.");
				set = { status: JOB_STATUS.REJECTED, rejectionReason: reason, flagReason: null, flaggedAt: null };
			} else if (input.action === "flag") {
				if (!reason) bad("Give a reason for flagging this posting.");
				set = { status: JOB_STATUS.FLAGGED, flagReason: reason, flaggedAt: now, rejectionReason: null };
			} else if (input.action === "dismiss_reports") {
				// Reviewed and not worth flagging: the reports go, the posting stays as it is.
				await db.delete(jobReport).where(eq(jobReport.jobId, input.id));
				return { ok: true as const };
			} else {
				bad("Invalid action.");
			}
			await db.batch([
				db.update(job).set(set).where(eq(job.id, input.id)),
				// A flag resolves whatever reports led to it, so they leave the Reports queue.
				...(input.action === "flag" ? [db.delete(jobReport).where(eq(jobReport.jobId, input.id))] : []),
			]);
			// The redesign's job alerts go out when a posting goes live.
			if (input.action === "approve") await sendJobAlertsForPosting(db, context.origin, input.id);
			// v1's job-posting-status email: the company hears it was approved or rejected.
			if (input.action === "approve" || input.action === "reject") {
				const [posted] = (await db
					.select({ organizationId: job.organizationId, slug: job.slug })
					.from(job)
					.where(eq(job.id, input.id))
					.limit(1)) as { organizationId: string; slug: string | null }[];
				if (posted) {
					await notify(db, await jobNotificationRecipients(db, posted.organizationId, input.id), "employer", {
						type: input.action === "approve" ? "job_approved" : "job_rejected",
						params: input.action === "approve" ? { job: existing.title } : { job: existing.title, reason },
						// A rejected posting has no live page yet, so it opens Manage jobs.
						link: input.action === "approve" && posted.slug ? `/employer/jobs/${posted.slug}` : "/employer/jobs",
						jobId: input.id,
					});
				}
			}
			const [row] = await db.select().from(job).where(eq(job.id, input.id)).limit(1);
			const [skills, benefits] = await Promise.all([namesByJob(db, [input.id], "skills"), namesByJob(db, [input.id], "benefits")]);
			return { posting: postingFromRow(row, { skills: skills.get(input.id) ?? [], benefits: benefits.get(input.id) ?? [] }) };
		}),

	// The redesign's getEmployersForSuperadmin: every company with its owner,
	// SSM review state, postings, applications and reply speed.
	// The redesign's PATCH /api/superadmin/users/[id]/company-limit: how many
	// companies one account may register — a whole number, or null for the
	// default. Lowering it below what they have deletes nothing; they just
	// can't add more until they're under it.
	setCompanyLimit: adminProcedure
		.input(z.object({ userId: z.string(), limit: z.number().nullable() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const { limit } = input;
			if (limit !== null && !(Number.isInteger(limit) && limit >= 1 && limit <= MAX_COMPANY_LIMIT)) {
				throw new ORPCError("BAD_REQUEST", { message: `Enter a whole number from 1 to ${MAX_COMPANY_LIMIT}.` });
			}
			const [updated] = (await db
				.update(user)
				.set({ companyLimit: limit })
				.where(eq(user.id, input.userId))
				.returning({ id: user.id })) as { id: string }[];
			if (!updated) throw new ORPCError("NOT_FOUND", { message: "Not found." });
			return { companyLimit: await loadCompanyLimitInfo(db, input.userId) };
		}),

	listEmployers: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const threeDaysAgo = sqliteTime(Date.now() - 3 * DAY);
		const companies = (await db
			.select({
				id: organization.id,
				userId: organization.createdByUserId,
				companyName: organization.displayName,
				logoKey: organization.companyLogo,
				ownerEmail: user.email,
				industry: organization.industry,
				ssmNumber: organization.ssmNumber,
				ssmDocumentKey: organization.ssmDocumentKey,
				ssmVerificationStatus: organization.ssmVerificationStatus,
				ssmVerifiedAt: organization.ssmVerifiedAt,
				ssmRejectionReason: organization.ssmRejectionReason,
				status: organization.status,
				createdAt: organization.createdAt,
			})
			.from(organization)
			.leftJoin(user, eq(user.id, organization.createdByUserId))
			.orderBy(desc(organization.createdAt))) as AnyDb[];
		const ids = companies.map((c) => c.id as string);
		const [owners, addresses, postingCounts, applicationStats, responsiveness] = await Promise.all([
			// The registrant's "About you" (their membership row).
			inChunks(ids, (chunk) =>
				db
					.select({ organizationId: member.organizationId, userId: member.userId, name: member.name, email: member.email })
					.from(member)
					.where(and(inArray(member.organizationId, chunk), eq(member.accessLevel, "owner"))),
			) as Promise<AnyDb[]>,
			inChunks(ids, (chunk) =>
				db
					.select({ organizationId: organizationAddress.organizationId, city: organizationAddress.city, state: organizationAddress.state })
					.from(organizationAddress)
					.where(inArray(organizationAddress.organizationId, chunk))
					.orderBy(asc(organizationAddress.sortOrder)),
			) as Promise<AnyDb[]>,
			db.select({ organizationId: job.organizationId, value: count() }).from(job).groupBy(job.organizationId) as Promise<AnyDb[]>,
			db
				.select({
					organizationId: job.organizationId,
					applications: count(),
					waitingLong: sql<number>`sum(case when ${inArray(application.status, v1StatusesFor("applied"))} and ${application.dateApplied} < ${threeDaysAgo} then 1 else 0 end)`,
				})
				.from(application)
				.innerJoin(job, eq(job.id, application.jobId))
				.groupBy(job.organizationId) as Promise<AnyDb[]>,
			loadEmployerResponsiveness(db, ids),
		]);
		const limits = await loadCompanyLimitInfoFor(
			db,
			companies.map((c) => c.userId as string | null).filter((id): id is string => !!id),
		);
		return companies.map((c) => {
			const owner = owners.find((o) => o.organizationId === c.id && (!c.userId || o.userId === c.userId));
			const address = addresses.find((a) => a.organizationId === c.id);
			const stats = applicationStats.find((s) => s.organizationId === c.id);
			return {
				id: c.id as string,
				userId: (c.userId as string | null) ?? owner?.userId ?? null,
				companyName: c.companyName as string,
				logoUrl: fileUrl(context.origin, c.logoKey),
				contactName: (owner?.name as string | null) ?? "",
				contactEmail: (owner?.email as string | null) ?? "",
				email: (c.ownerEmail as string | null) ?? (owner?.email as string | null) ?? "",
				industry: (c.industry as string | null) ?? null,
				ssmNumber: (c.ssmNumber as string | null) ?? "",
				// Private files: the file route lets admins open them.
				ssmDocumentUrl: fileUrl(context.origin, c.ssmDocumentKey),
				ssmVerificationStatus: c.ssmVerificationStatus as string,
				ssmVerifiedAt: c.ssmVerifiedAt ? toIso(c.ssmVerifiedAt) : null,
				ssmRejectionReason: c.ssmRejectionReason ?? null,
				// v1's organization.status — v3 only uses "suspended" (everything else is active).
				suspended: c.status === "suspended",
				location: address ? `${address.city}, ${address.state}` : null,
				createdAt: toIso(c.createdAt),
				// The registrant's company limit ("Owner has 2 of 5 companies").
				ownerCompanyLimit: c.userId ? (limits.get(c.userId as string) ?? null) : null,
				jobPostingCount: postingCounts.find((p) => p.organizationId === c.id)?.value ?? 0,
				applicationCount: stats?.applications ?? 0,
				waitingLong: Number(stats?.waitingLong ?? 0),
				responsiveness: responsiveness.get(c.id) ?? null,
			};
		});
	}),

	// The redesign's PATCH /api/superadmin/employers/:id/ssm — verify or
	// reject a company's SSM document. (The redesign also notifies the
	// employer; v3 has no notifications yet.)
	updateEmployerSsm: adminProcedure
		.input(z.object({ id: z.string(), action: z.string(), reason: z.string().nullish() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const [existing] = await db
				.select({
					ssmDocumentKey: organization.ssmDocumentKey,
					companyName: organization.displayName,
					ssmStatus: organization.ssmVerificationStatus,
				})
				.from(organization)
				.where(eq(organization.id, input.id))
				.limit(1);
			if (!existing) throw new ORPCError("NOT_FOUND", { message: "Not found." });
			context.audit.set({ organizationId: input.id, oldValues: { company: existing.companyName, ssmStatus: existing.ssmStatus } });
			if (!existing.ssmDocumentKey) bad("This company hasn't uploaded an SSM document.");
			const now = sqliteTime(Date.now());
			if (input.action === "verify") {
				await db
					.update(organization)
					.set({ ssmVerificationStatus: "verified", ssmVerifiedAt: now, ssmRejectionReason: null, updatedAt: now })
					.where(eq(organization.id, input.id));
				await notify(db, await companyOwnerUserIds(db, input.id), "employer", {
					type: "ssm_verified",
					params: { company: existing.companyName },
					link: "/employer/company",
				});
				return { ok: true as const };
			}
			if (input.action === "reject") {
				const reason = input.reason?.trim();
				if (!reason) bad("Give a reason for rejecting this document.");
				await db
					.update(organization)
					.set({ ssmVerificationStatus: "rejected", ssmVerifiedAt: null, ssmRejectionReason: reason, updatedAt: now })
					.where(eq(organization.id, input.id));
				await notify(db, await companyOwnerUserIds(db, input.id), "employer", {
					type: "ssm_rejected",
					params: { reason: reason as string },
					link: "/employer/company",
				});
				return { ok: true as const };
			}
			bad("Invalid action.");
		}),

	// v1's admin.listAccountDeletionRequests: requests only a platform admin
	// can approve (an hr manager's — in v3, whoever registered the company).
	listAccountDeletionRequests: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const rows = (await db
			.select({
				id: accountDeletionRequests.id,
				userId: accountDeletionRequests.userId,
				organizationId: accountDeletionRequests.organizationId,
				requesterMemberRole: accountDeletionRequests.requesterMemberRole,
				reason: accountDeletionRequests.reason,
				createdAt: accountDeletionRequests.createdAt,
				requesterName: user.name,
				requesterEmail: user.email,
				organizationName: organization.displayName,
			})
			.from(accountDeletionRequests)
			.innerJoin(user, eq(accountDeletionRequests.userId, user.id))
			.leftJoin(organization, eq(accountDeletionRequests.organizationId, organization.id))
			.where(and(eq(accountDeletionRequests.status, "pending"), eq(accountDeletionRequests.requiredApproverRole, "superadmin")))
			.orderBy(desc(accountDeletionRequests.createdAt))) as AnyDb[];
		// The employer's own name is on their membership ("About you").
		const userIds = rows.map((r) => r.userId as string);
		const names = (await inChunks(userIds, (chunk) =>
			db.select({ userId: member.userId, name: member.name }).from(member).where(inArray(member.userId, chunk)),
		)) as { userId: string; name: string | null }[];
		const nameOf = new Map(names.filter((n) => n.name).map((n) => [n.userId, n.name as string]));
		return rows.map((r) => ({
			id: r.id as string,
			requesterName: nameOf.get(r.userId) ?? ((r.requesterName as string | null) || null),
			requesterEmail: r.requesterEmail as string,
			requesterMemberRole: (r.requesterMemberRole as string | null) ?? null,
			organizationName: (r.organizationName as string | null) ?? null,
			reason: (r.reason as string | null) ?? null,
			createdAt: toIso(r.createdAt as string),
		}));
	}),

	// v1's admin.reviewAccountDeletion: approve deletes the account (soft),
	// reject keeps it and records the reason.
	reviewAccountDeletion: adminProcedure
		.input(
			z.object({
				requestId: z.string(),
				action: z.enum(["approve", "reject"]),
				rejectionReason: z.string().max(500).optional(),
			}),
		)
		.handler(async ({ context, input }) =>
			reviewAccountDeletionRequest(context.db as AnyDb, {
				requestId: input.requestId,
				reviewerUserId: context.session.user.id,
				action: input.action,
				rejectionReason: input.rejectionReason,
				isSuperAdmin: true,
			}),
		),
	// The redesign's getJobseekersForSuperadmin (lib/superadmin-accounts.ts)
	// on v1's tables: every jobseeker profile, newest first, with how many
	// applications, saved jobs and cover letters each has, and their video
	// pitch (watching it here is never recorded as a view).
	listJobseekers: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const [rows, applicationCounts, savedCounts, coverLetterCounts, pitches] = await Promise.all([
			db
				.select({
					id: jobseekerProfile.id,
					userId: user.id,
					fullName: jobseekerProfile.fullName,
					accountName: user.name,
					avatarKey: jobseekerProfile.avatarKey,
					accountImage: user.image,
					email: user.email,
					phone: jobseekerProfile.mobileNumber,
					location: jobseekerProfile.location,
					targetRole: jobseekerProfile.jobTitle,
					jobAlertsEnabled: jobseekerProfile.jobAlertsEnabled,
					verificationStatus: jobseekerProfile.verificationStatus,
					icSubmittedAt: jobseekerProfile.icConsentAt,
					createdAt: jobseekerProfile.createdAt,
				})
				.from(jobseekerProfile)
				.innerJoin(user, eq(jobseekerProfile.userId, user.id))
				.orderBy(desc(jobseekerProfile.createdAt)),
			// v1 keys applications and saved jobs by user, not profile.
			db.select({ userId: application.userId, value: count() }).from(application).groupBy(application.userId),
			db.select({ userId: savedJob.userId, value: count() }).from(savedJob).groupBy(savedJob.userId),
			db
				.select({ profileId: coverLetters.jobseekerProfileId, value: count() })
				.from(coverLetters)
				.groupBy(coverLetters.jobseekerProfileId),
			db
				.select({
					profileId: videoPitches.jobseekerProfileId,
					id: videoPitches.id,
					mediaKey: videoPitches.mediaKey,
					durationSeconds: videoPitches.durationSeconds,
					visible: videoPitches.visible,
					intro: videoPitches.intro,
					updatedAt: videoPitches.updatedAt,
				})
				.from(videoPitches),
		]);
		const byKey = (list: { value: number }[], key: string) =>
			new Map(list.map((r) => [(r as Record<string, unknown>)[key] as string, Number(r.value)]));
		const applicationsByUser = byKey(applicationCounts, "userId");
		const savedByUser = byKey(savedCounts, "userId");
		const coverLettersByProfile = byKey(coverLetterCounts, "profileId");
		const pitchByProfile = new Map(
			(pitches as AnyDb[]).map((p) => {
				const updatedAt = toIso(p.updatedAt);
				return [
					p.profileId as string,
					{
						id: p.id as string,
						durationSeconds: p.durationSeconds as number,
						visible: Boolean(p.visible),
						intro: (p.intro as string | null) ?? null,
						updatedAt,
						videoUrl: `${mediaUrl(context.origin, p.mediaKey)}?v=${encodeURIComponent(updatedAt)}`,
					},
				];
			}),
		);
		return (rows as AnyDb[]).map((r) => ({
			id: r.id as string,
			fullName: ((r.fullName as string) || (r.accountName as string) || "") as string,
			avatarUrl: fileUrl(context.origin, r.avatarKey) ?? (r.accountImage as string | null) ?? null,
			email: r.email as string,
			phone: (r.phone as string | null) || null,
			location: (r.location as string) ?? "",
			targetRole: (r.targetRole as string | null) ?? "",
			jobAlertsEnabled: Boolean(r.jobAlertsEnabled),
			verificationStatus: ((r.verificationStatus as string | null) ?? "unverified") as "unverified" | "pending" | "verified" | "rejected",
			icSubmittedAt: (r.icSubmittedAt as string | null) ?? null,
			createdAt: toIso(r.createdAt),
			applicationCount: applicationsByUser.get(r.userId) ?? 0,
			savedJobCount: savedByUser.get(r.userId) ?? 0,
			coverLetterCount: coverLettersByProfile.get(r.id) ?? 0,
			videoPitch: pitchByProfile.get(r.id) ?? null,
		}));
	}),
	// v1's getJobseekerICDetails: the IC in full (decrypted only here, for
	// a platform admin reviewing it), the document, and when they consented.
	icReview: adminProcedure.input(z.object({ profileId: z.string() })).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		const [row] = (await db
			.select({
				fullName: jobseekerProfile.fullName,
				accountName: user.name,
				email: user.email,
				status: jobseekerProfile.verificationStatus,
				icNumber: jobseekerProfile.icNumber,
				icImageUrl: jobseekerProfile.icImageUrl,
				consentAt: jobseekerProfile.icConsentAt,
				reason: jobseekerProfile.verificationRejectionReason,
			})
			.from(jobseekerProfile)
			.innerJoin(user, eq(user.id, jobseekerProfile.userId))
			.where(eq(jobseekerProfile.id, input.profileId))
			.limit(1)) as AnyDb[];
		if (!row) throw new ORPCError("NOT_FOUND", { message: "Not found." });
		// Viewing an IC in full is itself recorded (v1's admin.viewJobseekerIC) — never the number.
		context.audit.set({ newValues: { viewed: "IC number and document", jobseeker: row.email, status: row.status } });
		const key = (row.icImageUrl as string | null) ?? null;
		return {
			name: ((row.fullName as string) || (row.accountName as string) || "") as string,
			email: row.email as string,
			status: ((row.status as string | null) ?? "unverified") as string,
			icNumber: await decryptIcNumber(row.icNumber, context.icSecrets),
			documentUrl: fileUrl(context.origin, key),
			documentIsPdf: !!key && key.toLowerCase().endsWith(".pdf"),
			consentAt: (row.consentAt as string | null) ?? null,
			reason: (row.reason as string | null) ?? null,
		};
	}),

	// v1's updateJobseekerVerificationStatus: verify, or reject with a reason
	// the jobseeker sees. Their bell says which (v1 emailed; v1's ZUS Coffee
	// code isn't ported — the user's choice).
	setIcVerification: adminProcedure
		.input(z.object({ profileId: z.string(), status: z.enum(["verified", "rejected"]), reason: z.string().optional() }))
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const reason = input.reason?.trim() || null;
			if (input.status === "rejected" && !reason) {
				throw new ORPCError("BAD_REQUEST", { message: "Give a reason so the jobseeker knows what to fix." });
			}
			const [row] = (await db
				.update(jobseekerProfile)
				.set({ verificationStatus: input.status, verificationRejectionReason: input.status === "rejected" ? reason : null })
				.where(and(eq(jobseekerProfile.id, input.profileId), sql`${jobseekerProfile.icNumber} is not null`))
				.returning({ userId: jobseekerProfile.userId })) as { userId: string }[];
			if (!row) throw new ORPCError("NOT_FOUND", { message: "This jobseeker hasn't submitted an IC." });
			await notify(db, [row.userId], "jobseeker", {
				type: input.status === "verified" ? "ic_verified" : "ic_rejected",
				params: reason ? { reason } : {},
				link: "/jobseeker/profile#verification",
			});
			return { status: input.status };
		}),

	// v1's admin/organizations updateOrganizationStatus, kept to suspend and
	// reactivate: a suspended company's jobs and page disappear from the
	// public site and it can't post; its team sees a banner. Owners are told.
	setCompanySuspended: adminProcedure
		.input(z.object({ id: z.string(), suspended: z.boolean(), reason: z.string().optional() }))
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const reason = input.reason?.trim() || null;
			if (input.suspended && !reason) throw new ORPCError("BAD_REQUEST", { message: "Give a reason for the company's owners." });
			const [before] = (await db
				.select({ status: organization.status, company: organization.displayName })
				.from(organization)
				.where(eq(organization.id, input.id))
				.limit(1)) as AnyDb[];
			context.audit.set({ organizationId: input.id, oldValues: before ?? null });
			const [row] = (await db
				.update(organization)
				.set({ status: input.suspended ? "suspended" : "approved", updatedAt: sqliteTime(Date.now()) })
				.where(eq(organization.id, input.id))
				.returning({ id: organization.id })) as { id: string }[];
			if (!row) throw new ORPCError("NOT_FOUND", { message: "Not found." });
			await notify(db, await companyOwnerUserIds(db, input.id), "employer", {
				type: input.suspended ? "company_suspended" : "company_reactivated",
				params: reason ? { reason } : {},
				link: "/employer/dashboard",
			});
			return { suspended: input.suspended };
		}),

	// v1's admin/users: every account — what it's for (employer, jobseeker),
	// whether it's an admin, banned or deleted. Admin roles stay on the
	// Admins page; this is for banning.
	listUsers: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const [users, members, seekers, sessions] = await Promise.all([
			db
				.select({
					id: user.id,
					name: user.name,
					email: user.email,
					image: user.image,
					role: user.role,
					banned: user.banned,
					banReason: user.banReason,
					deletedAt: user.deletedAt,
					createdAt: user.createdAt,
				})
				.from(user)
				.orderBy(desc(user.createdAt))
				.limit(5000) as Promise<AnyDb[]>,
			db
				.select({ userId: member.userId, name: member.name, company: organization.displayName })
				.from(member)
				.innerJoin(organization, eq(organization.id, member.organizationId))
				.where(and(eq(member.status, "active"), hasCompanyAccess())) as Promise<AnyDb[]>,
			db.select({ userId: jobseekerProfile.userId, fullName: jobseekerProfile.fullName }).from(jobseekerProfile) as Promise<AnyDb[]>,
			db
				.select({ userId: session.userId, last: sql<string>`max(${session.updatedAt})` })
				.from(session)
				.groupBy(session.userId) as Promise<AnyDb[]>,
		]);
		const companiesOf = new Map<string, string[]>();
		const memberName = new Map<string, string>();
		for (const m of members) {
			if (!m.userId) continue;
			companiesOf.set(m.userId, [...(companiesOf.get(m.userId) ?? []), m.company as string]);
			if (m.name && !memberName.has(m.userId)) memberName.set(m.userId, m.name);
		}
		const seekerName = new Map(seekers.map((s) => [s.userId as string, (s.fullName as string) ?? ""]));
		const lastSeen = new Map(sessions.map((s) => [s.userId as string, s.last as string]));
		const owners = context.superadminOwnerEmails;
		return users.map((u) => ({
			id: u.id as string,
			name: (seekerName.get(u.id) || memberName.get(u.id) || (u.name as string) || "") as string,
			email: u.email as string,
			avatarUrl: (u.image as string | null) ?? null,
			isAdmin: u.role === "admin" || owners.includes(String(u.email).toLowerCase()),
			isOwner: owners.includes(String(u.email).toLowerCase()),
			employerOf: companiesOf.get(u.id) ?? [],
			jobseeker: seekerName.has(u.id),
			banned: Boolean(u.banned),
			banReason: (u.banReason as string | null) ?? null,
			deleted: !!u.deletedAt,
			createdAt: toIso(u.createdAt),
			lastSeenAt: lastSeen.get(u.id) ? toIso(lastSeen.get(u.id)) : null,
			isMe: u.id === context.session.user.id,
		}));
	}),

	// v1's setUserBanned: a banned account can't sign in and is signed out
	// everywhere now. Not yourself, and not an admin (remove them as an admin first).
	setUserBanned: adminProcedure
		.input(z.object({ userId: z.string(), banned: z.boolean(), reason: z.string().optional() }))
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			if (input.userId === context.session.user.id) throw new ORPCError("BAD_REQUEST", { message: "You can't ban yourself." });
			const [target] = (await db
				.select({ email: user.email, role: user.role, banned: user.banned, banReason: user.banReason })
				.from(user)
				.where(eq(user.id, input.userId))
				.limit(1)) as AnyDb[];
			if (!target) throw new ORPCError("NOT_FOUND", { message: "Not found." });
			context.audit.set({ oldValues: { email: target.email, banned: Boolean(target.banned), banReason: target.banReason ?? null } });
			if (input.banned && (target.role === "admin" || context.superadminOwnerEmails.includes(String(target.email).toLowerCase()))) {
				throw new ORPCError("BAD_REQUEST", { message: "Remove them as an admin before banning them." });
			}
			const reason = input.reason?.trim() || null;
			if (input.banned && !reason) throw new ORPCError("BAD_REQUEST", { message: "Give a reason for the ban." });
			await db.batch([
				db
					.update(user)
					.set({ banned: input.banned, banReason: input.banned ? reason : null, banExpires: null })
					.where(eq(user.id, input.userId)),
				...(input.banned ? [db.delete(session).where(eq(session.userId, input.userId))] : []),
			]);
			return { banned: input.banned };
		}),

	// v1's admin/jobseeker-applications (adminCountJobApplications): how many
	// applications match — by date, company and job title — and the latest of them.
	applicationStats: adminProcedure
		.input(
			z.object({
				from: z.string().optional(),
				to: z.string().optional(),
				organizationId: z.string().optional(),
				jobTitle: z.string().optional(),
			}),
		)
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const where = [] as AnyDb[];
			if (input.from) where.push(sql`${application.dateApplied} >= ${`${input.from} 00:00:00`}`);
			if (input.to) where.push(sql`${application.dateApplied} <= ${`${input.to} 23:59:59`}`);
			if (input.organizationId) where.push(eq(job.organizationId, input.organizationId));
			const title = input.jobTitle?.trim().toLowerCase();
			// instr, not LIKE: D1 caps LIKE patterns at 50 characters.
			if (title) where.push(sql`instr(lower(${job.title}), ${title.slice(0, 100)}) > 0`);
			const cond = where.length ? and(...where) : undefined;
			const [[totalRow], byStatus, latest, companies] = await Promise.all([
				db.select({ n: count() }).from(application).innerJoin(job, eq(job.id, application.jobId)).where(cond) as Promise<AnyDb[]>,
				db
					.select({ status: application.status, n: count() })
					.from(application)
					.innerJoin(job, eq(job.id, application.jobId))
					.where(cond)
					.groupBy(application.status) as Promise<AnyDb[]>,
				db
					.select({
						id: application.id,
						status: application.status,
						dateApplied: application.dateApplied,
						jobTitle: job.title,
						company: organization.displayName,
						name: jobseekerProfile.fullName,
						accountName: user.name,
					})
					.from(application)
					.innerJoin(job, eq(job.id, application.jobId))
					.innerJoin(organization, eq(organization.id, job.organizationId))
					.innerJoin(user, eq(user.id, application.userId))
					.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, application.userId))
					.where(cond)
					.orderBy(desc(application.dateApplied))
					.limit(100) as Promise<AnyDb[]>,
				db
					.select({ id: organization.id, name: organization.displayName })
					.from(organization)
					.orderBy(organization.displayName) as Promise<AnyDb[]>,
			]);
			const steps = new Map<string, number>();
			for (const r of byStatus) {
				const step = toPipelineStatus(r.status as string);
				steps.set(step, (steps.get(step) ?? 0) + Number(r.n));
			}
			return {
				total: Number(totalRow?.n ?? 0),
				byStatus: [...steps.entries()].map(([status, n]) => ({ status, count: n })),
				latest: latest.map((r) => ({
					id: r.id as string,
					name: ((r.name as string | null) || (r.accountName as string | null) || "") as string,
					jobTitle: r.jobTitle as string,
					company: r.company as string,
					status: toPipelineStatus(r.status as string),
					appliedAt: toIso(r.dateApplied),
				})),
				companies: companies.map((c) => ({ id: c.id as string, name: (c.name as string) ?? "" })),
			};
		}),

	// v1's admin/audit-logs: newest first, 50 a page, filtered by action,
	// outcome, dates and a search over who / which record. Reading it isn't
	// itself recorded.
	auditLogs: adminProcedure
		.input(
			z.object({
				action: z.string().optional(),
				status: z.enum(["success", "failure"]).optional(),
				search: z.string().optional(),
				from: z.string().optional(),
				to: z.string().optional(),
				page: z.number().int().min(0).default(0),
			}),
		)
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const where = [] as AnyDb[];
			if (input.action) where.push(eq(auditLogs.action, input.action));
			if (input.status) where.push(eq(auditLogs.status, input.status));
			if (input.from) where.push(sql`${auditLogs.createdAt} >= ${`${input.from} 00:00:00`}`);
			if (input.to) where.push(sql`${auditLogs.createdAt} <= ${`${input.to} 23:59:59`}`);
			const term = input.search?.trim().toLowerCase().slice(0, 100);
			// instr, not LIKE: D1 caps LIKE patterns at 50 characters.
			if (term) {
				where.push(
					sql`(instr(lower(coalesce(${auditLogs.userEmail}, '')), ${term}) > 0 or instr(lower(coalesce(${auditLogs.resourceId}, '')), ${term}) > 0 or instr(lower(coalesce(${auditLogs.newValues}, '')), ${term}) > 0)`,
				);
			}
			const cond = where.length ? and(...where) : undefined;
			const PAGE = 50;
			const [[totalRow], rows] = await Promise.all([
				db.select({ n: count() }).from(auditLogs).where(cond) as Promise<AnyDb[]>,
				db
					.select({
						id: auditLogs.id,
						createdAt: auditLogs.createdAt,
						userEmail: auditLogs.userEmail,
						userRole: auditLogs.userRole,
						orgMemberRole: auditLogs.orgMemberRole,
						company: organization.displayName,
						action: auditLogs.action,
						resourceType: auditLogs.resourceType,
						resourceId: auditLogs.resourceId,
						status: auditLogs.status,
					})
					.from(auditLogs)
					.leftJoin(organization, eq(organization.id, auditLogs.organizationId))
					.where(cond)
					.orderBy(desc(auditLogs.createdAt), desc(sql`"audit_logs".rowid`))
					.limit(PAGE)
					.offset(input.page * PAGE) as Promise<AnyDb[]>,
			]);
			return {
				total: Number(totalRow?.n ?? 0),
				pageSize: PAGE,
				rows: rows.map((r) => ({
					id: r.id as string,
					createdAt: toIso(r.createdAt),
					userEmail: (r.userEmail as string | null) ?? null,
					userRole: (r.userRole as string | null) ?? null,
					orgMemberRole: (r.orgMemberRole as string | null) ?? null,
					company: (r.company as string | null) ?? null,
					action: r.action as string,
					resourceType: (r.resourceType as string | null) ?? null,
					resourceId: (r.resourceId as string | null) ?? null,
					status: r.status as "success" | "failure",
				})),
				actions: AUDITED_ACTION_KEYS,
			};
		}),

	// One entry in full (v1's audit-logs/$id): before/after, IP, browser, error.
	auditLog: adminProcedure.input(z.object({ id: z.string() })).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		const [r] = (await db
			.select({ log: auditLogs, company: organization.displayName })
			.from(auditLogs)
			.leftJoin(organization, eq(organization.id, auditLogs.organizationId))
			.where(eq(auditLogs.id, input.id))
			.limit(1)) as AnyDb[];
		if (!r) throw new ORPCError("NOT_FOUND", { message: "Not found." });
		const parse = (text: string | null) => {
			if (!text) return null;
			try {
				return JSON.parse(text);
			} catch {
				return text;
			}
		};
		const log = r.log;
		return {
			id: log.id as string,
			createdAt: toIso(log.createdAt),
			userId: (log.userId as string | null) ?? null,
			userEmail: (log.userEmail as string | null) ?? null,
			userRole: (log.userRole as string | null) ?? null,
			organizationId: (log.organizationId as string | null) ?? null,
			company: (r.company as string | null) ?? null,
			orgMemberRole: (log.orgMemberRole as string | null) ?? null,
			action: log.action as string,
			resourceType: (log.resourceType as string | null) ?? null,
			resourceId: (log.resourceId as string | null) ?? null,
			oldValues: parse(log.oldValues),
			newValues: parse(log.newValues),
			ipAddress: (log.ipAddress as string | null) ?? null,
			userAgent: (log.userAgent as string | null) ?? null,
			status: log.status as "success" | "failure",
			errorMessage: (log.errorMessage as string | null) ?? null,
		};
	}),

	// The redesign's Admins page (lib/superadmin-admins.ts) on v1's
	// user.role: owners are SUPERADMIN_EMAILS (set on the server, can't be
	// removed here, the only ones who can add or remove admins); admins are
	// every other account with role "admin". v1 keeps no record of who
	// granted the role or when, so the list doesn't show it.
	listAdmins: adminProcedure.handler(async ({ context }) => {
		return {
			admins: await loadAdmins(context.db as AnyDb, context.origin, context.superadminOwnerEmails),
			canManage: isOwner(context),
		};
	}),

	addAdmin: adminProcedure.input(z.object({ email: z.string() })).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		if (!isOwner(context)) throw new ORPCError("FORBIDDEN", { message: "Only owners can add admins." });
		const email = input.email.trim().toLowerCase();
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ORPCError("BAD_REQUEST", { message: "Enter a valid email." });
		const [account] = (await db
			.select({ id: user.id, role: user.role })
			.from(user)
			.where(sql`lower(${user.email}) = ${email}`)
			.limit(1)) as { id: string; role: string | null }[];
		// v1's role lives on the account, so the person must sign up first
		// (the redesign could list an email ahead of sign-up).
		if (!account) {
			throw new ORPCError("NOT_FOUND", { message: "No account uses that email yet. Ask them to sign up first, then add them." });
		}
		if (account.role === "admin" && !context.superadminOwnerEmails.includes(email)) {
			throw new ORPCError("CONFLICT", { message: "That person is already an admin." });
		}
		await db.update(user).set({ role: "admin" }).where(eq(user.id, account.id));
		if (account.role !== "admin") {
			for (const side of await accountAudiences(db, account.id)) {
				await notify(db, [account.id], side, { type: "superadmin_added", link: "/superadmin/dashboard" });
			}
		}
		return { admins: await loadAdmins(db, context.origin, context.superadminOwnerEmails) };
	}),

	removeAdmin: adminProcedure.input(z.object({ userId: z.string() })).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		if (!isOwner(context)) throw new ORPCError("FORBIDDEN", { message: "Only owners can remove admins." });
		const [account] = (await db
			.select({ id: user.id, email: user.email, role: user.role })
			.from(user)
			.where(eq(user.id, input.userId))
			.limit(1)) as { id: string; email: string; role: string | null }[];
		if (!account || account.role !== "admin") throw new ORPCError("NOT_FOUND", { message: "That admin was already removed." });
		if (context.superadminOwnerEmails.includes(account.email.toLowerCase())) {
			throw new ORPCError("BAD_REQUEST", { message: "Owners are set on the server and can't be removed here." });
		}
		// Back to Better-Auth's default role; their employer or jobseeker account is untouched.
		await db.update(user).set({ role: "user" }).where(eq(user.id, account.id));
		return { admins: await loadAdmins(db, context.origin, context.superadminOwnerEmails) };
	}),
	// The redesign's getPlatformAiUsage (lib/ai-usage.ts) on v1's ai_usage:
	// every AI call in the last 7 / 30 / 90 days by Malaysian day, by feature
	// and by person, with estimated cost (the logged real cost when there is one).
	aiUsage: adminProcedure.input(z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]) })).handler(
		async ({ context, input }) => {
			const db = context.db as AnyDb;
			const days = input.days;
			const since = sqliteTime(Date.now() - days * DAY);
			const rows = (await db
				.select({
					// The Malaysian calendar day (UTC+8) of each call.
					day: sql<string>`strftime('%Y-%m-%d', ${aiUsage.createdAt}, '+8 hours')`,
					feature: aiUsage.feature,
					provider: aiUsage.provider,
					userId: aiUsage.userId,
					rowCount: sql<number>`count(*)`,
					promptTokens: sql<number>`coalesce(sum(${aiUsage.promptTokens}), 0)`,
					completionTokens: sql<number>`coalesce(sum(${aiUsage.completionTokens}), 0)`,
					totalTokens: sql<number>`coalesce(sum(${aiUsage.totalTokens}), 0)`,
					callCount: sql<number>`coalesce(sum(${aiUsage.callCount}), 0)`,
					cachedTokens: sql<number>`coalesce(sum(${aiUsage.cachedTokens}), 0)`,
					actualCost: sql<number | null>`sum(${aiUsage.actualCostUsd})`,
				})
				.from(aiUsage)
				.where(gt(aiUsage.createdAt, since))
				.groupBy(sql`1`, aiUsage.feature, aiUsage.provider, aiUsage.userId)) as AnyDb[];

			type Totals = { calls: number; tokens: number; costUsd: number };
			const empty = (): Totals => ({ calls: 0, tokens: 0, costUsd: 0 });
			const addTo = (t: Totals, calls: number, tokens: number, cost: number) => {
				t.calls += calls;
				t.tokens += tokens;
				t.costUsd += cost;
			};
			const totals = empty();
			const byDay = new Map<string, Totals>();
			const byFeature = new Map<string, Totals>();
			const byUser = new Map<string, Totals>();
			for (const r of rows) {
				// "none" = a no-op lookup that never reached a provider; "stub" = dev sample data.
				if (!r.provider || r.provider === "none" || r.provider === "stub") continue;
				const calls = r.provider === "perplexity" ? Number(r.callCount) : Number(r.rowCount);
				const tokens = Number(r.totalTokens);
				const cost =
					r.actualCost ??
					estimateCostUsd(r.provider, Number(r.promptTokens), Number(r.completionTokens), calls, Number(r.cachedTokens)) ??
					0;
				addTo(totals, calls, tokens, cost);
				for (const [map, key] of [
					[byDay, r.day as string],
					[byFeature, r.feature as string],
					[byUser, (r.userId as string | null) ?? ""],
				] as const) {
					if (!map.has(key)) map.set(key, empty());
					addTo(map.get(key)!, calls, tokens, cost);
				}
			}

			// Every day in the window, including quiet ones, oldest first.
			const series: ({ day: string } & Totals)[] = [];
			const todayMy = Date.now() + 8 * 60 * 60 * 1000;
			for (let i = days - 1; i >= 0; i--) {
				const d = new Date(todayMy - i * DAY).toISOString().slice(0, 10);
				series.push({ day: d, ...(byDay.get(d) ?? empty()) });
			}

			// Top 10 people, with who they are. v1 has no single role column:
			// an admin, someone on a company team (employer) or a jobseeker.
			const top = [...byUser.entries()]
				.map(([userId, t]) => ({ userId, ...t }))
				.sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls)
				.slice(0, 10);
			const ids = top.map((u) => u.userId).filter(Boolean);
			const [people, memberIds, profileIds] = ids.length
				? await Promise.all([
						db.select({ id: user.id, email: user.email, name: user.name, role: user.role }).from(user).where(inArray(user.id, ids)) as Promise<
							AnyDb[]
						>,
						db.select({ userId: member.userId }).from(member).where(inArray(member.userId, ids)) as Promise<AnyDb[]>,
						db
							.select({ userId: jobseekerProfile.userId, fullName: jobseekerProfile.fullName })
							.from(jobseekerProfile)
							.where(inArray(jobseekerProfile.userId, ids)) as Promise<AnyDb[]>,
					])
				: [[], [], []];
			const personById = new Map(people.map((p: AnyDb) => [p.id as string, p]));
			const employers = new Set(memberIds.map((m: AnyDb) => m.userId as string));
			const seekerNames = new Map(profileIds.map((p: AnyDb) => [p.userId as string, (p.fullName as string) || ""]));

			return {
				days,
				totals,
				today: series[series.length - 1]!,
				series,
				features: [...byFeature.entries()]
					.map(([feature, t]) => ({ feature, ...t }))
					.sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls),
				topUsers: top.map((u) => {
					const person = personById.get(u.userId);
					const role: "admin" | "employer" | "jobseeker" | null = !person
						? null
						: person.role === "admin"
							? "admin"
							: employers.has(u.userId)
								? "employer"
								: seekerNames.has(u.userId)
									? "jobseeker"
									: null;
					return {
						...u,
						email: (person?.email as string | undefined) ?? null,
						name: ((person?.name as string | undefined) || seekerNames.get(u.userId) || null) as string | null,
						role,
					};
				}),
			};
		},
	),
	// The redesign's Welcome Popup page (api/superadmin/welcome-images):
	// replace a landing page's popup image, or go back to the built-in one.
	welcomeImages: adminProcedure.handler(async ({ context }) => getWelcomeImages(context.db as AnyDb, context.origin)),

	setWelcomeImage: adminProcedure
		.input(z.object({ role: z.enum(WELCOME_ROLES), image: z.instanceof(File) }))
		.handler(async ({ context, input }) => {
			const file = input.image;
			if (!file || file.size === 0) throw new ORPCError("BAD_REQUEST", { message: "Choose an image to upload." });
			if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new ORPCError("BAD_REQUEST", { message: "Upload a JPG, PNG or WebP image." });
			if (file.size > WELCOME_IMAGE_MAX_BYTES) {
				throw new ORPCError("PAYLOAD_TOO_LARGE", { message: "That image is too large (max 10 MB)." });
			}
			if (!context.storage) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "File storage isn't set up." });
			await setWelcomeImage(context.db as AnyDb, context.storage, input.role, new Uint8Array(await file.arrayBuffer()), file.type);
			return getWelcomeImages(context.db as AnyDb, context.origin);
		}),

	resetWelcomeImage: adminProcedure.input(z.object({ role: z.enum(WELCOME_ROLES) })).handler(async ({ context, input }) => {
		await resetWelcomeImage(context.db as AnyDb, context.storage, input.role);
		return getWelcomeImages(context.db as AnyDb, context.origin);
	}),
	// The redesign's Matching page (lib/match-map.ts, api/superadmin/matching/*):
	// the map of every live job × jobseeker, then one job against every
	// jobseeker, or one jobseeker against every live job, with the why.
	matchMap: adminProcedure.handler(async ({ context }) => getMatchMap(context.db as AnyDb, context.origin)),

	matchJob: adminProcedure.input(z.object({ jobId: z.string() })).handler(async ({ context, input }) => {
		const detail = await getPostingMatchDetail(context.db as AnyDb, context.origin, input.jobId);
		if (!detail) throw new ORPCError("NOT_FOUND", { message: "Not found." });
		return detail;
	}),

	matchSeeker: adminProcedure.input(z.object({ seekerId: z.string() })).handler(async ({ context, input }) => {
		const detail = await getSeekerMatchDetail(context.db as AnyDb, context.origin, input.seekerId);
		if (!detail) throw new ORPCError("NOT_FOUND", { message: "Not found." });
		return detail;
	}),
	// The redesign's Themes page (lib/site-themes.ts, api/superadmin/themes/*):
	// a look for one side of the site — colours, a banner and an effect.
	themes: adminProcedure.handler(async ({ context }) => listThemes(context.db as AnyDb, context.origin)),

	// A new, switched-off theme; presetKey null starts from the current design.
	createTheme: adminProcedure
		.input(z.object({ audience: z.enum(THEME_AUDIENCES), presetKey: z.string().nullable() }))
		.handler(async ({ context, input }) => {
			if (input.presetKey !== null && !findPreset(input.presetKey)) {
				throw new ORPCError("BAD_REQUEST", { message: "That ready-made theme doesn't exist." });
			}
			const db = context.db as AnyDb;
			const theme = await createTheme(db, context.origin, input.audience, input.presetKey, context.session.user.id);
			return { theme, themes: await listThemes(db, context.origin) };
		}),

	// Save the editor: name, colours, banner text/link, effect.
	updateTheme: adminProcedure.input(z.object({ id: z.string(), theme: z.unknown() })).handler(async ({ context, input }) => {
		const parsed = parseThemeInput(input.theme);
		if ("error" in parsed) throw new ORPCError("BAD_REQUEST", { message: parsed.error });
		const db = context.db as AnyDb;
		const theme = await updateTheme(db, context.origin, input.id, parsed.value);
		if (!theme) throw new ORPCError("NOT_FOUND", { message: "That theme no longer exists." });
		return { theme, themes: await listThemes(db, context.origin) };
	}),

	// A live theme can be deleted too — its side goes back to the default design.
	deleteTheme: adminProcedure.input(z.object({ id: z.string() })).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		if (!(await deleteTheme(db, context.storage, input.id))) {
			throw new ORPCError("NOT_FOUND", { message: "That theme no longer exists." });
		}
		return { themes: await listThemes(db, context.origin) };
	}),

	// The on/off switch — turning one on turns off whichever was live on the same side.
	setThemeActive: adminProcedure.input(z.object({ id: z.string(), active: z.boolean() })).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		try {
			const theme = await setThemeActive(db, context.origin, input.id, input.active);
			if (!theme) throw new ORPCError("NOT_FOUND", { message: "That theme no longer exists." });
		} catch (err) {
			if (err instanceof ORPCError) throw err;
			// Two switches flipped at the same moment — the one-live-per-side index wins.
			throw new ORPCError("CONFLICT", { message: "Another theme was just turned on — refresh and try again." });
		}
		return { themes: await listThemes(db, context.origin) };
	}),

	// The small picture beside the banner text (JPG, PNG or WebP).
	setThemeBannerImage: adminProcedure
		.input(z.object({ id: z.string(), image: z.instanceof(File) }))
		.handler(async ({ context, input }) => {
			const file = input.image;
			if (!file || file.size === 0) throw new ORPCError("BAD_REQUEST", { message: "Choose an image to upload." });
			if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new ORPCError("BAD_REQUEST", { message: "Upload a JPG, PNG or WebP image." });
			if (file.size > THEME_BANNER_IMAGE_MAX_BYTES) {
				throw new ORPCError("PAYLOAD_TOO_LARGE", { message: "That image is too large (max 5 MB)." });
			}
			if (!context.storage) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "File storage isn't set up." });
			const db = context.db as AnyDb;
			const theme = await setThemeBannerImage(
				db,
				context.storage,
				context.origin,
				input.id,
				new Uint8Array(await file.arrayBuffer()),
				file.type,
			);
			if (!theme) throw new ORPCError("NOT_FOUND", { message: "That theme no longer exists." });
			return { theme, themes: await listThemes(db, context.origin) };
		}),

	removeThemeBannerImage: adminProcedure.input(z.object({ id: z.string() })).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		const theme = await removeThemeBannerImage(db, context.storage, context.origin, input.id);
		if (!theme) throw new ORPCError("NOT_FOUND", { message: "That theme no longer exists." });
		return { theme, themes: await listThemes(db, context.origin) };
	}),
};
