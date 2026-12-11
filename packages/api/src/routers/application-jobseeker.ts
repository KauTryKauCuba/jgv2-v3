import { organization } from "@jobgiga-app/db/schema/auth";
import { cities } from "@jobgiga-app/db/schema/cities";
import { CANDIDATE_RESPONSE, INTERVIEW_RESULT, interviewPanel, interviews } from "@jobgiga-app/db/schema/interviews";
import { APPLICATION_STATUS, application, applicationStages, job } from "@jobgiga-app/db/schema/jobs";
import { states } from "@jobgiga-app/db/schema/states";
import { AI_INTERVIEW_STATUS, aiInterviews } from "@jobgiga-app/db/schema/video-interviews";
import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { type InterviewResponseStatus, toInterviewResponse } from "../lib/applicants/rows";
import { inChunks, jobLocation, loadApplicationEvents, loadEmployerResponsiveness } from "../lib/jobs/queries";
import { toInterviewMode, toIso, toPipelineStatus } from "../shared/application-status";
import { applicationNotificationContext, jobNotificationRecipients, notify } from "../lib/notifications/notify";
import type { NotificationType } from "../shared/notifications";
import { loadFormSettings } from "../lib/application-form/sections";
import { applicationFormState } from "../lib/application-form/state";

const RESPONSE_NOTIFICATION: Record<string, NotificationType> = {
	[CANDIDATE_RESPONSE.ACCEPTED]: "interview_accepted",
	[CANDIDATE_RESPONSE.DECLINED]: "interview_declined",
	[CANDIDATE_RESPONSE.RESCHEDULE_REQUESTED]: "interview_reschedule",
};

// The jobseeker's side of v1's application router: the redesign's My
// Applications page (src/app/jobseeker/applications/page.tsx) and its
// api/jobseeker/applications/[id]/{interview-response,attendance} routes,
// on v1's tables:
// - application              → the row (status mapped to the redesign's step)
// - application_stages       → the history behind the progress tracker
// - interviews (latest)      → interviewDetails; the round is its place in that
//                              application's interviews, oldest first (same
//                              as the employer's lib/applicants/rows.ts)
// - interviews.candidate_response              → the jobseeker's reply
// - interviews.jobseeker_confirmed_attendance  → "I attended this interview"
// The employer reads the same columns (toInterviewResponse), so a reply
// shows on Applicants, Interviews and the dashboard straight away.
// Not ported: the redesign's notifications to the panel / hiring team (v3
// has no notifications yet) and the AI interview card (no AI interviews).

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

const sqliteNow = () => new Date().toISOString().replace("T", " ").slice(0, 19);

/** What My Applications shows of an application's latest interview. */
export type JobseekerInterviewDetails = {
	round: number;
	mode: "onsite" | "online" | "phone";
	scheduledAt: string;
	durationMinutes: number | null;
	location: string | null;
	meetingLink: string | null;
	notes: string | null;
};

type LatestInterview = {
	interviewId: string;
	details: JobseekerInterviewDetails;
	response: InterviewResponseStatus;
	confirmed: boolean;
};

/** Each application's latest interview (oldest first → the last one wins). */
async function loadMyLatestInterviews(db: AnyDb, userId: string, applicationIds: string[]) {
	const rows = (await inChunks(applicationIds, (chunk) =>
		db
			.select({
				id: interviews.id,
				applicationId: interviews.applicationId,
				scheduledAt: interviews.scheduledAt,
				interviewDuration: interviews.interviewDuration,
				interviewType: interviews.interviewType,
				location: interviews.location,
				meetingLink: interviews.meetingLink,
				remarks: interviews.remarks,
				result: interviews.result,
				candidateResponse: interviews.candidateResponse,
				jobseekerConfirmedAttendance: interviews.jobseekerConfirmedAttendance,
			})
			.from(interviews)
			.where(and(inArray(interviews.applicationId, chunk), eq(interviews.candidateId, userId)))
			.orderBy(asc(interviews.createdAt)),
	)) as AnyDb[];
	const out = new Map<string, LatestInterview>();
	const rounds = new Map<string, number>();
	for (const row of rows) {
		const round = (rounds.get(row.applicationId) ?? 0) + 1;
		rounds.set(row.applicationId, round);
		out.set(row.applicationId, {
			interviewId: row.id,
			details: {
				round,
				mode: toInterviewMode(row.interviewType),
				scheduledAt: toIso(row.scheduledAt),
				durationMinutes: row.interviewDuration ?? null,
				location: row.location ?? null,
				meetingLink: row.meetingLink ?? null,
				notes: row.remarks ?? null,
			},
			response: toInterviewResponse(row.result, row.candidateResponse),
			confirmed: Boolean(row.jobseekerConfirmedAttendance),
		});
	}
	return out;
}

