import { createFileRoute } from "@tanstack/react-router";
import { SuperadminCampaignsView } from "@/components/campaigns/superadmin-campaigns-view";

// The redesign's src/app/superadmin/campaigns/page.tsx. The admin check is
// on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/campaigns/")({
	component: SuperadminCampaignsView,
});
