import { createFileRoute } from "@tanstack/react-router";
import { SuperadminAuditLogsView } from "@/components/superadmin/superadmin-audit-logs-view";

// v1's admin/audit-logs: who did what, when. The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/audit-logs")({
	component: SuperadminAuditLogsView,
});
