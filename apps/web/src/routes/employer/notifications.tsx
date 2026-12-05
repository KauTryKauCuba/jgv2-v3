import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { EmployerDashboardShell } from "@/components/dashboard/employer-dashboard-shell";
import { NotificationsPageView } from "@/components/notifications/notifications-page-view";
import { requireOnboarded } from "@/lib/route-guards";

// v1's hr-manager/notification page: every message for this side, reached from the
// bell's "View all". Every team role can open it.
export const Route = createFileRoute("/employer/notifications")({
	beforeLoad: async () => {
		await requireOnboarded("employer");
	},
	component: NotificationsPage,
});

function NotificationsPage() {
	const { t } = useTranslation("common");
	return (
		<EmployerDashboardShell active="notifications" heading={t("notifications.page.heading")} subheading={t("notifications.page.subheading")}>
			<NotificationsPageView audience="employer" />
		</EmployerDashboardShell>
	);
}
