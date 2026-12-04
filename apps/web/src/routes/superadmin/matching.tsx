import { createFileRoute } from "@tanstack/react-router";
import { SuperadminMatchingPage } from "@/components/superadmin/superadmin-matching-view";

// The redesign's src/app/superadmin/matching/page.tsx. The admin check is on
// the /superadmin layout route.
export const Route = createFileRoute("/superadmin/matching")({
	component: SuperadminMatchingPage,
});
