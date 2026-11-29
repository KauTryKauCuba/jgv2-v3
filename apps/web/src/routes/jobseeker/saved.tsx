import { createFileRoute } from "@tanstack/react-router";
import { JobseekerSavedJobsView } from "@/components/dashboard/jobseeker-saved-jobs-view";
import { requireOnboarded } from "@/lib/route-guards";

// The redesign's Saved Jobs (src/app/jobseeker/saved/page.tsx).
export const Route = createFileRoute("/jobseeker/saved")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: JobseekerSavedJobsView,
});
