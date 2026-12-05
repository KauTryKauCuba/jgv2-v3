import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dropdown } from "@/components/landing/dropdown";
import { relativeTimeAgo, statusLabel } from "@/lib/dashboard/pipeline";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";

const ALL = "__all__";
const field = "h-[38px] w-full rounded-[12px] border border-black/[0.1] px-[12px] text-sm text-[#141B2E] outline-none focus:border-brand-teal-dark";

/**
 * v1's admin/jobseeker-applications (adminCountJobApplications): how many
 * applications match a date range, company and job title, by hiring step,
 * and the latest 100 of them (admin.applicationStats).
 */
export function SuperadminApplicationsView() {
  const { t, i18n } = useTranslation("common");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [company, setCompany] = useState(ALL);
  const [jobTitle, setJobTitle] = useState("");
  const input = {
    from: from || undefined,
    to: to || undefined,
    organizationId: company === ALL ? undefined : company,
    jobTitle: jobTitle.trim() || undefined,
  };
  const query = useQuery({
    ...orpc.admin.applicationStats.queryOptions({ input }),
    placeholderData: (prev) => prev,
    meta: { suppressErrorToast: true },
  });
  const d = query.data;
  const dateLocale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";

  return (
    <SuperadminDashboardShell active="applications" heading={t("superadmin.nav.applications")} subheading={t("superadmin.applications.subheading")}>
      <div className="rounded-[20px] bg-gradient-to-br from-brand-teal via-white to-brand-teal p-px shadow-[0_1px_2px_rgba(0,0,0,0.04),0_16px_40px_-24px_rgba(20,27,46,0.2)]">
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
          <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-2 xl:grid-cols-4">
            <label className="flex flex-col gap-[6px] text-xs text-[#4B5468]">
              {t("superadmin.applications.from")}
              <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={field} />
            </label>
            <label className="flex flex-col gap-[6px] text-xs text-[#4B5468]">
              {t("superadmin.applications.to")}
              <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={field} />
            </label>
            <div>
              <Dropdown
                label={t("superadmin.applications.company")}
                value={company}
                onChange={setCompany}
                searchable
                options={[{ value: ALL, label: t("superadmin.applications.allCompanies") }, ...(d?.companies ?? []).map((c) => ({ value: c.id, label: c.name }))]}
              />
            </div>
            <label className="flex flex-col gap-[6px] text-xs text-[#4B5468]">
              {t("superadmin.applications.jobTitle")}
              <input
                type="search"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder={t("superadmin.applications.jobTitlePlaceholder")}
                className={field}
              />
            </label>
          </div>

          {query.isPending ? (
            <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
          ) : query.isError || !d ? (
            <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
          ) : (
            <>
              <div className="mt-[18px] flex flex-wrap items-end gap-[16px]">
                <div data-db="admin.applications.count">
                  <p className="text-3xl text-[#141B2E]">{d.total.toLocaleString()}</p>
                  <p className="text-xs text-[#4B5468]">{t("superadmin.applications.total", { count: d.total })}</p>
                </div>
                <div className="flex flex-wrap gap-[6px]">
                  {d.byStatus
                    .sort((a, b) => b.count - a.count)
                    .map((s) => (
                      <span key={s.status} className="rounded-full bg-[#F1F4F8] px-[10px] py-[3px] text-xs text-[#4B5468]">
                        {statusLabel(t, s.status)} · {s.count}
                      </span>
                    ))}
                </div>
              </div>

              <p className="mt-[18px] text-sm text-[#141B2E]">{t("superadmin.applications.latest")}</p>
              {d.latest.length === 0 ? (
                <p className="mt-[8px] rounded-[12px] bg-[#F8FAFB] p-[14px] text-xs text-[#9AA3B2]">{t("superadmin.applications.none")}</p>
              ) : (
                <div className="mt-[8px] overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-xs">
                    <thead className="text-[#9AA3B2]">
                      <tr>
                        <th className="pb-[6px] font-normal">{t("superadmin.applications.applicant")}</th>
                        <th className="pb-[6px] font-normal">{t("superadmin.applications.jobTitle")}</th>
                        <th className="pb-[6px] font-normal">{t("superadmin.applications.company")}</th>
                        <th className="pb-[6px] font-normal">{t("superadmin.applications.step")}</th>
                        <th className="pb-[6px] text-right font-normal">{t("superadmin.applications.applied")}</th>
                      </tr>
                    </thead>
                    <tbody className="text-[#141B2E]">
                      {d.latest.map((a) => (
                        <tr key={a.id} className="border-t border-[#EAEDF2]">
                          <td className="max-w-[180px] truncate py-[7px]">{a.name}</td>
                          <td className="max-w-[180px] truncate py-[7px]">{a.jobTitle}</td>
                          <td className="max-w-[160px] truncate py-[7px] text-[#4B5468]">{a.company}</td>
                          <td className="py-[7px] text-[#4B5468]">{statusLabel(t, a.status)}</td>
                          <td className="py-[7px] text-right text-[#4B5468]" title={new Date(a.appliedAt).toLocaleString(dateLocale)}>
                            {relativeTimeAgo(t, a.appliedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </SuperadminDashboardShell>
  );
}
