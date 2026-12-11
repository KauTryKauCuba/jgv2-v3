import { createFileRoute } from "@tanstack/react-router";
import { JobseekerGigalearnView } from "@/components/learn/jobseeker-gigalearn-view";
import { requireOnboarded } from "@/lib/route-guards";

// v1's job-seeker/my-gigalearn (its own page per class became ?class=…).
export const Route = createFileRoute("/jobseeker/gigalearn")({
	validateSearch: (search: Record<string, unknown>): { class?: string } => (typeof search.class === "string" ? { class: search.class } : {}),
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: GigalearnPage,
});

function GigalearnPage() {
	const search = Route.useSearch();
	return <JobseekerGigalearnView open={search.class} />;
}
