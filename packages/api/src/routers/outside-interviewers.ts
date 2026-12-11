import { member, organization, user } from "@jobgiga-app/db/schema/auth";
import { interviewInvitations, interviewPanel, interviews, OUTSIDE_PANEL_ROLE } from "@jobgiga-app/db/schema/interviews";
import { application, applicationFeedback, job } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, publicProcedure } from "../index";
import { loadApplicantProfile, loadLatestInterviews } from "../lib/applicants/rows";
import { saveEvaluation, validateScorecard } from "../lib/applicants/save-evaluation";
import { loadEmployerAccess } from "../lib/employer/dashboard";
import { canManageApplication, canViewApplication } from "../lib/employer/scope";
import { toIso, toPipelineStatus } from "../shared/application-status";
import { queueEmails } from "../lib/email/outbox";
import type { EmailLanguage } from "../lib/email/config";
import { hasCompanyAccess } from "../lib/employer/has-access";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's outside interviewers (interview.invitePanelist / acceptPanelInvitation,
// /accept-panel-invite/<id>): someone who isn't on the company's team —
// a department head at a sister company, a consultant — invited by email to
// sit on one candidate's interview.
// - The team (anyone who can move the applicant) invites by email; until
//   emails exist the link is printed in the API log, like team invites.
// - They need a JobGiga account and sign in with the invited email to accept
//   (v1 accepted without signing in; v3 checks it's really them).
// - Accepting puts them on that interview's panel (interview_panel, role
//   "outside", no member) — they see only that interview and candidate at
//   /interviewer and send the redesign's 5-point scorecard. They are not
//   added to the company's Team.
// - v1's tables: interview_invitations (status pending → accepted, or
//   removed by the team) and interview_panel.

const OPEN_STATUSES = ["interview", "interviewed", "evaluation"];

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}
function notFound(): never {
	throw new ORPCError("NOT_FOUND", { message: "Not found." });
}

/**
 * An invite nobody answered before the interview started has expired (v1
 * auto-declined it; the scheduler marks it "declined" within minutes).
 */
function inviteState(status: string, scheduledAt: string | null): "accepted" | "pending" | "expired" {
	if (status === "accepted") return "accepted";
	if (status === "declined") return "expired";
	return hasStarted(scheduledAt) ? "expired" : "pending";
}

function hasStarted(scheduledAt: string | null): boolean {
	return !!scheduledAt && new Date(toIso(scheduledAt)).getTime() <= Date.now();
}

function webOriginOf(headers: Headers) {
	return headers.get("origin") ?? "http://localhost:4400";
}

/**
 * v1's panelInvitationEmail, through the email outbox (in the inviter's
 * language). The link is also printed in the API terminal, for testing.
 */
async function sendInviteLink(
	db: AnyDb,
	language: EmailLanguage | null,
	webOrigin: string,
	email: string,
	companyName: string,
	jobTitle: string,
	invitationId: string,
) {
	console.log(
		`[outside-interviewer] Invite for ${email} to interview for ${jobTitle} at ${companyName}: ${webOrigin}/accept-panel-invite/${invitationId}`,
	);
	await queueEmails(db, [
		{
			toEmail: email,
			kind: "panel_invite",
			params: { company: companyName, job: jobTitle },
			link: `/accept-panel-invite/${invitationId}`,
			language,
		},
	]);
}

/** The team's side: an application they can see, and its latest interview. */
async function loadTeamApplication(
	context: { db: unknown; session: { user: { id: string } }; activeOrganizationId?: string | null },
	applicationId: string,
) {
	const db = context.db as AnyDb;
	const access = await loadEmployerAccess(db, context.session.user.id, context.activeOrganizationId);
	if (!access) notFound();
	const [row] = (await db
		.select({ id: application.id, status: application.status, jobId: job.id, jobTitle: job.title, companyName: organization.displayName })
		.from(application)
		.innerJoin(job, eq(job.id, application.jobId))
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.where(and(eq(application.id, applicationId), eq(job.organizationId, access.organizationId)))
		.limit(1)) as AnyDb[];
	if (!row) notFound();
	const latest = (await loadLatestInterviews(db, access.organizationId, [applicationId])).get(applicationId) ?? null;
	if (!canViewApplication(access.scope, row.jobId, latest?.details.interviewerUserIds)) notFound();
	return { db, access, row, latest };
}

