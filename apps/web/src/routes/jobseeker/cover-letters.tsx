import { createFileRoute } from "@tanstack/react-router";
import { CoverLetterGeneratorView } from "@/components/jobseeker-tools/cover-letter-generator-view";
import { requireOnboarded } from "@/lib/route-guards";

// The redesign's Cover Letters (src/app/jobseeker/cover-letters/page.tsx).
export const Route = createFileRoute("/jobseeker/cover-letters")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: CoverLetterGeneratorView,
});
