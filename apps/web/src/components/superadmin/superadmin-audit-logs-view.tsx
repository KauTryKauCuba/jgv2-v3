import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dropdown } from "@/components/landing/dropdown";
import { SearchIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";

// v1's admin/audit-logs (list) and audit-logs/$id (one entry) in the
// superadmin style: who did what, when, to which record — and whether it
// worked. Data: admin.auditLogs / admin.auditLog (v1's audit_logs table).

const ALL = "__all__";
const field = "h-[38px] w-full rounded-[12px] border border-black/[0.1] px-[12px] text-sm text-[#141B2E] outline-none focus:border-brand-teal-dark";

function actionLabel(t: (k: string, o?: Record<string, unknown>) => string, action: string) {
  return t(`superadmin.audit.actions.${action.replace(/\./g, "_")}`, { defaultValue: action });
}

export function SuperadminAuditLogsView() {
  const { t, i18n } = useTranslation("common");
  const dateLocale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";
  const [action, setAction] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const input = {
    action: action === ALL ? undefined : action,
    status: status === ALL ? undefined : (status as "success" | "failure"),
    search: search.trim() || undefined,
    from: from || undefined,
    to: to || undefined,
    page,
  };
  const query = useQuery({
    ...orpc.admin.auditLogs.queryOptions({ input }),
    placeholderData: (prev) => prev,
    meta: { suppressErrorToast: true },
  });
  const d = query.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  const reset = () => setPage(0);

  return (
    <SuperadminDashboardShell active="audit-logs" heading={t("superadmin.nav.audit-logs")} subheading={t("superadmin.audit.subheading")}>
      <div className="rounded-[20px] bg-gradient-to-br from-brand-teal via-white to-brand-teal p-px shadow-[0_1px_2px_rgba(0,0,0,0.04),0_16px_40px_-24px_rgba(20,27,46,0.2)]">
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
          <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-2 xl:grid-cols-5">
            <div className="flex items-center gap-[8px] self-end rounded-[12px] border border-black/[0.1] px-[12px] focus-within:border-brand-teal-dark xl:col-span-2">
              <SearchIcon className="h-[13px] w-[13px] shrink-0 text-[#9AA3B2]" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  reset();
                }}
                placeholder={t("superadmin.audit.searchPlaceholder")}
                aria-label={t("superadmin.audit.searchPlaceholder")}
                className="h-[38px] w-full bg-transparent text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2]"
              />
            </div>
            <Dropdown
              label={t("superadmin.audit.action")}
              value={action}
              searchable
              onChange={(v) => {
                setAction(v);
                reset();
              }}
              options={[
                { value: ALL, label: t("superadmin.audit.allActions") },
                ...(d?.actions ?? []).map((a) => ({ value: a, label: actionLabel(t, a) })),
              ]}
            />
            <label className="flex flex-col gap-[6px] text-xs text-[#4B5468]">
              {t("superadmin.applications.from")}
              <input type="date" value={from} max={to || undefined} onChange={(e) => (setFrom(e.target.value), reset())} className={field} />
            </label>
            <label className="flex flex-col gap-[6px] text-xs text-[#4B5468]">
              {t("superadmin.applications.to")}
              <input type="date" value={to} min={from || undefined} onChange={(e) => (setTo(e.target.value), reset())} className={field} />
            </label>
          </div>
          <div className="mt-[10px] flex flex-wrap items-center gap-[6px]">
            {[ALL, "success", "failure"].map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={status === s}
                onClick={() => {
                  setStatus(s);
                  reset();
                }}
                className={`rounded-full px-[12px] py-[5px] text-xs ${
                  status === s ? "bg-brand-teal-dark text-white" : "border border-black/[0.1] text-[#4B5468] hover:bg-black/[0.03]"
                }`}
              >
                {s === ALL ? t("superadmin.audit.allOutcomes") : t(`superadmin.audit.status.${s}`)}
              </button>
            ))}
            {d && <span className="ml-auto text-xs text-[#9AA3B2]">{t("superadmin.audit.count", { count: d.total })}</span>}
          </div>

          {query.isPending ? (
            <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
          ) : query.isError || !d ? (
            <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
          ) : d.rows.length === 0 ? (
            <p className="mt-[14px] rounded-[12px] bg-[#F8FAFB] p-[14px] text-xs text-[#9AA3B2]">{t("superadmin.audit.none")}</p>
          ) : (
            <>
              <div data-db="admin.audit.list" className="mt-[14px] overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="text-[#9AA3B2]">
                    <tr>
                      <th className="pb-[6px] font-normal">{t("superadmin.audit.when")}</th>
                      <th className="pb-[6px] font-normal">{t("superadmin.audit.who")}</th>
                      <th className="pb-[6px] font-normal">{t("superadmin.audit.action")}</th>
                      <th className="pb-[6px] font-normal">{t("superadmin.audit.record")}</th>
                      <th className="pb-[6px] text-right font-normal">{t("superadmin.audit.outcome")}</th>
                    </tr>
                  </thead>
                  <tbody className="text-[#141B2E]">
                    {d.rows.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => setOpenId(r.id)}
                        className="cursor-pointer border-t border-[#EAEDF2] hover:bg-[#F8FAFB]"
                      >
                        <td className="whitespace-nowrap py-[8px] pr-[10px] text-[#4B5468]">{new Date(r.createdAt).toLocaleString(dateLocale)}</td>
                        <td className="max-w-[220px] py-[8px] pr-[10px]">
                          <span className="block truncate">{r.userEmail ?? "—"}</span>
                          <span className="block truncate text-[#9AA3B2]">
                            {r.userRole === "admin" ? t("superadmin.users.admin") : r.company ? `${r.company}${r.orgMemberRole ? ` · ${r.orgMemberRole}` : ""}` : ""}
                          </span>
                        </td>
                        <td className="py-[8px] pr-[10px]">{actionLabel(t, r.action)}</td>
                        <td className="max-w-[200px] truncate py-[8px] pr-[10px] text-[#4B5468]">
                          {r.resourceType ? `${r.resourceType}${r.resourceId ? ` · ${r.resourceId}` : ""}` : "—"}
                        </td>
                        <td className="py-[8px] text-right">
                          <span
                            className={`rounded-full px-[8px] py-[2px] ${r.status === "success" ? "bg-[#E7F6EC] text-[#2F7D4F]" : "bg-[#FDECEC] text-[#C0362C]"}`}
                          >
                            {t(`superadmin.audit.status.${r.status}`)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pages > 1 && (
                <div className="mt-[12px] flex items-center justify-end gap-[10px] text-xs text-[#4B5468]">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage(page - 1)}
                    className="rounded-full border border-black/[0.1] px-[10px] py-[4px] disabled:opacity-40"
                  >
                    ‹
                  </button>
                  <span>{t("notifications.page.pageOf", { page: page + 1, count: pages })}</span>
                  <button
                    type="button"
                    disabled={page >= pages - 1}
                    onClick={() => setPage(page + 1)}
                    className="rounded-full border border-black/[0.1] px-[10px] py-[4px] disabled:opacity-40"
                  >
                    ›
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {openId && <AuditEntryModal id={openId} onClose={() => setOpenId(null)} />}
    </SuperadminDashboardShell>
  );
}

function Values({ title, value }: { title: string; value: unknown }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-[#9AA3B2]">{title}</p>
      <pre className="mt-[4px] max-h-[260px] overflow-auto rounded-[10px] bg-[#F8FAFB] p-[10px] text-[11px] leading-[16px] whitespace-pre-wrap [overflow-wrap:anywhere] text-[#141B2E]">
        {value === null || value === undefined ? "—" : JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

function AuditEntryModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, i18n } = useTranslation("common");
  const dateLocale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";
  const query = useQuery({ ...orpc.admin.auditLog.queryOptions({ input: { id } }), meta: { suppressErrorToast: true } });
  const e = query.data;
  return (
    <Modal onClose={onClose} ariaLabel={t("superadmin.audit.entryTitle")} large>
      {query.isPending ? (
        <p className="text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
      ) : !e ? (
        <p className="text-xs text-red-500">{t("superadmin.loadError")}</p>
      ) : (
        <div data-db="admin.audit.entry" className="flex flex-col gap-[12px]">
          <div className="flex items-start justify-between gap-[10px]">
            <div>
              <p className="text-sm font-semibold text-[#141B2E]">{actionLabel(t, e.action)}</p>
              <p className="text-xs text-[#9AA3B2]">
                {e.action} · {new Date(e.createdAt).toLocaleString(dateLocale)}
              </p>
            </div>
            <span
              className={`rounded-full px-[10px] py-[3px] text-xs ${e.status === "success" ? "bg-[#E7F6EC] text-[#2F7D4F]" : "bg-[#FDECEC] text-[#C0362C]"}`}
            >
              {t(`superadmin.audit.status.${e.status}`)}
            </span>
          </div>
          {e.errorMessage && <p className="rounded-[10px] bg-[#FDF1F1] px-[12px] py-[8px] text-xs text-[#C0362C]">{e.errorMessage}</p>}
          <dl className="grid grid-cols-1 gap-[8px] text-xs sm:grid-cols-2">
            {[
              [t("superadmin.audit.who"), `${e.userEmail ?? "—"}${e.userRole === "admin" ? ` (${t("superadmin.users.admin")})` : ""}`],
              [t("superadmin.audit.company"), e.company ? `${e.company}${e.orgMemberRole ? ` · ${e.orgMemberRole}` : ""}` : "—"],
              [t("superadmin.audit.record"), e.resourceType ? `${e.resourceType} · ${e.resourceId ?? "—"}` : "—"],
              [t("superadmin.audit.ip"), e.ipAddress ?? "—"],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[#9AA3B2]">{k}</dt>
                <dd className="[overflow-wrap:anywhere] text-[#141B2E]">{v}</dd>
              </div>
            ))}
            <div className="sm:col-span-2">
              <dt className="text-[#9AA3B2]">{t("superadmin.audit.browser")}</dt>
              <dd className="[overflow-wrap:anywhere] text-[#141B2E]">{e.userAgent ?? "—"}</dd>
            </div>
          </dl>
          <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-2">
            <Values title={t("superadmin.audit.before")} value={e.oldValues} />
            <Values title={t("superadmin.audit.after")} value={e.newValues} />
          </div>
        </div>
      )}
    </Modal>
  );
}
