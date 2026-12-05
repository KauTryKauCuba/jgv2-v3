import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { EmployerDashboardShell } from "@/components/dashboard/employer-dashboard-shell";
import { SupportView } from "@/components/support/support-view";
import { requireOnboarded } from "@/lib/route-guards";

// v1's hr-manager/support and panel/support: every team role can open it.
export const Route = createFileRoute("/employer/support")({
	beforeLoad: async () => {
		await requireOnboarded("employer");
	},
	component: EmployerSupportPage,
});

function EmployerSupportPage() {
	const { t } = useTranslation("common");
	return (
		<EmployerDashboardShell active="support" heading={t("support.heading")} subheading={t("support.subheading")}>
			<SupportView />
		</EmployerDashboardShell>
	);
}
