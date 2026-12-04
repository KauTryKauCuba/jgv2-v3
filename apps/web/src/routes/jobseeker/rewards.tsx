import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { JobseekerDashboardShell } from "@/components/dashboard/jobseeker-dashboard-shell";
import { MyRewardsList } from "@/components/rewards/my-rewards-list";
import { requireOnboarded } from "@/lib/route-guards";
import { orpc } from "@/utils/orpc";

// The redesign's src/app/jobseeker/rewards/page.tsx.
export const Route = createFileRoute("/jobseeker/rewards")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: JobseekerRewardsPage,
});

function JobseekerRewardsPage() {
	const { t } = useTranslation("common");
	const rewardsQuery = useQuery({ ...orpc.rewards.mine.queryOptions({ input: { audience: "jobseeker" } }), staleTime: 0 });
	const resumeQuery = useQuery(orpc.jobseeker.myResume.queryOptions());
	return (
		<JobseekerDashboardShell
			active="rewards"
			heading={t("rewards.heading")}
			subheading={t("rewards.subheading")}
			resume={resumeQuery.data ?? null}
		>
			{rewardsQuery.isPending ? (
				<p className="rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
			) : (
				<MyRewardsList rewards={rewardsQuery.data ?? []} accent="gold" />
			)}
		</JobseekerDashboardShell>
	);
}
