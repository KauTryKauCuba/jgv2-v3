import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "@/components/landing/modal";
import { orpc } from "@/utils/orpc";

/**
 * v1's referral welcome popup: greets a newcomer who joined with a friend's
 * code, once. (Without v1's ZUS lucky draw, which v3 doesn't run.)
 */
export function ReferralWelcomePopup() {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const welcomeQuery = useQuery({ ...orpc.jobseeker.getReferralWelcome.queryOptions(), staleTime: Number.POSITIVE_INFINITY, meta: { suppressErrorToast: true } });
	const seen = useMutation({ ...orpc.jobseeker.markReferralWelcomeSeen.mutationOptions(), meta: { suppressErrorToast: true } });
	const [open, setOpen] = useState(false);
	const show = welcomeQuery.data?.showWelcome ?? false;

	useEffect(() => {
		if (!show) return;
		// Waits its turn, like the reward popup.
		let timer: ReturnType<typeof setTimeout>;
		const tryOpen = () => {
			if (document.querySelector('[role="dialog"]')) timer = setTimeout(tryOpen, 1500);
			else {
				setOpen(true);
				// As it opens, so it never shows twice.
				seen.mutate(undefined, {
					onSuccess: () => queryClient.setQueryData(orpc.jobseeker.getReferralWelcome.queryKey(), { showWelcome: false }),
				});
			}
		};
		timer = setTimeout(tryOpen, 900);
		return () => clearTimeout(timer);
		// biome-ignore lint: only when the answer arrives.
	}, [show]);

	if (!open) return null;
	return (
		<Modal ariaLabel={t("referrals.welcome.title")} onClose={() => setOpen(false)}>
			<div className="text-center text-[44px] leading-none" aria-hidden>
				👋
			</div>
			<h2 className="mt-[10px] text-center text-lg font-semibold text-[#141B2E]">{t("referrals.welcome.title")}</h2>
			<p className="mt-[8px] text-center text-sm text-[#4B5468]">{t("referrals.welcome.body")}</p>
			<button
				type="button"
				onClick={() => setOpen(false)}
				className="mt-[18px] flex h-[40px] w-full items-center justify-center rounded-full bg-brand-gold-dark text-sm text-white hover:opacity-90"
			>
				{t("referrals.welcome.button")}
			</button>
		</Modal>
	);
}
