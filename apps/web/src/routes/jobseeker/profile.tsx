import { createFileRoute } from "@tanstack/react-router";
import { JobseekerProfilePage } from "@/components/dashboard/jobseeker-profile-page";
import { requireOnboarded } from "@/lib/route-guards";

// The redesign's My Profile (src/app/jobseeker/profile/page.tsx).
export const Route = createFileRoute("/jobseeker/profile")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: JobseekerProfilePage,
});
