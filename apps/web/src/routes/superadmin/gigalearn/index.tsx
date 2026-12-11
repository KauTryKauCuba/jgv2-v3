import { createFileRoute } from "@tanstack/react-router";
import { SuperadminGigalearnView } from "@/components/superadmin/superadmin-gigalearn-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/gigalearn/")({
	component: SuperadminGigalearnView,
});
