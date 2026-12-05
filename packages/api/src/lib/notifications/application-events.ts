import type { NotificationType } from "../../shared/notifications";
import { applicationNotificationContext, notify } from "./notify";

// The redesign's sendStatusNotifications + notifyJobseekerOfStatus (its
// employer/applications/[id] route and lib/notifications.ts).

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// What a jobseeker is told when their application moves — only the moves
// worth interrupting someone for (internal steps like "evaluation" aren't).
const JOBSEEKER_STATUS_TYPE: Partial<Record<string, NotificationType>> = {
	shortlisted: "application_shortlisted",
	interview: "interview_scheduled",
	offer: "application_offer",
	hired: "application_hired",
	rejected: "application_rejected",
};

/**
 * Who hears about a stage move:
 * - the candidate, for moves worth telling them about (incl. a reschedule);
 * - interviewers newly added to the panel;
 * - the panel, when the evaluation step starts and their scorecards are due.
 * The person making the change is never told about their own action.
 */
export async function sendStatusNotifications(
	db: AnyDb,
	change: {
		applicationId: string;
		actorUserId: string;
		fromStatus: string;
		toStatus: string;
		previousPanel: string[];
		newDetails: { round: number; scheduledAt: string; interviewerUserIds: string[] } | null;
		evaluationPanel: string[];
	},
) {
	const ctx = await applicationNotificationContext(db, change.applicationId);
	if (!ctx) return;
	const base = { jobId: ctx.jobId, applicationId: ctx.applicationId };

	const rescheduled = change.toStatus === "interview" && change.fromStatus === "interview" && !!change.newDetails;
	if (change.fromStatus !== change.toStatus || rescheduled) {
		const type = rescheduled ? "interview_rescheduled" : JOBSEEKER_STATUS_TYPE[change.toStatus];
		if (type) {
			await notify(db, [ctx.jobseekerUserId], "jobseeker", {
				type,
				params: { job: ctx.jobTitle, company: ctx.companyName },
				link: "/jobseeker/applications",
				...base,
			});
		}
	}

	if (change.newDetails) {
		const added = change.newDetails.interviewerUserIds.filter((id) => !change.previousPanel.includes(id));
		await notify(
			db,
			added,
			"employer",
			{
				type: "added_to_panel",
				params: {
					applicant: ctx.applicantName,
					job: ctx.jobTitle,
					round: change.newDetails.round,
					interviewAt: change.newDetails.scheduledAt,
				},
				link: "/employer/interviews",
				...base,
			},
			{ exceptUserId: change.actorUserId },
		);
	}

	if (change.toStatus === "evaluation" && change.fromStatus !== "evaluation") {
		await notify(
			db,
			change.evaluationPanel,
			"employer",
			{
				type: "evaluation_due",
				params: { applicant: ctx.applicantName, job: ctx.jobTitle },
				link: "/employer/interviews",
				...base,
			},
			{ exceptUserId: change.actorUserId },
		);
	}
}
