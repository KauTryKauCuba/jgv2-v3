import { createFileRoute } from "@tanstack/react-router";
import { InterviewerView } from "@/components/outside-interviewers/interviewer-view";
import { requireAuth } from "@/lib/route-guards";

// An outside interviewer's page: only the interviews they were invited to.
// Signed in is enough — they don't onboard or join the company's team.
export const Route = createFileRoute("/interviewer")({
	beforeLoad: async () => {
		await requireAuth("employer");
	},
	component: InterviewerView,
});
