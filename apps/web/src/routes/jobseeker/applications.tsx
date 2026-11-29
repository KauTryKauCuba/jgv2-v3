import { createFileRoute } from "@tanstack/react-router";
import { JobseekerApplicationsView } from "@/components/dashboard/jobseeker-applications-view";
import { requireOnboarded } from "@/lib/route-guards";

// The redesign's My Applications (src/app/jobseeker/applications/page.tsx).
export const Route = createFileRoute("/jobseeker/applications")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: JobseekerApplicationsView,
});
