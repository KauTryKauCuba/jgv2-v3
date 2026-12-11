import { createFileRoute } from "@tanstack/react-router";
import { SuperadminBonanzaView } from "@/components/superadmin/superadmin-bonanza-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/bonanza")({
	component: SuperadminBonanzaView,
});
