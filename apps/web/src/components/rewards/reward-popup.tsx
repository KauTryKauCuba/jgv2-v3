import type { UserReward } from "@jobgiga-app/api/shared/campaigns";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "@/components/landing/modal";
import { orpc } from "@/utils/orpc";
import { RewardCard, rewardHeadline } from "./reward-card";

// Closed during this visit, so a page still holding the earlier answer can't reopen it.
const closedThisVisit = new Set<string>();

/**
 * The redesign's RewardPopup: "🎉 You've earned a reward" — shown once, on
 * the dashboard, when someone gets a campaign reward (just verified, or
 * verified before the campaign began). Waits until no other dialog is open.
 */
export function RewardPopup({ reward }: { reward: UserReward | null | undefined }) {
  const { t } = useTranslation("common");
  const seenMutation = useMutation(orpc.rewards.seen.mutationOptions({ meta: { suppressErrorToast: true } }));
  const [ready, setReady] = useState(false);
  const [closed, setClosed] = useState(false);
  const id = reward?.id;

  useEffect(() => {
    if (!id || closedThisVisit.has(id)) return;
    // A short pause so it doesn't flash in with the page, then wait for any
    // other dialog (e.g. a form in a modal) to close first.
    let timer: ReturnType<typeof setTimeout>;
    const tryOpen = () => {
      if (document.querySelector('[role="dialog"]')) timer = setTimeout(tryOpen, 1500);
      else setReady(true);
    };
    timer = setTimeout(tryOpen, 700);
    return () => clearTimeout(timer);
  }, [id]);

  if (!reward || !ready || closed || closedThisVisit.has(reward.id)) return null;
  const gold = reward.audience === "jobseeker";

  function close() {
    if (!reward) return;
    closedThisVisit.add(reward.id);
    setClosed(true);
    // Best-effort — worst case it shows once more on the next visit.
    seenMutation.mutate({ claimId: reward.id });
  }

  return (
    <Modal ariaLabel={rewardHeadline(t, reward)} onClose={close}>
      <div className="text-center text-[44px] leading-none" aria-hidden>
        🎉
      </div>
      <h2 className="mt-[10px] text-center text-lg font-semibold text-[#141B2E]">{rewardHeadline(t, reward)}</h2>
      <div className="mt-[14px]">
        <RewardCard reward={reward} showHeadline={false} />
      </div>
      <div className="mt-[18px] flex flex-col gap-[8px]">
        <Link
          to={gold ? "/jobseeker/rewards" : "/employer/rewards"}
          onClick={close}
          className={`flex h-[38px] items-center justify-center rounded-full text-sm hover:opacity-90 ${
            gold ? "bg-brand-gold text-[#141B2E]" : "bg-brand-teal-dark text-white"
          }`}
        >
          {t("rewards.viewMine")}
        </Link>
        <button type="button" onClick={close} className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]">
          {t("common.close")}
        </button>
      </div>
    </Modal>
  );
}
