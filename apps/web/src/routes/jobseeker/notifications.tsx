import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { JobseekerDashboardShell } from "@/components/dashboard/jobseeker-dashboard-shell";
import { NotificationsPageView } from "@/components/notifications/notifications-page-view";
import { requireOnboarded } from "@/lib/route-guards";

// v1's job-seeker/notification page: every message for this side, reached from the
// bell's "View all". Every team role can open it.
export const Route = createFileRoute("/jobseeker/notifications")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: NotificationsPage,
});

function NotificationsPage() {
	const { t } = useTranslation("common");
	return (
		<JobseekerDashboardShell active="notifications" heading={t("notifications.page.heading")} subheading={t("notifications.page.subheading")}>
			<NotificationsPageView audience="jobseeker" />
		</JobseekerDashboardShell>
	);
}
