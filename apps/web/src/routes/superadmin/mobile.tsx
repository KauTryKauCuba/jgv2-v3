import { createFileRoute } from "@tanstack/react-router";
import { SuperadminMobileView } from "@/components/superadmin/superadmin-mobile-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/mobile")({
	component: SuperadminMobileView,
});
