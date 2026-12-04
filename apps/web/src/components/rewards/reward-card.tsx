import type { UserReward, UserRewardState } from "@jobgiga-app/api/shared/campaigns";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDayT } from "@/components/campaigns/campaign-parts";
import { CheckIcon, CopyIcon } from "@/components/landing/icons";

// The redesign's RewardCard: one reward — what it is, where it stands and,
// once approved, the code.

const STATE_PILL: Record<UserRewardState, string> = {
  reviewing: "bg-[#FFF3D6] text-[#A67C00]",
  ready: "bg-[#E7F6EC] text-[#2F7D4F]",
  not_eligible: "bg-[#F1F4F8] text-[#4B5468]",
  in_draw: "bg-[#EEF2FF] text-[#4F46E5]",
  won: "bg-[#E7F6EC] text-[#2F7D4F]",
  not_won: "bg-[#F1F4F8] text-[#4B5468]",
};

export function rewardHeadline(t: TFunction, reward: UserReward): string {
  return reward.state === "not_eligible" ? reward.title : t(`rewards.headline.${reward.state}`, { title: reward.title });
}

function rewardMessage(t: TFunction, reward: UserReward, lang: string | undefined): string {
  if (reward.state === "in_draw") {
    const when = reward.endsOn
      ? t("rewards.drawAfter", { date: formatDayT(t, reward.endsOn, lang) })
      : t("rewards.drawAtEnd");
    return t("rewards.message.in_draw", { title: reward.title, when });
  }
  if (reward.state === "not_eligible") return reward.type === "draw" ? t("rewards.message.notEligibleDraw") : t("rewards.message.notEligible");
  return t(`rewards.message.${reward.state}`);
}

function CopyCode({ code, gold }: { code: string; gold: boolean }) {
  const { t } = useTranslation("common");
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard permission: the code is still selectable on screen.
    }
  }
  return (
    <div className="flex items-center gap-[8px] rounded-[14px] border border-dashed border-black/[0.15] bg-[#F8FAFB] p-[8px] pl-[14px]">
      <span className="min-w-0 flex-1 select-all break-all font-mono text-base tracking-[0.06em] text-[#141B2E]">{code}</span>
      <button
        type="button"
        onClick={copy}
        className={`flex h-[34px] shrink-0 items-center gap-[6px] rounded-full px-[14px] text-sm hover:opacity-90 ${
          gold ? "bg-brand-gold text-[#141B2E]" : "bg-brand-teal-dark text-white"
        }`}
      >
        {copied ? <CheckIcon className="h-[13px] w-[13px]" /> : <CopyIcon className="h-[13px] w-[13px]" />}
        {copied ? t("rewards.copied") : t("rewards.copy")}
      </button>
    </div>
  );
}

export function RewardCard({ reward, showHeadline = true }: { reward: UserReward; showHeadline?: boolean }) {
  const { t, i18n } = useTranslation("common");
  const [termsOpen, setTermsOpen] = useState(false);
  const gold = reward.audience === "jobseeker";
  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex flex-wrap items-center gap-[8px]">
        <span className={`rounded-full px-[10px] py-[3px] text-xs ${STATE_PILL[reward.state]}`}>{t(`rewards.state.${reward.state}`)}</span>
        <span className="text-xs text-[#9AA3B2]">{reward.campaignName}</span>
      </div>
      {showHeadline && <h3 className="text-base font-semibold text-[#141B2E]">{rewardHeadline(t, reward)}</h3>}
      <p className="text-sm leading-[20px] text-[#4B5468]">{rewardMessage(t, reward, i18n.resolvedLanguage)}</p>
      {reward.rejectReason && (
        <p className="rounded-[12px] bg-[#F8FAFB] p-[10px] text-sm text-[#4B5468]">{t("rewards.reason", { reason: reward.rejectReason })}</p>
      )}
      {reward.code && (
        <div className="flex flex-col gap-[6px]">
          <CopyCode code={reward.code} gold={gold} />
          {reward.codeExpiresOn && (
            <p className="text-xs text-[#9AA3B2]">{t("rewards.useBy", { date: formatDayT(t, reward.codeExpiresOn, i18n.resolvedLanguage) })}</p>
          )}
        </div>
      )}
      {reward.details && (reward.state === "ready" || reward.state === "in_draw" || reward.state === "won" || reward.state === "reviewing") && (
        <p className="whitespace-pre-line rounded-[12px] bg-[#F8FAFB] p-[12px] text-xs leading-[18px] text-[#4B5468]">{reward.details}</p>
      )}
      {reward.terms && (
        <div>
          <button
            type="button"
            onClick={() => setTermsOpen((o) => !o)}
            aria-expanded={termsOpen}
            className={`text-xs hover:underline ${gold ? "text-brand-gold-dark" : "text-brand-teal-dark"}`}
          >
            {termsOpen ? t("rewards.hideTerms") : t("rewards.terms")}
          </button>
          {termsOpen && <p className="mt-[6px] whitespace-pre-line text-xs leading-[18px] text-[#9AA3B2]">{reward.terms}</p>}
        </div>
      )}
    </div>
  );
}
