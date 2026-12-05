import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { MessagesView } from "@/components/chat/messages-view";
import { EmployerDashboardShell } from "@/components/dashboard/employer-dashboard-shell";
import { redirectPanelMember, requireOnboarded } from "@/lib/route-guards";

// v1's hr-manager/chat. ?c=<id> opens that chat.
export const Route = createFileRoute("/employer/messages")({
	validateSearch: (search: Record<string, unknown>): { c?: number } => {
		const c = Number(search.c);
		return Number.isInteger(c) && c > 0 ? { c } : {};
	},
	beforeLoad: async () => {
		await requireOnboarded("employer");
		await redirectPanelMember();
	},
	component: MessagesPage,
});

function MessagesPage() {
	const { t } = useTranslation("common");
	const { c } = Route.useSearch();
	return (
		<EmployerDashboardShell active="messages" heading={t("chat.heading")} subheading={t("chat.subheading.employer")}>
			<MessagesView side="employer" initialId={c ?? null} />
		</EmployerDashboardShell>
	);
}
