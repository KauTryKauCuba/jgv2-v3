import { createFileRoute } from "@tanstack/react-router";
import { SuperadminCampaignPage } from "@/components/campaigns/superadmin-campaign-view";

// The redesign's src/app/superadmin/campaigns/[id]/page.tsx.
export const Route = createFileRoute("/superadmin/campaigns/$id")({
	component: SuperadminCampaignRoute,
});

function SuperadminCampaignRoute() {
	const { id } = Route.useParams();
	return <SuperadminCampaignPage id={id} />;
}
