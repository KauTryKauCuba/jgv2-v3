import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";

export const AI_USAGE_RANGES = [7, 30, 90] as const;
export type AiUsageRange = (typeof AI_USAGE_RANGES)[number];

function usd(value: number) {
  if (value === 0) return "$0.00";
  return value < 0.01 ? "<$0.01" : `$${value.toFixed(2)}`;
}

const frame =
  "rounded-[20px] bg-gradient-to-br from-brand-teal via-white to-brand-teal p-px shadow-[0_1px_2px_rgba(0,0,0,0.04),0_16px_40px_-24px_rgba(20,27,46,0.2)]";

/**
 * The redesign's /superadmin/ai-usage: every AI call across the platform —
 * what it's used for, who uses it most, and roughly what it costs
 * (admin.aiUsage, on v1's ai_usage table).
 */
export function SuperadminAiUsageView({ days }: { days: AiUsageRange }) {
  const { t, i18n } = useTranslation("common");
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";
  const usageQuery = useQuery({ ...orpc.admin.aiUsage.queryOptions({ input: { days } }), meta: { suppressErrorToast: true } });
  const usage = usageQuery.data;
  const compact = (value: number) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value);
  const shortDate = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" });
  const featureLabel = (feature: string) => t(`superadmin.aiUsage.features.${feature}`, { defaultValue: feature });

  return (
    <SuperadminDashboardShell
      active="ai-usage"
      heading={t("superadmin.nav.ai-usage")}
      subheading={t("superadmin.aiUsage.subheading")}
      headerAction={
        <div className="flex rounded-full bg-[#F1F4F8] p-[3px]">
          {AI_USAGE_RANGES.map((r) => (
            <Link
              key={r}
              to="/superadmin/ai-usage"
              search={{ days: r === 30 ? undefined : r }}
              className={`rounded-full px-[14px] py-[6px] text-xs transition-colors ${
                r === days ? "bg-white text-[#141B2E] shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-[#4B5468] hover:text-[#141B2E]"
              }`}
            >
              {t("superadmin.aiUsage.rangeDays", { count: r })}
            </Link>
          ))}
        </div>
      }
    >
      {usageQuery.isPending ? (
        <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
      ) : usageQuery.isError || !usage ? (
        <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
      ) : (
        <AiUsageContent usage={usage} days={days} usd={usd} compact={compact} shortDate={shortDate} featureLabel={featureLabel} />
      )}
    </SuperadminDashboardShell>
  );
}

type Usage = Awaited<ReturnType<typeof orpc.admin.aiUsage.call>>;

