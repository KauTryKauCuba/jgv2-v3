import { notifications } from "@jobgiga-app/db/schema/notifications";
import { and, eq } from "drizzle-orm";
import { jobAlertMatches } from "../superadmin/match-map";
import { notify } from "./notify";

// The redesign's lib/job-alerts.ts: when a posting goes live (superadmin
// approval), every jobseeker with alerts on whose profile is a strong,
// eligible match — and who hasn't applied — gets a bell notification
// linking to the job. Never throws: alerts failing must not fail the approval.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export async function sendJobAlertsForPosting(db: AnyDb, origin: string, jobId: string) {
	try {
		const found = await jobAlertMatches(db, origin, jobId);
		if (!found) return;
		const link = `/jobseeker/jobs/${found.posting.slug}`;
		// Editing a live posting sends it back through review — re-approval
		// must not alert the same people about the same job twice.
		const alerted = new Set(
			(
				(await db
					.select({ userId: notifications.userId })
					.from(notifications)
					.where(and(eq(notifications.type, "job_alert"), eq(notifications.jobId, jobId)))) as { userId: string }[]
			).map((n) => n.userId),
		);
		// Grouped by score so each person's message shows their own %.
		const byScore = new Map<number, string[]>();
		for (const m of found.matches) {
			if (alerted.has(m.userId)) continue;
			byScore.set(m.score, [...(byScore.get(m.score) ?? []), m.userId]);
		}
		for (const [score, userIds] of byScore) {
			await notify(db, userIds, "jobseeker", {
				type: "job_alert",
				params: {
					score,
					job: found.posting.title,
					company: found.companyName,
					place: found.posting.location ? ` · ${found.posting.location}` : "",
				},
				link,
				jobId,
			});
		}
	} catch (err) {
		console.error("Failed to send job alerts", err);
	}
}
