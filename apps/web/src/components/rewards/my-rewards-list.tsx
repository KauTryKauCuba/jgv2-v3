import type { UserReward } from "@jobgiga-app/api/shared/campaigns";
import { useTranslation } from "react-i18next";
import { formatMytDateTimeT } from "@/components/campaigns/campaign-parts";
import { GiftIcon } from "@/components/landing/icons";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { RewardCard } from "./reward-card";

/** The redesign's MyRewardsList: every campaign reward this person has, newest first. */
export function MyRewardsList({ rewards, accent }: { rewards: UserReward[]; accent: "teal" | "gold" }) {
  const { t, i18n } = useTranslation("common");
  if (rewards.length === 0) {
    return (
      <div
        data-db="rewards.mine"
        className="flex flex-col items-center rounded-[20px] border border-dashed border-black/[0.12] bg-white px-[20px] py-[40px] text-center"
      >
        <span
          className={`flex h-[44px] w-[44px] items-center justify-center rounded-full ${
            accent === "gold" ? "bg-brand-gold-soft text-brand-gold-dark" : "bg-brand-teal-soft text-brand-teal-dark"
          }`}
        >
          <GiftIcon className="h-[20px] w-[20px]" />
        </span>
        <p className="mt-[12px] text-sm text-[#141B2E]">{t("rewards.none")}</p>
        <p className="mt-[4px] max-w-[360px] text-xs leading-[18px] text-[#9AA3B2]">{t("rewards.noneHint")}</p>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-[16px] lg:grid-cols-2" data-db="rewards.mine">
      {rewards.map((reward) => (
        <div key={reward.id} className={gradientFrameClass(accent)}>
          <div className="flex h-full flex-col gap-[12px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <RewardCard reward={reward} />
            <p className="mt-auto text-xs text-[#9AA3B2]">{t("rewards.earned", { date: formatMytDateTimeT(reward.createdAt, i18n.resolvedLanguage) })}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
