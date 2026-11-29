import { createFileRoute } from "@tanstack/react-router";
import { ResumeReviewView } from "@/components/jobseeker-tools/resume-review-view";
import { requireOnboarded } from "@/lib/route-guards";

// The redesign's Resume Review (src/app/jobseeker/resume-review/page.tsx).
export const Route = createFileRoute("/jobseeker/resume-review")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: ResumeReviewView,
});
