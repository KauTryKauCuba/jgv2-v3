import { user } from "@jobgiga-app/db/schema/auth";
import { application, applicationFeedback, applicationStages } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, eq } from "drizzle-orm";
import { toPipelineStatus, toV1ApplicationStatus } from "../../shared/application-status";
import { EVALUATION_CRITERIA, isPanelEvaluationComplete, summarizeEvaluations } from "../../shared/interview-evaluation";
import { sqliteNow } from "../video-interviews/ai-interview";
import { applicationNotificationContext, jobNotificationRecipients, notify } from "../notifications/notify";
import { loadPanelEvaluations } from "./rows";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export const RECOMMENDATIONS = ["strong_hire", "hire", "no_hire", "strong_no_hire"] as const;

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}

/** Checks a scorecard: every score a whole 1–5 for a known criterion, and a known recommendation. */
export function validateScorecard(input: { scores: Record<string, number>; recommendation: string }) {
	const scores: Record<string, number> = {};
	for (const [key, raw] of Object.entries(input.scores)) {
		if (!(EVALUATION_CRITERIA as readonly string[]).includes(key) || !Number.isInteger(raw) || raw < 1 || raw > 5) {
			bad("Invalid scores.");
		}
		scores[key] = raw;
	}
	if (Object.keys(scores).length === 0) bad("Invalid scores.");
	if (!(RECOMMENDATIONS as readonly string[]).includes(input.recommendation)) bad("Invalid recommendation.");
	return scores;
}

/**
 * Saves one panelist's scorecard on v1's application_feedback row (one per
 * panelist), then moves the applicant from "evaluation" to "evaluated" once
 * the whole panel has scored — the redesign's PATCH …/evaluation. Shared by
 * the team (application.submitEvaluation) and outside interviewers
 * (outsideInterviewers.submitScorecard).
 */
export async function saveEvaluation(
	db: AnyDb,
	args: {
		organizationId: string;
		applicationId: string;
		v1Status: string;
		round: number;
		panel: string[];
		userId: string;
		scores: Record<string, number>;
		recommendation: string;
		notes: string | null | undefined;
	},
) {
	const values = Object.values(args.scores);
	const row = {
		round: args.round,
		scores: args.scores,
		recommendation: args.recommendation,
		comment: args.notes?.trim() || null,
		// v1's 1–5 rating: the scorecard's average, rounded.
		rating: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
	};
	const [before] = (await db
		.select({ id: applicationFeedback.id })
		.from(applicationFeedback)
		.where(and(eq(applicationFeedback.applicationId, args.applicationId), eq(applicationFeedback.panelistId, args.userId)))
		.limit(1)) as { id: string }[];
	await db
		.insert(applicationFeedback)
		.values({ id: crypto.randomUUID(), applicationId: args.applicationId, panelistId: args.userId, ...row })
		.onConflictDoUpdate({
			target: [applicationFeedback.applicationId, applicationFeedback.panelistId],
			set: { ...row, updatedAt: sqliteNow() },
		});

	const evaluations =
		(await loadPanelEvaluations(db, args.organizationId, new Map([[args.applicationId, args.round]]))).get(args.applicationId) ?? [];
	let status = toPipelineStatus(args.v1Status);
	// Only from "evaluation" itself, once every panelist has scored.
	if (status === "evaluation" && isPanelEvaluationComplete(args.panel, evaluations)) {
		const now = sqliteNow();
		await db.batch([
			db.update(application).set({ status: toV1ApplicationStatus("evaluated"), updatedAt: now }).where(eq(application.id, args.applicationId)),
			db.insert(applicationStages).values({
				id: crypto.randomUUID(),
				applicationId: args.applicationId,
				stageName: toV1ApplicationStatus("evaluated"),
				status: "completed",
				createdAt: now,
				updatedAt: now,
			}),
		]);
		status = "evaluated";
	}
	// v1's "Panel evaluation submitted" email: the hiring team hears about a
	// first scorecard (not later edits to it).
	if (!before) await tellTeamEvaluationSubmitted(db, args.applicationId, args.userId);
	return { evaluations, evaluation: summarizeEvaluations(evaluations), status };
}

async function tellTeamEvaluationSubmitted(db: AnyDb, applicationId: string, interviewerUserId: string) {
	const ctx = await applicationNotificationContext(db, applicationId);
	if (!ctx) return;
	const [who] = (await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, interviewerUserId)).limit(1)) as {
		name: string | null;
		email: string;
	}[];
	await notify(
		db,
		await jobNotificationRecipients(db, ctx.organizationId, ctx.jobId),
		"employer",
		{
			type: "evaluation_submitted",
			params: { interviewer: who?.name || who?.email || "An interviewer", applicant: ctx.applicantName, job: ctx.jobTitle },
			link: "/employer/applicants",
			jobId: ctx.jobId,
			applicationId,
		},
		{ exceptUserId: interviewerUserId },
	);
}
