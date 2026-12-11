import { createFileRoute } from "@tanstack/react-router";
import { SuperadminPushView } from "@/components/superadmin/superadmin-push-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/push")({
	component: SuperadminPushView,
});
