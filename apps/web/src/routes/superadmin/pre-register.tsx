import { createFileRoute } from "@tanstack/react-router";
import { SuperadminPreRegisterView } from "@/components/superadmin/superadmin-pre-register-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/pre-register")({
	component: SuperadminPreRegisterView,
});
