import { member, organization, user } from "@jobgiga-app/db/schema/auth";
import { appSettings } from "@jobgiga-app/db/schema/app-settings";
import { application, applicationStages, job } from "@jobgiga-app/db/schema/jobs";
import { CANDIDATE_RESPONSE, INTERVIEW_RESULT, interviewInvitations, interviews, OUTSIDE_PANEL_ROLE } from "@jobgiga-app/db/schema/interviews";
import { notifications } from "@jobgiga-app/db/schema/notifications";
import { and, eq, inArray, ne, notLike, or, sql } from "drizzle-orm";
import { toIso } from "../../shared/application-status";
import { countBusinessDaysElapsed } from "../../shared/business-days";
import type { EmailConfig } from "../email/config";
import { flushOutbox, requeueStuckEmails } from "../email/outbox";
import { backfillJobExpiry, expirePublishedJobs } from "../jobs/expiry";
import { jobNotificationRecipients, notify } from "../notifications/notify";
import { sendDueBlasts } from "../push/blasts";
import { SAMPLE_ID_PREFIX } from "../sample-data";

// v1's scheduled tasks (apps/server index.ts runHourly/runDailyScheduledTasks),
// for what v3 has: run every few minutes by the Cloudflare cron
// (worker.ts) or a timer on Bun (bun.ts, when RUN_SCHEDULED_TASKS=true).
// - Every run: expire jobs past their closing date (v1 did this daily; v3
//   hides them from the site at once anyway), auto-decline interview
//   invites nobody answered before the interview started (v1's hourly
//   tasks), send due emails (incl. the hour-late unread chat reminders),
//   retry failed ones.
// - Once a day from 8am Malaysia time (v1's hour): screening reminders,
//   auto-reject, business certificate reminders.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1: remind on business days 11, 12 and 13; auto-reject on day 14.
const SCREENING_REMINDER_BUSINESS_DAYS = [11, 12, 13];
export const AUTO_REJECT_AFTER_BUSINESS_DAYS = 14;
// v1: a certificate reminder every 3 business days after registering.
const CERTIFICATE_REMINDER_EVERY = 3;
const DAILY_HOUR_MALAYSIA = 8;
const DAILY_KEY = "scheduler.daily_last_run";
// "Applied, not yet screened" in v1's values.
const UNSCREENED = ["received", "pending"];

const sqliteNow = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const malaysiaDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(d);
const malaysiaHour = (d: Date) =>
	Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kuala_Lumpur", hour: "numeric", hourCycle: "h23" }).format(d));

export type ScheduledRunResult = {
	jobs: { datesAdded: number; expired: number };
	invitations: { outsideDeclined: number; candidateDeclined: number };
	/** Scheduled push notifications sent. */
	pushBlasts: number;
	emails: { sent: number; failed: number; skipped: number };
	daily: DailyResult | null;
};
type DailyResult = { screeningReminders: number; autoRejected: number; certificateReminders: number };

