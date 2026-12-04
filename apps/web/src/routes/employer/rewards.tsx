import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { EmployerDashboardShell } from "@/components/dashboard/employer-dashboard-shell";
import { MyRewardsList } from "@/components/rewards/my-rewards-list";
import { requireOnboarded } from "@/lib/route-guards";
import { orpc } from "@/utils/orpc";

// The redesign's src/app/employer/rewards/page.tsx. Rewards belong to the
// person, not the company — so every team role can open it.
export const Route = createFileRoute("/employer/rewards")({
	beforeLoad: async () => {
		await requireOnboarded("employer");
	},
	component: EmployerRewardsPage,
});

function EmployerRewardsPage() {
	const { t } = useTranslation("common");
	const rewardsQuery = useQuery({ ...orpc.rewards.mine.queryOptions({ input: { audience: "employer" } }), staleTime: 0 });
	return (
		<EmployerDashboardShell active="rewards" heading={t("rewards.heading")} subheading={t("rewards.subheading")}>
			{rewardsQuery.isPending ? (
				<p className="rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
			) : (
				<MyRewardsList rewards={rewardsQuery.data ?? []} accent="teal" />
			)}
		</EmployerDashboardShell>
	);
}
