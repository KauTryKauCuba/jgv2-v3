import { createFileRoute } from "@tanstack/react-router";
import { SuperadminApplicationsView } from "@/components/superadmin/superadmin-applications-view";

// v1's admin/jobseeker-applications: how many applications, by date, company and job. The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/applications")({
	component: SuperadminApplicationsView,
});