export async function runScheduledTasks(
	db: AnyDb,
	email: EmailConfig,
	opts: { now?: Date; forceDaily?: boolean; firebaseServiceAccount?: string | null } = {},
): Promise<ScheduledRunResult> {
	const now = opts.now ?? new Date();
	await requeueStuckEmails(db).catch((err: unknown) => console.error("[scheduler] requeue failed", err));
	const jobs = { datesAdded: 0, expired: 0 };
	const invitations = { outsideDeclined: 0, candidateDeclined: 0 };
	let pushBlasts = 0;
	const everyRun: [string, () => Promise<void>][] = [
		["backfillJobExpiry", async () => void (jobs.datesAdded = await backfillJobExpiry(db, now))],
		["expirePublishedJobs", async () => void (jobs.expired = await expirePublishedJobs(db, now))],
		["declineOutsideInvitations", async () => void (invitations.outsideDeclined = await declineUnansweredOutsideInvitations(db, now))],
		["declineCandidateInvitations", async () => void (invitations.candidateDeclined = await declineUnansweredCandidateInvitations(db, now))],
		// Scheduled push notifications (v1's blast-scheduler). Without Firebase
		// set up they fail at their time, rather than going out weeks late.
		["sendDueBlasts", async () => void (pushBlasts = await sendDueBlasts(db, opts.firebaseServiceAccount, now))],
	];
	for (const [name, run] of everyRun) {
		try {
			await run();
		} catch (err) {
			console.error(`[scheduler] ${name} failed`, err);
		}
	}
	let daily: DailyResult | null = null;
	if (opts.forceDaily || (malaysiaHour(now) >= DAILY_HOUR_MALAYSIA && (await claimDailyRun(db, malaysiaDate(now))))) {
		daily = { screeningReminders: 0, autoRejected: 0, certificateReminders: 0 };
		const tasks: [keyof DailyResult, () => Promise<number>][] = [
			["screeningReminders", () => runScreeningReminders(db, now)],
			["autoRejected", () => runAutoReject(db, now)],
			["certificateReminders", () => runCertificateReminders(db, now)],
		];
		for (const [name, run] of tasks) {
			try {
				daily[name] = await run();
			} catch (err) {
				console.error(`[scheduler] ${name} failed`, err);
			}
		}
	}
	// Up to 200 a run; the next run picks up the rest.
	const emails = { sent: 0, failed: 0, skipped: 0 };
	for (let i = 0; i < 4; i++) {
		const r = await flushOutbox(db, email, { limit: 50 });
		emails.sent += r.sent;
		emails.failed += r.failed;
		emails.skipped += r.skipped;
		if (r.sent + r.failed + r.skipped < 50) break;
	}
	return { jobs, invitations, pushBlasts, emails, daily };
}

/**
 * v1's runAutoDeclineExpiredPanelInvitations: an outside interviewer's
 * invite still unanswered once the interview has started is declined.
 * (v3's own team panelists have no invite to answer.)
 */
async function declineUnansweredOutsideInvitations(db: AnyDb, now: Date): Promise<number> {
	const nowIso = now.toISOString();
	const due = (await db
		.select({ id: interviewInvitations.id })
		.from(interviewInvitations)
		.innerJoin(interviews, eq(interviews.id, interviewInvitations.interviewId))
		.where(
			and(
				eq(interviewInvitations.status, "pending"),
				eq(interviewInvitations.role, OUTSIDE_PANEL_ROLE),
				sql`julianday(${nowIso}) >= julianday(${interviews.scheduledAt})`,
			),
		)) as { id: string }[];
	const ids = due.map((r) => r.id);
	for (let i = 0; i < ids.length; i += 90) {
		await db
			.update(interviewInvitations)
			.set({ status: "declined", declinedAt: nowIso })
			.where(and(inArray(interviewInvitations.id, ids.slice(i, i + 90)), eq(interviewInvitations.status, "pending")));
	}
	return ids.length;
}

/**
 * v1's runAutoDeclineCandidateInvitations: a candidate who never answered
 * the interview invite by the time it started counts as declined. The
 * application stays where it is (as when a candidate declines in v3), and
 * the employer's attended / no-show mark still wins. No bell, as in v1.
 */
async function declineUnansweredCandidateInvitations(db: AnyDb, now: Date): Promise<number> {
	const nowIso = now.toISOString();
	const rows = (await db
		.update(interviews)
		.set({ candidateResponse: CANDIDATE_RESPONSE.DECLINED, updatedAt: nowIso.replace("T", " ").slice(0, 19) })
		.where(
			and(
				eq(interviews.candidateResponse, CANDIDATE_RESPONSE.PENDING),
				eq(interviews.result, INTERVIEW_RESULT.PENDING),
				notLike(interviews.id, `${SAMPLE_ID_PREFIX}%`),
				sql`julianday(${nowIso}) >= julianday(${interviews.scheduledAt})`,
			),
		)
		.returning({ id: interviews.id })) as unknown[];
	return rows.length;
}

