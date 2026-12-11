import { createFileRoute } from "@tanstack/react-router";
import { SuperadminForumView } from "@/components/superadmin/superadmin-forum-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/forum")({
	component: SuperadminForumView,
});
