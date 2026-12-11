import { createFileRoute, redirect } from "@tanstack/react-router";
import { toast } from "sonner";
import i18n from "@/i18n";
import { authClient } from "@/lib/auth-client";
import { referralRoleOf, rememberReferralCode } from "@/lib/referral-code";

// v1's /ref/<code>: a referral link. Keeps the code for when they sign up,
// and shows them the side it's for. Someone already signed in as a jobseeker
// goes to My Referrals, where they can still use it.
export const Route = createFileRoute("/ref/$referralCode")({
	beforeLoad: async ({ params }) => {
		const code = params.referralCode.trim().toUpperCase();
		const role = referralRoleOf(code);
		rememberReferralCode(code);
		if (role === "jobseeker") {
			const { data: session } = await authClient.getSession();
			if (session) throw redirect({ to: "/jobseeker/referrals", replace: true });
		}
		toast(i18n.t("referrals.linkSaved", { code }));
		throw redirect({ to: role === "jobseeker" ? "/jobseeker" : "/employer", replace: true });
	},
});
