import { createFileRoute } from "@tanstack/react-router";
import { SuperadminJobseekersView } from "@/components/superadmin/superadmin-jobseekers-view";

// The redesign's src/app/superadmin/jobseekers/page.tsx. The admin check is
// on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/jobseekers")({
	component: SuperadminJobseekersView,
});
