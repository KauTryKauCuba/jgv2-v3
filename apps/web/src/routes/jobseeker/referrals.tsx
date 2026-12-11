import { createFileRoute } from "@tanstack/react-router";
import { JobseekerReferralsView } from "@/components/referrals/jobseeker-referrals-view";
import { requireOnboarded } from "@/lib/route-guards";

// v1's My Referrals (job-seeker/account), as a page of its own.
export const Route = createFileRoute("/jobseeker/referrals")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: JobseekerReferralsView,
});
