import { createFileRoute } from "@tanstack/react-router";
import { SuperadminWelcomeView } from "@/components/superadmin/superadmin-welcome-view";

// The redesign's src/app/superadmin/welcome-popup/page.tsx. The admin check
// is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/welcome-popup")({
	component: SuperadminWelcomeView,
});
