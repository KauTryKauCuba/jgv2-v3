import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { MessagesView } from "@/components/chat/messages-view";
import { JobseekerDashboardShell } from "@/components/dashboard/jobseeker-dashboard-shell";
import { requireOnboarded } from "@/lib/route-guards";

// v1's job-seeker/chat. ?c=<id> opens that chat.
export const Route = createFileRoute("/jobseeker/messages")({
	validateSearch: (search: Record<string, unknown>): { c?: number } => {
		const c = Number(search.c);
		return Number.isInteger(c) && c > 0 ? { c } : {};
	},
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: MessagesPage,
});

function MessagesPage() {
	const { t } = useTranslation("common");
	const { c } = Route.useSearch();
	return (
		<JobseekerDashboardShell active="messages" heading={t("chat.heading")} subheading={t("chat.subheading.jobseeker")}>
			<MessagesView side="jobseeker" initialId={c ?? null} />
		</JobseekerDashboardShell>
	);
}
