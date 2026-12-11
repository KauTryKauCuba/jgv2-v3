import { createFileRoute } from "@tanstack/react-router";
import { SuperadminPromosView } from "@/components/superadmin/superadmin-promos-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/promos")({
	component: SuperadminPromosView,
});