/** True once per Malaysian day: the first run to get here does the daily tasks. */
async function claimDailyRun(db: AnyDb, today: string): Promise<boolean> {
	const value = JSON.stringify(today);
	const [row] = (await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, DAILY_KEY)).limit(1)) as {
		value: string;
	}[];
	if (row?.value === value) return false;
	if (row) {
		const updated = (await db
			.update(appSettings)
			.set({ value })
			.where(and(eq(appSettings.key, DAILY_KEY), eq(appSettings.value, row.value)))
			.returning({ key: appSettings.key })) as unknown[];
		return updated.length > 0;
	}
	await db.insert(appSettings).values({ id: crypto.randomUUID(), key: DAILY_KEY, value }).onConflictDoNothing();
	return true;
}

type Unscreened = {
	applicationId: string;
	createdAt: string;
	jobId: string;
	jobSlug: string | null;
	jobTitle: string;
	organizationId: string;
	companyName: string;
	jobseekerUserId: string;
	applicantName: string;
	days: number;
};

/** Applications nobody has screened yet (sample data left out), with business days waited. */
async function unscreenedApplications(db: AnyDb, now: Date): Promise<Unscreened[]> {
	// v1 waits ~14 calendar days before 11 business days can have passed.
	const cutoff = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString().replace("T", " ").slice(0, 19);
	const rows = (await db
		.select({
			applicationId: application.id,
			createdAt: application.createdAt,
			jobId: job.id,
			jobSlug: job.slug,
			jobTitle: job.title,
			organizationId: job.organizationId,
			companyName: organization.displayName,
			jobseekerUserId: application.userId,
			userName: user.name,
		})
		.from(application)
		.innerJoin(job, eq(job.id, application.jobId))
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.innerJoin(user, eq(user.id, application.userId))
		.where(
			and(
				inArray(application.status, UNSCREENED),
				notLike(application.id, `${SAMPLE_ID_PREFIX}%`),
				sql`${application.createdAt} <= ${cutoff}`,
			),
		)) as AnyDb[];
	return rows.map((r) => ({
		applicationId: r.applicationId,
		createdAt: r.createdAt,
		jobId: r.jobId,
		jobSlug: r.jobSlug,
		jobTitle: r.jobTitle,
		organizationId: r.organizationId,
		companyName: r.companyName,
		jobseekerUserId: r.jobseekerUserId,
		applicantName: r.userName || "A candidate",
		days: countBusinessDaysElapsed(toIso(r.createdAt), now),
	}));
}

/** v1's runScreeningReminderNotifications: tell the hiring team on business days 11, 12 and 13. */
async function runScreeningReminders(db: AnyDb, now: Date): Promise<number> {
	const due = (await unscreenedApplications(db, now)).filter((a) => SCREENING_REMINDER_BUSINESS_DAYS.includes(a.days));
	if (due.length === 0) return 0;
	// Each milestone once (v1 read it back from the message; v3 keeps it in params).
	const sent = new Set<string>();
	const ids = due.map((a) => a.applicationId);
	for (let i = 0; i < ids.length; i += 90) {
		const rows = (await db
			.select({ applicationId: notifications.applicationId, params: notifications.params })
			.from(notifications)
			.where(and(eq(notifications.type, "screening_reminder"), inArray(notifications.applicationId, ids.slice(i, i + 90))))) as {
			applicationId: string;
			params: Record<string, unknown> | null;
		}[];
		for (const r of rows) sent.add(`${r.applicationId}:${r.params?.days}`);
	}
	let count = 0;
	for (const a of due) {
		if (sent.has(`${a.applicationId}:${a.days}`)) continue;
		const recipients = await jobNotificationRecipients(db, a.organizationId, a.jobId);
		await notify(db, recipients, "employer", {
			type: "screening_reminder",
			params: { applicant: a.applicantName, job: a.jobTitle, days: a.days, limit: AUTO_REJECT_AFTER_BUSINESS_DAYS },
			link: "/employer/applicants",
			jobId: a.jobId,
			applicationId: a.applicationId,
		});
		count++;
	}
	return count;
}

