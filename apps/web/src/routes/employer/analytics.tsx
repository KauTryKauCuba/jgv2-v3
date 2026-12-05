import { createFileRoute } from "@tanstack/react-router";
import { AnalyticsView } from "@/components/analytics/analytics-view";
import { redirectPanelMember, requireOnboarded } from "@/lib/route-guards";

// v1's hr-manager/analytics + score-board. Owners, Admins and Hiring
// managers (their own jobs); a Panel member goes to Interviews.
export const Route = createFileRoute("/employer/analytics")({
	beforeLoad: async () => {
		await requireOnboarded("employer");
		await redirectPanelMember();
	},
	component: AnalyticsView,
});
