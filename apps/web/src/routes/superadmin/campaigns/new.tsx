import { createFileRoute } from "@tanstack/react-router";
import { SuperadminCampaignPage } from "@/components/campaigns/superadmin-campaign-view";

// The redesign's src/app/superadmin/campaigns/new/page.tsx: the step-by-step
// setup for a brand-new campaign (it's created on the first "Next").
export const Route = createFileRoute("/superadmin/campaigns/new")({
	component: () => <SuperadminCampaignPage id={null} />,
});