/** An outside interviewer's own panel seats (interview → its application). */
async function loadMySeats(db: AnyDb, userId: string, interviewIds?: string[]) {
	const where = [eq(interviewPanel.interviewerId, userId), eq(interviewPanel.role, OUTSIDE_PANEL_ROLE)];
	if (interviewIds) where.push(inArray(interviewPanel.interviewId, interviewIds));
	return (await db
		.select({
			interviewId: interviews.id,
			applicationId: application.id,
			applicationStatus: application.status,
			candidateId: application.userId,
			jobId: job.id,
			jobTitle: job.title,
			organizationId: job.organizationId,
			companyName: organization.displayName,
		})
		.from(interviewPanel)
		.innerJoin(interviews, eq(interviews.id, interviewPanel.interviewId))
		.innerJoin(application, eq(application.id, interviews.applicationId))
		.innerJoin(job, eq(job.id, application.jobId))
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.where(and(...where))
		.orderBy(desc(interviews.scheduledAt))) as AnyDb[];
}

export const outsideInterviewersRouter = {
	// Team: who's been invited from outside to this applicant's current interview.
	list: protectedProcedure.input(z.object({ applicationId: z.string() })).handler(async ({ input, context }) => {
		const { db, access, row, latest } = await loadTeamApplication(context, input.applicationId);
		if (!latest) return { canInvite: false, invites: [] };
		const rows = (await db
			.select({
				id: interviewInvitations.id,
				email: interviewInvitations.email,
				status: interviewInvitations.status,
				createdAt: interviewInvitations.createdAt,
			})
			.from(interviewInvitations)
			.where(and(eq(interviewInvitations.interviewId, latest.interviewId), eq(interviewInvitations.role, OUTSIDE_PANEL_ROLE)))
			.orderBy(asc(interviewInvitations.createdAt))) as AnyDb[];
		return {
			canInvite:
				canManageApplication(access.scope, row.jobId) &&
				OPEN_STATUSES.includes(toPipelineStatus(row.status)) &&
				!hasStarted(latest.details.scheduledAt),
			invites: rows.map((r) => ({ id: r.id as string, email: r.email as string, status: inviteState(r.status, latest.details.scheduledAt) })),
		};
	}),

	// Team: invite someone outside the company to this applicant's current interview.
	invite: protectedProcedure
		.input(z.object({ applicationId: z.string(), email: z.string() }))
		.handler(async ({ input, context }) => {
			const { db, access, row, latest } = await loadTeamApplication(context, input.applicationId);
			if (!canManageApplication(access.scope, row.jobId)) {
				throw new ORPCError("FORBIDDEN", { message: "Only the job's hiring manager or an admin can invite interviewers." });
			}
			if (!latest || !OPEN_STATUSES.includes(toPipelineStatus(row.status))) bad("Schedule an interview before inviting interviewers.");
			// v1: a panel invite lapses when the interview starts, so there's no inviting after that.
			if (hasStarted(latest.details.scheduledAt)) bad("This interview has already started. Reschedule it to invite more interviewers.");
			const email = input.email.trim().toLowerCase();
			if (!z.string().email().safeParse(email).success) bad("Enter a valid email address.");
			const [teammate] = (await db
				.select({ id: member.id })
				.from(member)
				.leftJoin(user, eq(user.id, member.userId))
				.where(and(eq(member.organizationId, access.organizationId), eq(member.status, "active"), hasCompanyAccess(), eq(user.email, email)))
				.limit(1)) as AnyDb[];
			if (teammate) bad("They're on your team — choose them as an interviewer when you schedule the interview.");
			const [existing] = (await db
				.select({ id: interviewInvitations.id, status: interviewInvitations.status })
				.from(interviewInvitations)
				.where(and(eq(interviewInvitations.interviewId, latest.interviewId), eq(interviewInvitations.email, email)))
				.limit(1)) as AnyDb[];
			if (existing?.status === "accepted") bad("They've already joined this interview.");
			const invitationId = (existing?.id as string | undefined) ?? crypto.randomUUID();
			// An invite that expired unanswered (v1's auto-decline) opens again,
			// e.g. after the interview was moved to a later time.
			if (existing && existing.status !== "pending") {
				await db
					.update(interviewInvitations)
					.set({ status: "pending", declinedAt: null })
					.where(eq(interviewInvitations.id, invitationId));
			}
			if (!existing) {
				await db.insert(interviewInvitations).values({
					id: invitationId,
					interviewId: latest.interviewId,
					email,
					invitedBy: context.session.user.id,
					status: "pending",
					role: OUTSIDE_PANEL_ROLE,
				});
			}
			// Sent again for an invite still waiting (v1 just said "already pending").
			await sendInviteLink(db, context.language, webOriginOf(context.headers), email, row.companyName, row.jobTitle, invitationId);
			return { ok: true as const, resent: !!existing };
		}),

	// Team: take an outside interviewer off (or cancel their invite). Their
	// scorecard, if they sent one, stays.
	remove: protectedProcedure
		.input(z.object({ applicationId: z.string(), invitationId: z.string() }))
		.handler(async ({ input, context }) => {
			const { db, access, row, latest } = await loadTeamApplication(context, input.applicationId);
			if (!canManageApplication(access.scope, row.jobId)) {
				throw new ORPCError("FORBIDDEN", { message: "Only the job's hiring manager or an admin can remove interviewers." });
			}
			if (!latest) notFound();
			const [inv] = (await db
				.select({ id: interviewInvitations.id, email: interviewInvitations.email })
				.from(interviewInvitations)
				.where(
					and(
						eq(interviewInvitations.id, input.invitationId),
						eq(interviewInvitations.interviewId, latest.interviewId),
						eq(interviewInvitations.role, OUTSIDE_PANEL_ROLE),
					),
				)
				.limit(1)) as AnyDb[];
			if (!inv) notFound();
			const [account] = (await db.select({ id: user.id }).from(user).where(eq(user.email, inv.email)).limit(1)) as AnyDb[];
			const queries: unknown[] = [db.delete(interviewInvitations).where(eq(interviewInvitations.id, inv.id))];
			if (account) {
				queries.push(
					db
						.delete(interviewPanel)
						.where(
							and(
								eq(interviewPanel.interviewId, latest.interviewId),
								eq(interviewPanel.interviewerId, account.id),
								eq(interviewPanel.role, OUTSIDE_PANEL_ROLE),
							),
						),
				);
			}
			await db.batch(queries);
			return { ok: true as const };
		}),

	// The invite link's page: what it's for. Public — opening it changes nothing.
	lookup: publicProcedure.input(z.object({ invitationId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const [inv] = (await db
			.select({
				email: interviewInvitations.email,
				status: interviewInvitations.status,
				jobTitle: job.title,
				companyName: organization.displayName,
				scheduledAt: interviews.scheduledAt,
			})
			.from(interviewInvitations)
			.innerJoin(interviews, eq(interviews.id, interviewInvitations.interviewId))
			.innerJoin(job, eq(job.id, interviews.jobId))
			.innerJoin(organization, eq(organization.id, job.organizationId))
			.where(and(eq(interviewInvitations.id, input.invitationId), eq(interviewInvitations.role, OUTSIDE_PANEL_ROLE)))
			.limit(1)) as AnyDb[];
		if (!inv) return { state: "invalid" as const };
		const mine = (context.session?.user.email ?? "").toLowerCase() === String(inv.email).toLowerCase();
		return {
			state: inviteState(inv.status, inv.scheduledAt),
			email: inv.email as string,
			mine,
			jobTitle: inv.jobTitle as string,
			companyName: inv.companyName as string,
			scheduledAt: inv.scheduledAt as string,
		};
	}),

	// Accept: signed in with the invited email → on that interview's panel.
	accept: protectedProcedure.input(z.object({ invitationId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const [inv] = (await db
			.select({
				id: interviewInvitations.id,
				interviewId: interviewInvitations.interviewId,
				email: interviewInvitations.email,
				status: interviewInvitations.status,
				scheduledAt: interviews.scheduledAt,
			})
			.from(interviewInvitations)
			.innerJoin(interviews, eq(interviews.id, interviewInvitations.interviewId))
			.where(and(eq(interviewInvitations.id, input.invitationId), eq(interviewInvitations.role, OUTSIDE_PANEL_ROLE)))
			.limit(1)) as AnyDb[];
		if (!inv) bad("This invitation has already been used or is no longer valid.");
		if ((context.session.user.email ?? "").toLowerCase() !== String(inv.email).toLowerCase()) {
			throw new ORPCError("FORBIDDEN", { message: `This invitation is for ${inv.email}. Sign in with that email to accept it.` });
		}
		if (inviteState(inv.status, inv.scheduledAt) === "expired") {
			bad("This invitation has expired — the interview has already started. Ask the company to invite you again.");
		}
		if (inv.status !== "accepted") {
			const [seat] = (await db
				.select({ id: interviewPanel.id })
				.from(interviewPanel)
				.where(and(eq(interviewPanel.interviewId, inv.interviewId), eq(interviewPanel.interviewerId, userId)))
				.limit(1)) as AnyDb[];
			const now = new Date().toISOString();
			await db.batch([
				...(seat
					? []
					: [
							db.insert(interviewPanel).values({
								id: crypto.randomUUID(),
								interviewId: inv.interviewId,
								interviewerId: userId,
								memberId: null,
								role: OUTSIDE_PANEL_ROLE,
							}),
						]),
				db.update(interviewInvitations).set({ status: "accepted", acceptedAt: now }).where(eq(interviewInvitations.id, inv.id)),
			]);
		}
		return { ok: true as const };
	}),

	// The outside interviewer's page: each interview they sit on — the
	// candidate's profile, the interview, and their own scorecard.
	mine: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const seats = await loadMySeats(db, userId);
		const out = [];
		for (const seat of seats) {
			const latest = (await loadLatestInterviews(db, seat.organizationId, [seat.applicationId])).get(seat.applicationId) ?? null;
			// Only the interview they were invited to, while it's the current one.
			if (!latest || latest.interviewId !== seat.interviewId) continue;
			const [profile, [feedback]] = await Promise.all([
				loadApplicantProfile(db, context.origin, seat.candidateId),
				db
					.select({ round: applicationFeedback.round, scores: applicationFeedback.scores, recommendation: applicationFeedback.recommendation, comment: applicationFeedback.comment })
					.from(applicationFeedback)
					.where(and(eq(applicationFeedback.applicationId, seat.applicationId), eq(applicationFeedback.panelistId, userId)))
					.limit(1) as Promise<AnyDb[]>,
			]);
			if (!profile) continue;
			const status = toPipelineStatus(seat.applicationStatus);
			out.push({
				interviewId: seat.interviewId as string,
				jobTitle: seat.jobTitle as string,
				companyName: seat.companyName as string,
				status,
				canEvaluate: ["interviewed", "evaluation", "evaluated"].includes(status),
				interview: latest.details,
				profile,
				myScorecard:
					feedback && feedback.round === latest.details.round && feedback.scores
						? {
								scores: feedback.scores as Record<string, number>,
								recommendation: feedback.recommendation as string,
								notes: (feedback.comment as string | null) ?? null,
							}
						: null,
			});
		}
		return out;
	}),

	// The outside interviewer's scorecard — same rules as the team's.
	submitScorecard: protectedProcedure
		.input(
			z.object({
				interviewId: z.string(),
				scores: z.record(z.string(), z.number()),
				recommendation: z.string(),
				notes: z.string().nullish(),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const scores = validateScorecard(input);
			const [seat] = await loadMySeats(db, userId, [input.interviewId]);
			if (!seat) notFound();
			const latest = (await loadLatestInterviews(db, seat.organizationId, [seat.applicationId])).get(seat.applicationId) ?? null;
			if (!latest || latest.interviewId !== seat.interviewId) bad("This interview has been replaced by a newer one.");
			if (!["interviewed", "evaluation", "evaluated"].includes(toPipelineStatus(seat.applicationStatus))) {
				bad("You can send your scorecard once the interview has taken place.");
			}
			const result = await saveEvaluation(db, {
				organizationId: seat.organizationId,
				applicationId: seat.applicationId,
				v1Status: seat.applicationStatus,
				round: latest.details.round,
				panel: latest.details.interviewerUserIds,
				userId,
				scores,
				recommendation: input.recommendation,
				notes: input.notes,
			});
			return { ok: true as const, status: result.status };
		}),
};
