import { createFileRoute } from "@tanstack/react-router";
import { SuperadminThemesView } from "@/components/superadmin/superadmin-themes-view";

// The redesign's src/app/superadmin/themes/page.tsx. The admin check is on
// the /superadmin layout route.
export const Route = createFileRoute("/superadmin/themes")({
	component: SuperadminThemesView,
});
