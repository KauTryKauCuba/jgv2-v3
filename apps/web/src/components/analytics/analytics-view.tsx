// v1's hr-manager/analytics (Overview · Jobs · Interviews) and
// hr-manager/score-board, in the redesign's style and kept to what v3 has
// data for: no device mix, spend or visibility (v3 doesn't record those).
// Data: analytics.overview and analytics.scoreboard.
import {
  EVALUATION_CRITERIA,
  type InterviewRecommendation,
  RECOMMENDATION_COLOR,
} from "@jobgiga-app/api/shared/interview-evaluation";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { EmployerDashboardShell } from "@/components/dashboard/employer-dashboard-shell";
import { Dropdown } from "@/components/landing/dropdown";
import { UserIcon } from "@/components/landing/icons";
import { relativeTimeAgo, statusLabel } from "@/lib/dashboard/pipeline";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { BarList, ColumnChart, PairedColumnChart } from "./charts";

type Tab = "overview" | "jobs" | "interviews" | "scoreboard";
const TABS: Tab[] = ["overview", "jobs", "interviews", "scoreboard"];
const ALL = "__all__";

function Card({ title, hint, children, db }: { title: string; hint?: string; children: React.ReactNode; db?: string }) {
  return (
    <div className={`animate-fade-in-up ${gradientFrameClass("teal")}`}>
      <div className="h-full rounded-[19px] bg-white p-[16px] sm:p-[22px]">
        <p data-db={db} className="text-sm text-[#141B2E]">
          {title}
        </p>
        {hint && <p className="mt-[2px] text-xs text-[#9AA3B2]">{hint}</p>}
        <div className="mt-[14px]">{children}</div>
      </div>
    </div>
  );
}

