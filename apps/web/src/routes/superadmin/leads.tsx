import { createFileRoute } from "@tanstack/react-router";
import { SuperadminLeadsView } from "@/components/superadmin/superadmin-leads-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/leads")({
	component: SuperadminLeadsView,
});
