import { createFileRoute } from "@tanstack/react-router";
import { JobPostingDetailView } from "@/components/jobs/job-posting-detail-view";
import { requireOnboarded } from "@/lib/route-guards";

// The redesign's src/app/jobseeker/jobs/[slug]/page.tsx: a live posting's
// own page for a signed-in, onboarded jobseeker (anyone else goes to
// /jobseeker, or to onboarding first). Closed, draft, pending, rejected and
// flagged postings have no page.
export const Route = createFileRoute("/jobseeker/jobs/$slug")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: JobPostingPage,
});

function JobPostingPage() {
	const { slug } = Route.useParams();
	return <JobPostingDetailView slug={slug} />;
}
