import { createFileRoute } from "@tanstack/react-router";
import { ResumeDesignerPage } from "@/components/jobseeker-tools/resume-designer-view";
import { requireOnboarded } from "@/lib/route-guards";

// The redesign's Resume Designer (src/app/jobseeker/resume-designer/page.tsx).
export const Route = createFileRoute("/jobseeker/resume-designer")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: ResumeDesignerPage,
});
