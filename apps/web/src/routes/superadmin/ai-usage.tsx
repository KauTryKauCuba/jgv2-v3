import { createFileRoute } from "@tanstack/react-router";
import { AI_USAGE_RANGES, type AiUsageRange, SuperadminAiUsageView } from "@/components/superadmin/superadmin-ai-usage-view";

// The redesign's src/app/superadmin/ai-usage/page.tsx: `?days=7|30|90`
// (30 by default). The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/ai-usage")({
	validateSearch: (search: Record<string, unknown>): { days?: AiUsageRange } => {
		const days = Number(search.days);
		return { days: (AI_USAGE_RANGES as readonly number[]).includes(days) && days !== 30 ? (days as AiUsageRange) : undefined };
	},
	component: SuperadminAiUsageRoute,
});

function SuperadminAiUsageRoute() {
	const { days } = Route.useSearch();
	return <SuperadminAiUsageView days={days ?? 30} />;
}