function Tile({ label, value, db }: { label: string; value: string | number; db?: string }) {
  return (
    <div data-db={db} className="rounded-[14px] bg-white/80 p-[14px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <p className="text-xl text-[#141B2E]">{typeof value === "number" ? value.toLocaleString() : value}</p>
      <p className="text-xs text-[#4B5468]">{label}</p>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-[12px] bg-[#F8FAFB] p-[14px] text-xs text-[#9AA3B2]">{text}</p>;
}

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

export function AnalyticsView() {
  const { t, i18n } = useTranslation("common");
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-MY";
  const [tab, setTab] = useState<Tab>("overview");
  const [jobId, setJobId] = useState(ALL);
  const input = { jobId: jobId === ALL ? undefined : jobId };
  const overview = useQuery({ ...orpc.analytics.overview.queryOptions({ input }), meta: { suppressErrorToast: true } });
  const scoreboard = useQuery({
    ...orpc.analytics.scoreboard.queryOptions({ input }),
    enabled: tab === "scoreboard",
    meta: { suppressErrorToast: true },
  });
  const d = overview.data;
  const jobs = d?.jobs ?? [];
  const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(locale, { month: "short", timeZone: "UTC" });
  const hourLabel = (h: number) => new Date(Date.UTC(2026, 0, 1, h)).toLocaleTimeString(locale, { hour: "numeric", timeZone: "UTC" });

  return (
    <EmployerDashboardShell active="analytics" heading={t("analytics.heading")} subheading={t("analytics.subheading")}>
      <div className="flex flex-col gap-[16px]">
        <div className="flex flex-col gap-[10px] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-[6px] self-start rounded-full bg-white/70 p-[4px]" role="tablist">
            {TABS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`rounded-full px-[14px] py-[7px] text-sm transition-colors ${
                  tab === key ? "bg-white text-[#141B2E] shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-[#4B5468] hover:text-[#141B2E]"
                }`}
              >
                {t(`analytics.tabs.${key}`)}
              </button>
            ))}
          </div>
          <div className="w-full sm:w-[260px]" data-db="job.title">
            <Dropdown
              label={t("analytics.filterLabel")}
              value={jobId}
              onChange={setJobId}
              searchable
              options={[{ value: ALL, label: t("analytics.allJobs") }, ...jobs.map((j) => ({ value: j.id, label: j.title }))]}
            />
          </div>
        </div>

        {tab !== "scoreboard" && (overview.isPending ? (
          <p className="text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
        ) : overview.isError || !d ? (
          <p className="text-xs text-red-500">{overview.error?.message || t("analytics.loadError")}</p>
        ) : tab === "overview" ? (
          <>
            <div className="grid grid-cols-2 gap-[10px] sm:grid-cols-3 xl:grid-cols-6">
              <Tile db="analytics.summary" label={t("analytics.summary.liveJobs")} value={d.summary.liveJobs} />
              <Tile db="analytics.summary" label={t("analytics.summary.views")} value={d.summary.views} />
              <Tile db="analytics.summary" label={t("analytics.summary.applied")} value={d.summary.applied} />
              <Tile db="analytics.summary" label={t("analytics.summary.shortlisted")} value={d.summary.shortlisted} />
              <Tile db="analytics.summary" label={t("analytics.summary.interviewed")} value={d.summary.interviewed} />
              <Tile db="analytics.summary" label={t("analytics.summary.hired")} value={d.summary.hired} />
            </div>
            <div className="grid grid-cols-1 gap-[16px] xl:grid-cols-2">
              <Card db="analytics.regions" title={t("analytics.regions.title")} hint={t("analytics.regions.hint")}>
                {d.regions.top.length === 0 ? (
                  <Empty text={t("analytics.noData")} />
                ) : (
                  <BarList
                    rows={[
                      ...d.regions.top.map((r) => ({ key: r.state, label: r.state, value: r.count })),
                      ...(d.regions.others > 0 ? [{ key: "others", label: t("analytics.regions.others"), value: d.regions.others }] : []),
                    ]}
                  />
                )}
              </Card>
              <Card db="analytics.interviews" title={t("analytics.interviewSummary.title")}>
                <div className="grid grid-cols-2 gap-[10px]">
                  <Tile label={t("analytics.interviewSummary.scheduled")} value={d.interviewSummary.scheduled} />
                  <Tile label={t("analytics.interviewSummary.accepted")} value={d.interviewSummary.accepted} />
                  <Tile label={t("analytics.interviewSummary.attended")} value={d.interviewSummary.attended} />
                  <Tile label={t("analytics.interviewSummary.noShow")} value={d.interviewSummary.noShow} />
                </div>
              </Card>
            </div>
          </>
        ) : tab === "jobs" ? (
          <div className="grid grid-cols-1 gap-[16px] xl:grid-cols-2">
            <Card db="analytics.funnel" title={t("analytics.funnel.title")} hint={t("analytics.funnel.hint")}>
              <BarList
                rows={[
                  { key: "views", label: t("analytics.funnel.views"), value: d.funnel.views },
                  { key: "applied", label: t("analytics.funnel.applied"), value: d.funnel.applied, note: d.funnel.views ? pct(d.funnel.applied, d.funnel.views) : undefined },
                  { key: "shortlisted", label: t("analytics.funnel.shortlisted"), value: d.funnel.shortlisted, note: pct(d.funnel.shortlisted, d.funnel.applied) },
                  { key: "interviewed", label: t("analytics.funnel.interviewed"), value: d.funnel.interviewed, note: pct(d.funnel.interviewed, d.funnel.shortlisted) },
                  { key: "hired", label: t("analytics.funnel.hired"), value: d.funnel.hired, note: pct(d.funnel.hired, d.funnel.interviewed) },
                ]}
              />
            </Card>
            <Card
              db="analytics.applyTime"
              title={t("analytics.applyTime.title")}
              hint={d.applyTime.averageDays === null ? t("analytics.applyTime.hint") : t("analytics.applyTime.average", { days: d.applyTime.averageDays })}
            >
              {d.applyTime.buckets.every((b) => b.count === 0) ? (
                <Empty text={t("analytics.noData")} />
              ) : (
                <ColumnChart
                  bars={d.applyTime.buckets.map((b) => ({
                    key: b.key,
                    label: t(`analytics.applyTime.buckets.${b.key}`),
                    value: b.count,
                    tip: t("analytics.applicationsCount", { count: b.count }),
                  }))}
                />
              )}
            </Card>
            <Card db="analytics.latest" title={t("analytics.latest.title")}>
              {d.latest.length === 0 ? (
                <Empty text={t("analytics.noData")} />
              ) : (
                <ul className="flex flex-col divide-y divide-[#EAEDF2]">
                  {d.latest.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-[10px] py-[8px]">
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-[#141B2E]">{a.name}</span>
                        <span className="block truncate text-xs text-[#9AA3B2]">{a.jobTitle}</span>
                      </span>
                      <span className="shrink-0 text-right text-xs text-[#4B5468]">
                        {statusLabel(t, a.status)}
                        <span className="block text-[#9AA3B2]">{relativeTimeAgo(t, a.appliedAt)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card db="analytics.postings" title={t("analytics.postings.title")}>
              {d.postings.length === 0 ? (
                <Empty text={t("analytics.postings.empty")} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[#9AA3B2]">
                      <tr>
                        <th className="pb-[6px] font-normal">{t("analytics.postings.job")}</th>
                        <th className="pb-[6px] text-right font-normal">{t("analytics.postings.views")}</th>
                        <th className="pb-[6px] text-right font-normal">{t("analytics.postings.applicants")}</th>
                        <th className="pb-[6px] text-right font-normal">{t("analytics.postings.closes")}</th>
                      </tr>
                    </thead>
                    <tbody className="text-[#141B2E]">
                      {d.postings.map((p) => (
                        <tr key={p.id} className="border-t border-[#EAEDF2]">
                          <td className="max-w-[200px] truncate py-[7px]">{p.title}</td>
                          <td className="py-[7px] text-right">{p.views}</td>
                          <td className="py-[7px] text-right">{p.applicants}</td>
                          <td className="py-[7px] text-right text-[#4B5468]">
                            {p.closingDate
                              ? new Date(p.closingDate).toLocaleDateString(locale, { day: "numeric", month: "short" })
                              : t("analytics.postings.noEnd")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-[16px] xl:grid-cols-2">
            <Card db="analytics.appliedVsScheduled" title={t("analytics.appliedVsScheduled.title")} hint={t("analytics.appliedVsScheduled.hint")}>
              <PairedColumnChart
                legend={[t("analytics.appliedVsScheduled.applied"), t("analytics.appliedVsScheduled.scheduled")]}
                groups={d.appliedVsScheduled.map((m) => ({
                  key: m.month,
                  label: monthLabel(m.month),
                  a: m.applied,
                  b: m.scheduled,
                  tipA: `${monthLabel(m.month)} · ${t("analytics.appliedVsScheduled.applied")}: ${m.applied}`,
                  tipB: `${monthLabel(m.month)} · ${t("analytics.appliedVsScheduled.scheduled")}: ${m.scheduled}`,
                }))}
              />
            </Card>
            <Card db="analytics.peakHours" title={t("analytics.peakHours.title")} hint={t("analytics.peakHours.hint")}>
              {d.peakHours.every((h) => h.count === 0) ? (
                <Empty text={t("analytics.noData")} />
              ) : (
                <ColumnChart
                  labelEvery={3}
                  bars={d.peakHours.map((h) => ({
                    key: String(h.hour),
                    label: hourLabel(h.hour),
                    value: h.count,
                    tip: `${hourLabel(h.hour)} · ${t("analytics.interviewsCount", { count: h.count })}`,
                  }))}
                />
              )}
            </Card>
            <Card
              db="analytics.responseTime"
              title={t("analytics.responseTime.title")}
              hint={
                d.responseTime.averageDays === null
                  ? t("analytics.responseTime.hint")
                  : t("analytics.responseTime.average", { days: d.responseTime.averageDays })
              }
            >
              {d.responseTime.buckets.every((b) => b.count === 0) ? (
                <Empty text={t("analytics.noData")} />
              ) : (
                <ColumnChart
                  bars={d.responseTime.buckets.map((b) => ({
                    key: b.key,
                    label: t(`analytics.responseTime.buckets.${b.key}`),
                    value: b.count,
                    tip: t("analytics.applicationsCount", { count: b.count }),
                  }))}
                />
              )}
              {d.responseTime.waiting > 0 && (
                <p className="mt-[10px] text-xs text-[#4B5468]">{t("analytics.responseTime.waiting", { count: d.responseTime.waiting })}</p>
              )}
            </Card>
          </div>
        ))}

        {tab === "scoreboard" &&
          (scoreboard.isPending ? (
            <p className="text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
          ) : scoreboard.isError || !scoreboard.data ? (
            <p className="text-xs text-red-500">{scoreboard.error?.message || t("analytics.loadError")}</p>
          ) : (
            <Card db="analytics.scoreboard" title={t("analytics.scoreboard.title")} hint={t("analytics.scoreboard.hint")}>
              {scoreboard.data.candidates.length === 0 ? (
                <Empty text={t("analytics.scoreboard.empty")} />
              ) : (
                <div className="flex flex-col gap-[10px]">
                  {scoreboard.data.candidates.map((c, i) => (
                    <ScoreRow key={c.applicationId} rank={i + 1} c={c} />
                  ))}
                </div>
              )}
            </Card>
          ))}
      </div>
    </EmployerDashboardShell>
  );
}

type Candidate = Awaited<ReturnType<typeof orpc.analytics.scoreboard.call>>["candidates"][number];

function ScoreRow({ rank, c }: { rank: number; c: Candidate }) {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState(false);
  const rec = c.recommendation as InterviewRecommendation | null;
  const recColor = rec ? RECOMMENDATION_COLOR[rec] : null;
  const complete = c.submitted >= c.panelSize;
  return (
    <div className="rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
      <div className="flex flex-col gap-[10px] sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-[12px]">
          <span className="w-[22px] shrink-0 text-center text-sm text-[#9AA3B2]">{rank}</span>
          {c.avatarUrl ? (
            <img src={c.avatarUrl} alt="" className="h-[38px] w-[38px] shrink-0 rounded-full object-cover" />
          ) : (
            <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-brand-teal-soft text-brand-teal-dark">
              <UserIcon className="h-[16px] w-[16px]" />
            </span>
          )}
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-[6px] text-sm text-[#141B2E]">
              {c.name}
              {rank === 1 && (
                <span className="rounded-full bg-[#FFF8E6] px-[8px] py-[1px] text-xs text-[#B7791F]">{t("analytics.scoreboard.topChoice")}</span>
              )}
            </p>
            <p className="truncate text-xs text-[#9AA3B2]">
              {c.jobTitle} · {statusLabel(t, c.status)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-[6px] sm:justify-end">
          <span data-db="application.match" className="rounded-full bg-brand-teal-soft px-[10px] py-[3px] text-xs text-brand-teal-dark">
            {c.match === null ? "—" : t("talent.match", { score: c.match })}
          </span>
          {rec && recColor && (
            <span className={`rounded-full px-[10px] py-[3px] text-xs ${recColor.bg} ${recColor.text}`}>
              {t(`applicants.evaluation.recommendations.${rec}`)}
            </span>
          )}
          <span className={`rounded-full px-[10px] py-[3px] text-xs ${complete ? "bg-[#E7F6EC] text-[#2F9E56]" : "bg-[#F1F4F8] text-[#4B5468]"}`}>
            {t("analytics.scoreboard.submitted", { done: c.submitted, total: c.panelSize })}
          </span>
          <span className="text-lg text-[#141B2E]" aria-label={t("analytics.scoreboard.overall")}>
            {c.overall.toFixed(1)}
            <span className="text-xs text-[#9AA3B2]">/5</span>
          </span>
        </div>
      </div>
      <div className="mt-[10px] grid grid-cols-2 gap-[8px] sm:grid-cols-5">
        {EVALUATION_CRITERIA.map((k) => (
          <div key={k}>
            <div className="flex justify-between text-[11px] text-[#4B5468]">
              <span className="truncate">{t(`applicants.evaluation.criteria.${k}`)}</span>
              <span className="text-[#141B2E]">{c.averages[k]?.toFixed(1) ?? "—"}</span>
            </div>
            <div className="mt-[3px] h-[6px] rounded-full bg-white">
              <div className="h-full rounded-full bg-brand-teal-dark" style={{ width: `${((c.averages[k] ?? 0) / 5) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setOpen((o) => !o)} className="mt-[10px] text-xs text-brand-teal-dark hover:underline">
        {open ? t("analytics.scoreboard.hidePanel") : t("analytics.scoreboard.showPanel")}
      </button>
      {open && (
        <ul className="mt-[8px] flex flex-col gap-[6px]">
          {c.evaluations.map((e, i) => (
            <li key={i} className="rounded-[10px] bg-white p-[10px] text-xs">
              <div className="flex flex-wrap items-center justify-between gap-[6px]">
                <span className="text-[#141B2E]">{e.name || t("analytics.scoreboard.interviewer")}</span>
                <span className="text-[#4B5468]">{t(`applicants.evaluation.recommendations.${e.recommendation}`)}</span>
              </div>
              <p className="mt-[4px] text-[#9AA3B2]">
                {EVALUATION_CRITERIA.map((k) => `${t(`applicants.evaluation.criteria.${k}`)} ${e.scores[k] ?? "—"}`).join(" · ")}
              </p>
              {e.notes && <p className="mt-[4px] text-[#4B5468]">{e.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
