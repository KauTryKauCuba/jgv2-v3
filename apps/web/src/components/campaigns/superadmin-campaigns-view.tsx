import { CAMPAIGN_AUDIENCES, type Campaign, LOW_STOCK_THRESHOLD } from "@jobgiga-app/api/shared/campaigns";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { PlusIcon } from "@/components/landing/icons";
import { SuperadminDashboardShell, SuperadminPageMessage } from "@/components/superadmin/superadmin-dashboard-shell";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { PhasePill, periodText, primaryBtn, sideStyle } from "./campaign-parts";

function SideSummary({ campaign, audience }: { campaign: Campaign; audience: (typeof CAMPAIGN_AUDIENCES)[number] }) {
  const { t } = useTranslation("common");
  const reward = campaign.rewards[audience];
  const stats = campaign.stats[audience];
  const gold = audience === "jobseeker";
  if (!reward.enabled && stats.claims === 0) {
    return (
      <div className="rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[10px]">
        <p className="text-xs text-[#9AA3B2]">{t(`campaigns.side.${audience}`)}</p>
        <p className="mt-[2px] text-sm text-[#9AA3B2]">{t("campaigns.list.noReward")}</p>
      </div>
    );
  }
  const lowStock =
    reward.type === "voucher" && campaign.phase !== "finished" && campaign.phase !== "draft" && stats.codesAvailable < LOW_STOCK_THRESHOLD;
  return (
    <div
      style={sideStyle(audience)}
      className={`rounded-[12px] border p-[10px] ${gold ? "border-brand-gold-soft bg-brand-gold-page" : "border-brand-teal-soft bg-brand-teal-page"}`}
    >
      <p className={`text-xs ${gold ? "text-brand-gold-dark" : "text-brand-teal-dark"}`}>
        {t(`campaigns.side.${audience}`)} · {reward.type === "voucher" ? `🎟️ ${t("campaigns.type.voucher")}` : `🎁 ${t("campaigns.type.draw")}`}
      </p>
      <p className="mt-[2px] truncate text-sm text-[#141B2E]">{reward.title || t("campaigns.list.notSetUp")}</p>
      {campaign.phase !== "draft" && (
        <p className="mt-[4px] text-xs text-[#4B5468]">
          {reward.type === "voucher"
            ? t("campaigns.list.givenLeft", { given: stats.approved, left: stats.codesAvailable })
            : t("campaigns.list.entries", { count: stats.claims })}
        </p>
      )}
      {lowStock && (
        <p className="mt-[4px] text-xs text-[#A67C00]">
          ⚠ {stats.codesAvailable === 0 ? t("campaigns.list.outOfCodes") : t("campaigns.list.lowCodes")}
        </p>
      )}
    </div>
  );
}

/** The redesign's SuperadminCampaignsView: every campaign, newest phase first (campaigns.list). */
export function SuperadminCampaignsView() {
  const { t, i18n } = useTranslation("common");
  const listQuery = useQuery({ ...orpc.campaigns.list.queryOptions(), staleTime: 0, meta: { suppressErrorToast: true } });
  const campaigns = listQuery.data ?? [];

  return (
    <SuperadminDashboardShell
      active="campaigns"
      heading={t("superadmin.nav.campaigns")}
      headerAction={
        campaigns.length > 0 ? (
          <Link to="/superadmin/campaigns/new" className={primaryBtn}>
            <PlusIcon className="h-[12px] w-[12px]" />
            {t("campaigns.list.new")}
          </Link>
        ) : undefined
      }
      subheading={t("campaigns.list.subheading")}
    >
      {listQuery.isPending ? (
        <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
      ) : listQuery.isError ? (
        <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
      ) : campaigns.length === 0 ? (
        <div className={gradientFrameClass("teal")} data-db="superadmin.campaigns">
          <div className="rounded-[19px] bg-white p-[20px] sm:p-[28px]">
            <h2 className="text-lg font-semibold text-[#141B2E]">{t("campaigns.list.firstTitle")}</h2>
            <p className="mt-[4px] text-sm text-[#4B5468]">{t("campaigns.list.firstIntro")}</p>
            <ol className="mt-[18px] grid grid-cols-1 gap-[12px] md:grid-cols-3">
              {(["1", "2", "3"] as const).map((n) => (
                <li key={n} className="rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
                  <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-brand-teal-dark text-xs text-white">{n}</span>
                  <p className="mt-[10px] text-sm text-[#141B2E]">{t(`campaigns.list.steps.${n}.title`)}</p>
                  <p className="mt-[4px] text-xs leading-[18px] text-[#4B5468]">{t(`campaigns.list.steps.${n}.text`)}</p>
                </li>
              ))}
            </ol>
            <Link to="/superadmin/campaigns/new" className={`${primaryBtn} mt-[20px] inline-flex`}>
              <PlusIcon className="h-[12px] w-[12px]" />
              {t("campaigns.list.create")}
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-[14px]" data-db="superadmin.campaigns">
          {campaigns.map((c) => {
            const waiting = CAMPAIGN_AUDIENCES.reduce((n, a) => n + c.stats[a].pending, 0);
            const toPick = CAMPAIGN_AUDIENCES.some(
              (a) => c.phase === "finished" && c.rewards[a].type === "draw" && c.stats[a].claims > 0 && !c.rewards[a].announcedAt,
            );
            return (
              <Link
                key={c.id}
                to="/superadmin/campaigns/$id"
                params={{ id: c.id }}
                className="block rounded-[20px] border border-[#EAEDF2] bg-white p-[16px] transition-shadow hover:shadow-[0_8px_24px_-12px_rgba(20,27,46,0.25)] sm:p-[20px]"
              >
                <div className="flex flex-wrap items-start justify-between gap-[10px]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-[8px]">
                      <h2 data-db="admin.campaign" className="truncate text-base font-semibold text-[#141B2E]">{c.name}</h2>
                      <PhasePill phase={c.phase} />
                      {waiting > 0 && (
                        <span className="rounded-full bg-brand-teal-dark px-[9px] py-[2px] text-xs text-white">
                          {t("campaigns.list.waiting", { count: waiting })}
                        </span>
                      )}
                      {toPick && (
                        <span className="rounded-full bg-brand-teal-dark px-[9px] py-[2px] text-xs text-white">{t("campaigns.list.pickWinners")}</span>
                      )}
                    </div>
                    <p data-db="admin.campaign" className="mt-[4px] text-xs text-[#9AA3B2]">{periodText(t, c, i18n.resolvedLanguage)}</p>
                  </div>
                  <span className="text-sm text-brand-teal-dark">{c.phase === "draft" ? t("campaigns.list.continue") : t("campaigns.list.open")}</span>
                </div>
                <div className="mt-[14px] grid grid-cols-1 gap-[10px] sm:grid-cols-2">
                  {CAMPAIGN_AUDIENCES.map((a) => (
                    <SideSummary key={a} campaign={c} audience={a} />
                  ))}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </SuperadminDashboardShell>
  );
}