/** v1's runAutoRejectStaleApplications: close applications unscreened after 14 business days, and tell the jobseeker. */
async function runAutoReject(db: AnyDb, now: Date): Promise<number> {
	const stale = (await unscreenedApplications(db, now)).filter((a) => a.days >= AUTO_REJECT_AFTER_BUSINESS_DAYS);
	const stamp = sqliteNow();
	for (const a of stale) {
		// Only if it's still unscreened (someone may have moved it meanwhile).
		const moved = (await db
			.update(application)
			.set({ status: "rejected", rejectionType: "auto", rejectedAt: stamp, updatedAt: stamp })
			.where(and(eq(application.id, a.applicationId), inArray(application.status, UNSCREENED)))
			.returning({ id: application.id })) as unknown[];
		if (moved.length === 0) continue;
		await db.insert(applicationStages).values({
			id: crypto.randomUUID(),
			applicationId: a.applicationId,
			stageName: "rejected",
			status: "completed",
			notes: `Auto-rejected after ${AUTO_REJECT_AFTER_BUSINESS_DAYS} business days`,
			createdAt: stamp,
			updatedAt: stamp,
		});
		await notify(db, [a.jobseekerUserId], "jobseeker", {
			type: "application_auto_rejected",
			params: { job: a.jobTitle, company: a.companyName, limit: AUTO_REJECT_AFTER_BUSINESS_DAYS },
			// v1's reapply link: the job's page.
			link: a.jobSlug ? `/jobseeker/jobs/${a.jobSlug}` : "/jobseeker/applications",
			jobId: a.jobId,
			applicationId: a.applicationId,
		});
	}
	return stale.length;
}

/**
 * v1's runCertificateReminder: companies without a business certificate
 * (SSM/ROS) uploaded hear about it every 3 business days after registering
 * — their owners and admins. Suspended companies are left alone.
 */
async function runCertificateReminders(db: AnyDb, now: Date): Promise<number> {
	const orgs = (await db
		.select({ id: organization.id, name: organization.displayName, createdAt: organization.createdAt })
		.from(organization)
		.where(
			and(
				sql`${organization.ssmDocumentKey} is null`,
				ne(organization.status, "suspended"),
				notLike(organization.id, `${SAMPLE_ID_PREFIX}%`),
			),
		)) as { id: string; name: string; createdAt: string }[];
	const due = orgs
		.map((o) => ({ ...o, days: countBusinessDaysElapsed(toIso(o.createdAt), now) }))
		.filter((o) => o.days > 0 && o.days % CERTIFICATE_REMINDER_EVERY === 0);
	if (due.length === 0) return 0;
	const sent = new Set(
		(
			(await db
				.select({ params: notifications.params })
				.from(notifications)
				.where(eq(notifications.type, "certificate_reminder"))) as { params: Record<string, unknown> | null }[]
		).map((r) => `${r.params?.organizationId}:${r.params?.days}`),
	);
	let count = 0;
	for (const o of due) {
		if (sent.has(`${o.id}:${o.days}`)) continue;
		const admins = (await db
			.select({ userId: member.userId })
			.from(member)
			.where(
				and(
					eq(member.organizationId, o.id),
					eq(member.status, "active"),
					or(eq(member.accessLevel, "owner"), eq(member.accessLevel, "admin")),
				),
			)) as { userId: string | null }[];
		const userIds = admins.map((m) => m.userId).filter((id): id is string => !!id);
		if (userIds.length === 0) continue;
		await notify(db, userIds, "employer", {
			type: "certificate_reminder",
			params: { company: o.name, organizationId: o.id, days: o.days },
			link: "/employer/company",
		});
		count++;
	}
	return count;
}
