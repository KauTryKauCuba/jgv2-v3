import { createFileRoute } from "@tanstack/react-router";
import { SuperadminAdminsView } from "@/components/superadmin/superadmin-admins-view";

// The redesign's src/app/superadmin/admins/page.tsx. The admin check is on
// the /superadmin layout route.
export const Route = createFileRoute("/superadmin/admins")({
	component: SuperadminAdminsView,
});