/** The signed-in jobseeker's own application, with its step and latest interview — or NOT_FOUND. */
async function loadOwnApplication(db: AnyDb, userId: string, applicationId: string) {
	const [row] = (await db
		.select({ id: application.id, status: application.status })
		.from(application)
		.where(and(eq(application.id, applicationId), eq(application.userId, userId)))
		.limit(1)) as AnyDb[];
	if (!row) throw new ORPCError("NOT_FOUND", { message: "Not found." });
	const latest = (await loadMyLatestInterviews(db, userId, [applicationId])).get(applicationId) ?? null;
	return { status: toPipelineStatus(row.status), latest };
}

export const applicationJobseekerProcedures = {
	// The signed-in jobseeker's applications, newest first, each with its
	// history (for the progress tracker), its latest interview and the
	// company's typical reply time. Status comes back as the redesign's
	// pipeline step (see shared/application-status.ts).
	myApplications: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const rows = (await db
			.select({
				id: application.id,
				status: application.status,
				dateApplied: application.dateApplied,
				jobId: job.id,
				slug: job.slug,
				title: job.title,
				address: job.address,
				locationText: job.location,
				cityName: cities.name,
				stateName: states.name,
				organizationId: job.organizationId,
				companyName: organization.displayName,
				hasForm: sql<number>`"application"."application_form_data" is not null`,
			})
			.from(application)
			.innerJoin(job, eq(job.id, application.jobId))
			.innerJoin(organization, eq(organization.id, job.organizationId))
			.leftJoin(cities, eq(cities.id, job.cityId))
			.leftJoin(states, eq(states.id, job.stateId))
			.where(eq(application.userId, userId))
			// rowid: newest first even within the same second.
			.orderBy(desc(application.dateApplied), desc(sql`"application".rowid`))) as AnyDb[];
		const ids = rows.map((r) => r.id as string);
		const [events, latestInterviews, responsiveness, formSettings] = await Promise.all([
			loadApplicationEvents(db, ids),
			loadMyLatestInterviews(db, userId, ids),
			loadEmployerResponsiveness(
				db,
				rows.map((r) => r.organizationId as string),
			),
			loadFormSettings(
				db,
				rows.map((r) => r.organizationId as string),
			),
		]);
		return rows.map((r) => {
			const interview = latestInterviews.get(r.id) ?? null;
			return {
				application: {
					id: r.id as string,
					status: toPipelineStatus(r.status),
					appliedAt: toIso(r.dateApplied),
					interviewDetails: interview?.details ?? null,
					interviewResponseStatus: interview?.response ?? null,
					jobseekerConfirmedAttendance: interview?.confirmed ?? false,
					// v1's Job Application Form: "todo" once invited to interview.
					applicationForm: applicationFormState({
						pipelineStatus: toPipelineStatus(r.status),
						interviewResponse: interview?.response ?? null,
						hasData: Boolean(r.hasForm),
						enabledCount: (formSettings.get(r.organizationId) ?? []).filter((f) => f.enabled).length,
					}),
				},
				posting: {
					id: r.jobId as string,
					slug: (r.slug as string | null) ?? null,
					title: r.title as string,
					location: jobLocation(r),
				},
				companyName: r.companyName as string,
				events: events.get(r.id) ?? [],
				responsiveness: responsiveness.get(r.organizationId) ?? null,
			};
		});
	}),

	// The redesign's PATCH /api/jobseeker/applications/[id]/interview-response:
	// accept, decline or ask to reschedule. Only while the application is at
	// the interview step and the invite still waits for a reply — an answer
	// already given (or the employer's attended / no-show mark) can't be
	// changed from here. A (re)schedule by the employer resets it to pending.
	respondToInterview: protectedProcedure
		.input(
			z.object({
				applicationId: z.string(),
				response: z.enum([
					CANDIDATE_RESPONSE.ACCEPTED,
					CANDIDATE_RESPONSE.DECLINED,
					CANDIDATE_RESPONSE.RESCHEDULE_REQUESTED,
				]),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const { status, latest } = await loadOwnApplication(db, userId, input.applicationId);
			if (status !== "interview" || !latest || latest.response !== "pending") {
				throw new ORPCError("BAD_REQUEST", { message: "This interview invite can't be responded to right now." });
			}
			await db.batch([
				db.update(interviews).set({ candidateResponse: input.response }).where(eq(interviews.id, latest.interviewId)),
				db.update(application).set({ updatedAt: sqliteNow() }).where(eq(application.id, input.applicationId)),
			]);
			// Tell whoever's running the interview — the panel if there is one,
			// otherwise the job's hiring team (Owners/Admins and its Hiring managers).
			const ctx = await applicationNotificationContext(db, input.applicationId);
			if (ctx) {
				const panel = (
					(await db
						.select({ userId: interviewPanel.interviewerId })
						.from(interviewPanel)
						.where(eq(interviewPanel.interviewId, latest.interviewId))) as { userId: string | null }[]
				)
					.map((p) => p.userId)
					.filter((id): id is string => !!id);
				const recipients = panel.length > 0 ? panel : await jobNotificationRecipients(db, ctx.organizationId, ctx.jobId);
				await notify(db, recipients, "employer", {
					type: RESPONSE_NOTIFICATION[input.response]!,
					params: { applicant: ctx.applicantName, job: ctx.jobTitle },
					link: "/employer/interviews",
					jobId: ctx.jobId,
					applicationId: ctx.applicationId,
				});
			}
			return { interviewResponseStatus: input.response as InterviewResponseStatus };
		}),

	// The redesign's PATCH /api/jobseeker/applications/[id]/attendance: the
	// jobseeker's own "I attended this interview". The employer's "Start
	// evaluation" waits for it (applicant-detail-modal.tsx). Allowed at the
	// interview or interviewed step unless they declined; the employer's
	// attended / no-show mark doesn't block it.
	confirmAttendance: protectedProcedure
		.input(z.object({ applicationId: z.string() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const { status, latest } = await loadOwnApplication(db, userId, input.applicationId);
			if ((status !== "interview" && status !== "interviewed") || !latest || latest.response === "declined") {
				throw new ORPCError("BAD_REQUEST", { message: "This interview can't be confirmed right now." });
			}
			await db.batch([
				db.update(interviews).set({ jobseekerConfirmedAttendance: true }).where(eq(interviews.id, latest.interviewId)),
				db.update(application).set({ updatedAt: sqliteNow() }).where(eq(application.id, input.applicationId)),
			]);
			return { jobseekerConfirmedAttendance: true as const };
		}),

	// v1's application.withdraw (same name and input). v1 deletes the row so
	// the jobseeker can apply again; v3 keeps it as "withdrawn", so the
	// employer still sees what happened, and Apply reopens it (see
	// application-apply.ts). Not once it's decided: hired, rejected or
	// already withdrawn.
	withdraw: protectedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const { status } = await loadOwnApplication(db, userId, input.id);
		if (status === "hired" || status === "rejected" || status === "withdrawn") {
			throw new ORPCError("BAD_REQUEST", { message: "This application can't be withdrawn any more." });
		}
		const now = sqliteNow();
		await db.batch([
			db
				.update(application)
				.set({ status: APPLICATION_STATUS.WITHDRAWN, updatedAt: now })
				.where(and(eq(application.id, input.id), eq(application.userId, userId))),
			db.insert(applicationStages).values({
				id: crypto.randomUUID(),
				applicationId: input.id,
				stageName: APPLICATION_STATUS.WITHDRAWN,
				status: "active",
				createdAt: now,
				updatedAt: now,
			}),
			// An interview still to come won't happen, and an open AI interview closes.
			db
				.update(interviews)
				.set({ candidateResponse: CANDIDATE_RESPONSE.DECLINED })
				.where(
					and(
						eq(interviews.applicationId, input.id),
						eq(interviews.result, INTERVIEW_RESULT.PENDING),
						gt(interviews.scheduledAt, new Date().toISOString()),
					),
				),
			db
				.update(aiInterviews)
				.set({ status: AI_INTERVIEW_STATUS.CANCELLED, updatedAt: now })
				.where(
					and(
						eq(aiInterviews.applicationId, input.id),
						inArray(aiInterviews.status, [AI_INTERVIEW_STATUS.INVITED, AI_INTERVIEW_STATUS.IN_PROGRESS]),
					),
				),
		]);
		const ctx = await applicationNotificationContext(db, input.id);
		if (ctx) {
			await notify(db, await jobNotificationRecipients(db, ctx.organizationId, ctx.jobId), "employer", {
				type: "application_withdrawn",
				params: { applicant: ctx.applicantName, job: ctx.jobTitle },
				link: `/employer/applicants?jobId=${ctx.jobId}`,
				jobId: ctx.jobId,
				applicationId: ctx.applicationId,
			});
		}
		return { success: true as const };
	}),
};
