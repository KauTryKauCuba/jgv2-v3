import { createFileRoute } from "@tanstack/react-router";
import { SuperadminReferralsView } from "@/components/superadmin/superadmin-referrals-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/referrals")({
	component: SuperadminReferralsView,
});