function AiUsageContent({
  usage,
  days,
  usd,
  compact,
  shortDate,
  featureLabel,
}: {
  usage: Usage;
  days: number;
  usd: (v: number) => string;
  compact: (v: number) => string;
  shortDate: (day: string) => string;
  featureLabel: (feature: string) => string;
}) {
  const { t } = useTranslation("common");
  const maxDailyCost = Math.max(...usage.series.map((d) => d.costUsd), 0.000001);
  const maxDailyCalls = Math.max(...usage.series.map((d) => d.calls), 1);
  const chartByCost = usage.totals.costUsd > 0;
  const tiles = [
    { label: t("superadmin.aiUsage.tiles.cost", { days }), value: usd(usage.totals.costUsd) },
    { label: t("superadmin.aiUsage.tiles.calls", { days }), value: compact(usage.totals.calls) },
    { label: t("superadmin.aiUsage.tiles.tokens", { days }), value: compact(usage.totals.tokens) },
    {
      label: t("superadmin.aiUsage.tiles.today"),
      value: `${t("superadmin.aiUsage.calls", { count: usage.today.calls })} · ${usd(usage.today.costUsd)}`,
    },
  ];

  return (
    <div className="flex flex-col gap-[20px]">
      <div className={frame} data-db="superadmin.aiUsage">
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
          <div className="grid grid-cols-2 gap-[12px] lg:grid-cols-4">
            {tiles.map((tile) => (
              <div key={tile.label} className="flex flex-col gap-[4px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
                <span data-db="admin.aiUsage.calls" className="text-xl text-[#141B2E]">{tile.value}</span>
                <span className="text-xs text-[#4B5468]">{tile.label}</span>
              </div>
            ))}
          </div>

          <div className="mt-[22px]">
            <p data-db="admin.aiUsage.calls" className="text-sm text-[#141B2E]">{chartByCost ? t("superadmin.aiUsage.costPerDay") : t("superadmin.aiUsage.callsPerDay")}</p>
            <div className="mt-[12px] flex h-[140px] items-end gap-[2px] border-b border-[#EAEDF2]">
              {usage.series.map((d) => {
                const ratio = chartByCost ? d.costUsd / maxDailyCost : d.calls / maxDailyCalls;
                return (
                  <div key={d.day} className="group relative flex h-full flex-1 items-end">
                    <div
                      className="w-full rounded-t-[3px] bg-brand-teal-dark/70 transition-colors group-hover:bg-brand-teal-dark"
                      style={{ height: `${Math.max(ratio * 100, d.calls > 0 ? 3 : 0)}%` }}
                    />
                    <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-[6px] hidden -translate-x-1/2 whitespace-nowrap rounded-[8px] bg-[#141B2E] px-[8px] py-[4px] text-[11px] text-white group-hover:block">
                      {shortDate(d.day)} · {t("superadmin.aiUsage.calls", { count: d.calls })} · {usd(d.costUsd)}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-[4px] flex justify-between text-[11px] text-[#9AA3B2]">
              <span>{shortDate(usage.series[0]!.day)}</span>
              <span>{t("superadmin.aiUsage.today")}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-[20px] xl:grid-cols-2">
        {/* h-full on both side-by-side cards: the grid stretches the frame to the taller one's height, so the white
            must fill it too or the frame's gradient shows below the shorter card. */}
        <div className={frame}>
          <div className="h-full rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <p data-db="admin.aiUsage.calls" className="text-sm text-[#141B2E]">{t("superadmin.aiUsage.byFeature")}</p>
            {usage.features.length === 0 ? (
              <p className="mt-[12px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">{t("superadmin.aiUsage.none")}</p>
            ) : (
              <div className="mt-[12px] flex flex-col gap-[10px]">
                {usage.features.map((f) => {
                  const share = usage.totals.calls > 0 ? f.calls / usage.totals.calls : 0;
                  return (
                    <div key={f.feature}>
                      <div className="flex items-baseline justify-between gap-[8px] text-xs">
                        <span className="text-[#141B2E]">{featureLabel(f.feature)}</span>
                        <span className="whitespace-nowrap text-[#4B5468]">
                          {t("superadmin.aiUsage.calls", { count: f.calls })} · {usd(f.costUsd)}
                        </span>
                      </div>
                      <div className="mt-[4px] h-[6px] overflow-hidden rounded-full bg-[#F1F4F8]">
                        <div className="h-full rounded-full bg-brand-teal-dark/70" style={{ width: `${Math.max(share * 100, 2)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className={frame}>
          <div className="h-full rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <p data-db="admin.aiUsage.calls" className="text-sm text-[#141B2E]">{t("superadmin.aiUsage.topUsers")}</p>
            {usage.topUsers.length === 0 ? (
              <p className="mt-[12px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">{t("superadmin.aiUsage.none")}</p>
            ) : (
              <div className="mt-[12px] flex flex-col gap-[6px]">
                {usage.topUsers.map((u, i) => (
                  <div key={u.userId || `none-${i}`} className="flex items-center gap-[10px] rounded-[12px] bg-[#F8FAFB] px-[12px] py-[8px]">
                    <span className="w-[18px] shrink-0 text-xs text-[#9AA3B2]">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-[#141B2E]">{u.name || u.email || t("superadmin.aiUsage.deletedAccount")}</p>
                      <p className="truncate text-xs text-[#9AA3B2]">
                        {u.email}
                        {u.role ? ` · ${t(`superadmin.aiUsage.roles.${u.role}`)}` : ""}
                      </p>
                    </div>
                    <span className="whitespace-nowrap text-xs text-[#4B5468]">
                      {t("superadmin.aiUsage.calls", { count: u.calls })} · {usd(u.costUsd)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="text-xs leading-[18px] text-[#9AA3B2]">{t("superadmin.aiUsage.note")}</p>
    </div>
  );
}
