import { createFileRoute } from "@tanstack/react-router";
import { EmployerReferralsView } from "@/components/referrals/employer-referrals-view";
import { redirectScopedTeammate, requireOnboarded } from "@/lib/route-guards";

// v1's My Company → Referral and Request commission. Owners and Admins only,
// like the Tools menu that leads here.
export const Route = createFileRoute("/employer/refer")({
	beforeLoad: async () => {
		await requireOnboarded("employer");
		await redirectScopedTeammate();
	},
	component: EmployerReferralsView,
});
