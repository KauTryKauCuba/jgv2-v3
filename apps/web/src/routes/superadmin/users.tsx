import { createFileRoute } from "@tanstack/react-router";
import { SuperadminUsersView } from "@/components/superadmin/superadmin-users-view";

// v1's admin/users: every account, and banning. The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/users")({
	component: SuperadminUsersView,
});
