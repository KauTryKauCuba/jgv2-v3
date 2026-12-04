import type { CampaignRewardType } from "@jobgiga-app/api/shared/campaigns";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useUnsavedChangesGuard } from "@/components/form/unsaved-changes-guard";
import { focusPhoneField } from "@/components/form/phone-input";
import { XIcon } from "@/components/landing/icons";
import { VerifiedBadge } from "@/components/landing/verified-badge";
import { orpc } from "@/utils/orpc";

// Closed during this visit — the next page's query may still hold the earlier answer.
let closedThisVisit = false;

const PROFILE = {
  jobseeker: { path: "/jobseeker/profile", fieldId: "phone" },
  employer: { path: "/employer/profile", fieldId: "contactPhone" },
} as const;

/**
 * The redesign's PhoneVerifyBanner: a full-width bar under the dashboard
 * navbar, like the "Get sample data" one, asking jobseekers and employer
 * owners to verify their phone and earn the green "Phone verified" seal —
 * leading with the reward while a campaign offers one. It goes once they
 * verify, or when closed (remembered on their account: rewards.dismissVerifyBar).
 */
export function PhoneVerifyBanner({
  role,
  show,
  offer,
}: {
  role: "jobseeker" | "employer";
  show: boolean;
  offer: { type: CampaignRewardType; title: string } | null;
}) {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const guardNavigation = useUnsavedChangesGuard();
  const dismissMutation = useMutation(orpc.rewards.dismissVerifyBar.mutationOptions({ meta: { suppressErrorToast: true } }));
  const [closed, setClosed] = useState(closedThisVisit);
  if (!show || closed) return null;

  const profile = PROFILE[role];
  const gold = role === "jobseeker";

  function verify() {
    // Already on My Profile: just go to the field.
    if (pathname === profile.path) {
      focusPhoneField(profile.fieldId);
      return;
    }
    guardNavigation(() => navigate({ to: profile.path, hash: profile.fieldId }));
  }

  function close() {
    closedThisVisit = true;
    setClosed(true);
    // Best-effort — worst case it shows again on the next page load.
    dismissMutation.mutate(undefined);
  }

  return (
    <div data-db="rewards.verifyBar" className={`${gold ? "bg-brand-gold-dark" : "bg-brand-teal-bar"} text-white`}>
      <div className="app-shell flex items-center gap-[12px] py-[10px]">
        <VerifiedBadge variant="phone" placement="inline" size={20} tooltip={false} />
        <p className="min-w-0 flex-1 text-sm leading-[20px]">
          {offer ? (
            // A reward on offer is the bigger reason to verify, so it leads —
            // and stays on phones, where the detail line is dropped.
            <>
              <span className="font-semibold">{t(`campaigns.verifyBar.${offer.type}`, { title: offer.title })}</span>{" "}
              <span className="hidden text-white/85 sm:inline">{t("rewards.verifyBar.alsoBadge")}</span>
            </>
          ) : (
            <>
              <span className="font-semibold">{t("rewards.verifyBar.title")}</span>{" "}
              <span className="hidden text-white/85 sm:inline">{t(`rewards.verifyBar.detail.${role}`)}</span>
            </>
          )}
        </p>
        <button
          type="button"
          onClick={verify}
          className={`flex h-[32px] shrink-0 items-center rounded-full bg-white px-[14px] text-sm transition-opacity hover:opacity-90 ${
            gold ? "text-brand-gold-dark" : "text-brand-teal-dark"
          }`}
        >
          {t("campaigns.verifyBar.button")}
        </button>
        <button
          type="button"
          onClick={close}
          aria-label={t("rewards.verifyBar.close")}
          className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white"
        >
          <XIcon className="h-[12px] w-[12px]" />
        </button>
      </div>
    </div>
  );
}
