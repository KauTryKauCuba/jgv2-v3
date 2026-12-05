import type { PublicCustomQuestion } from "@jobgiga-app/api/shared/screening-questions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { JobPostingDetails, PostingCard, toJobPosting, type JobPosting } from "@/components/jobs/job-posting-details";
import { RichTextContent } from "@/components/jobs/rich-text-content";
import { XIcon } from "@/components/landing/icons";
import { formatSalary } from "@/lib/jobs/format";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";

type ListData = Awaited<ReturnType<typeof orpc.admin.listJobPostings.call>>;
type PendingRow = ListData["pending"][number];

const REPORT_REASONS = ["spam", "scam", "discriminatory", "misleading", "inappropriate", "other"];

// The redesign's report rows: jobseekers' reports (job.report), from
// admin.listJobPostings.
type ReportRow = {
  report: { id: string; reason: string; details: string | null; createdAt: string };
  postingId: string;
  postingTitle: string;
  postingStatus: string;
  companyName: string;
  reporterName: string;
};

const TABS = ["pending", "active", "flagged", "expired", "reports"] as const;
type TabKey = (typeof TABS)[number];

/**
 * The redesign's JobseekerViewModal: a posting exactly as jobseekers see it
 * — the browse card ("In the job list") beside the full details panel
 * ("When they open it"). Rendered into <body> so a transformed/animated
 * ancestor can't trap the fixed overlay. `footer` holds the caller's actions.
 */
function JobseekerViewModal({
  posting,
  subtitle,
  onClose,
  footer,
}: {
  posting: JobPosting;
  subtitle: string;
  onClose: () => void;
  footer?: ReactNode;
}) {
  const { t } = useTranslation("common");
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-8" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("employerJobs.jobseekerView")}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-[1100px] flex-col overflow-hidden rounded-[24px] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_24px_48px_-16px_rgba(0,0,0,0.24)]"
      >
        <div className="flex items-center justify-between border-b border-black/[0.06] px-[22px] py-[16px]">
          <div>
            <p className="text-sm text-[#141B2E]">{t("employerJobs.jobseekerView")}</p>
            <p className="mt-[2px] text-xs text-[#9AA3B2]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full hover:bg-black/[0.04]"
            aria-label={t("superadmin.jobPostings.closeJobseekerView")}
          >
            <XIcon className="h-[14px] w-[14px]" />
          </button>
        </div>

        <div className="scrollbar-thin-teal flex-1 overflow-y-auto bg-brand-gold-page px-[16px] py-[20px] sm:px-[22px]">
          <div className="grid grid-cols-1 gap-[16px] lg:grid-cols-[300px_1fr] lg:items-start">
            {/* Stays put while the details panel scrolls (side-by-side layout only). */}
            <div className="lg:sticky lg:top-0">
              <p className="mb-[8px] text-xs text-[#9AA3B2]">{t("employerJobs.inTheJobList")}</p>
              <PostingCard posting={posting} selected />
            </div>
            <div>
              <p className="mb-[8px] text-xs text-[#9AA3B2]">{t("employerJobs.whenTheyOpenIt")}</p>
              <div className={gradientFrameClass("gold")}>
                <div className="rounded-[19px] bg-white p-[16px] sm:p-[24px]">
                  <JobPostingDetails posting={posting} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {footer && (
          <div className="flex flex-col gap-[8px] border-t border-black/[0.06] px-[22px] py-[16px] sm:flex-row">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Today in Malaysia as "YYYY-MM-DD" (the date picker's earliest day). */
function malaysiaToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
}

/** An ISO time → its Malaysian day, "YYYY-MM-DD". */
function malaysiaDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date(iso));
}

/**
 * v1's plan visibility days as one setting: how long a newly approved job
 * stays live (admin.setJobDays).
 */
function JobDaysSetting({ days }: { days: number }) {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const [value, setValue] = useState(String(days));
  const [saved, setSaved] = useState(false);
  const save = useMutation({ ...orpc.admin.setJobDays.mutationOptions(), meta: { suppressErrorToast: true } });
  useEffect(() => setValue(String(days)), [days]);
  const parsed = Number(value);
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= 365;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || parsed === days) return;
    setSaved(false);
    try {
      await save.mutateAsync({ days: parsed });
      queryClient.setQueryData<ListData>(orpc.admin.listJobPostings.queryKey(), (prev) => (prev ? { ...prev, jobDays: parsed } : prev));
      setSaved(true);
    } catch {
      // Shown below from save.isError.
    }
  }

  return (
    <form
      onSubmit={submit}
      data-db="admin.jobs.duration"
      className="mb-[16px] flex flex-col gap-[10px] rounded-[16px] border border-[#EAEDF2] bg-white p-[16px] sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="max-w-[520px]">
        <p className="text-sm text-[#141B2E]">{t("superadmin.jobPostings.duration.title")}</p>
        <p className="mt-[2px] text-xs text-[#4B5468]">{t("superadmin.jobPostings.duration.text")}</p>
        {save.isError && <p className="mt-[4px] text-xs text-red-500">{save.error instanceof Error ? save.error.message : t("superadmin.jobPostings.duration.error")}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-[8px]">
        <label className="flex h-[38px] items-center gap-[6px] rounded-[12px] border border-black/[0.1] px-[12px] focus-within:border-brand-teal-dark">
          <span className="sr-only">{t("superadmin.jobPostings.duration.label")}</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={365}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setSaved(false);
            }}
            className="w-[56px] bg-transparent text-sm text-[#141B2E] outline-none"
          />
          <span className="text-xs text-[#9AA3B2]">{t("superadmin.jobPostings.duration.days")}</span>
        </label>
        <button
          type="submit"
          disabled={!valid || parsed === days || save.isPending}
          className="flex h-[38px] items-center justify-center rounded-full bg-brand-teal-dark px-[16px] text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saved && parsed === days ? t("superadmin.jobPostings.duration.saved") : t("superadmin.jobPostings.duration.save")}
        </button>
      </div>
    </form>
  );
}

/**
 * The job's closing date, and changing it (admin.setJobExpiry). On an
 * expired job the new date puts it back on the site.
 */
function ClosingDate({
  posting,
  expired,
  onChanged,
}: {
  posting: { id: string; expiresAt: string | null };
  expired: boolean;
  onChanged: (posting: { id: string; status: string; expiresAt: string | null }) => void;
}) {
  const { t, i18n } = useTranslation("common");
  const dateLocale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState("");
  const change = useMutation({ ...orpc.admin.setJobExpiry.mutationOptions(), meta: { suppressErrorToast: true } });
  const shown = posting.expiresAt
    ? new Date(posting.expiresAt).toLocaleDateString(dateLocale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kuala_Lumpur",
      })
    : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!date) return;
    try {
      const data = await change.mutateAsync({ id: posting.id, date });
      setEditing(false);
      onChanged(data.posting);
    } catch {
      // Shown below from change.isError.
    }
  }

  return (
    <div data-db="admin.jobs.closingDate" className="mt-[10px] text-xs">
      {editing ? (
        <form onSubmit={submit} className="flex flex-col gap-[8px] border-t border-black/[0.06] pt-[12px]">
          <label className="flex flex-col gap-[4px]">
            <span className="text-[#4B5468]">{t("superadmin.jobPostings.newDateLabel")}</span>
            <input
              type="date"
              autoFocus
              min={malaysiaToday()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-[38px] w-full max-w-[220px] rounded-[12px] border border-black/[0.1] px-[12px] text-sm text-[#141B2E] outline-none focus:border-brand-teal-dark"
            />
          </label>
          <p className="text-[#9AA3B2]">{t("superadmin.jobPostings.dateHint")}</p>
          {change.isError && (
            <p className="text-red-500">{change.error instanceof Error ? change.error.message : t("superadmin.jobPostings.dateError")}</p>
          )}
          <div className="flex gap-[8px]">
            <button
              type="submit"
              disabled={!date || change.isPending}
              className="flex h-[36px] items-center justify-center rounded-full bg-brand-teal-dark px-[16px] text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("superadmin.jobPostings.saveDate")}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                change.reset();
              }}
              className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-[#141B2E] hover:bg-black/[0.03]"
            >
              {t("superadmin.cancel")}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-[8px]">
          <span className={expired ? "text-[#C2600A]" : "text-[#4B5468]"}>
            {shown
              ? t(expired ? "superadmin.jobPostings.expiredOn" : "superadmin.jobPostings.closes", { date: shown })
              : t("superadmin.jobPostings.noCloseDate")}
          </span>
          <button
            type="button"
            onClick={() => {
              setDate(posting.expiresAt && !expired ? malaysiaDay(posting.expiresAt) : "");
              setEditing(true);
            }}
            className="text-brand-teal-dark underline-offset-2 hover:underline"
          >
            {expired ? t("superadmin.jobPostings.reopen") : t("superadmin.jobPostings.changeDate")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The redesign's SuperadminJobPostingsView: pending postings to approve or
 * reject, live ones to flag, flagged ones awaiting the employer's fix, and
 * jobseekers' reports (admin.listJobPostings / admin.updateJobPosting).
 */
export function SuperadminJobPostingsView() {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const listQuery = useQuery({ ...orpc.admin.listJobPostings.queryOptions(), meta: { suppressErrorToast: true } });
  const updateMutation = useMutation(orpc.admin.updateJobPosting.mutationOptions());

  const [tab, setTab] = useState<TabKey>("pending");
  const [viewingRow, setViewingRow] = useState<PendingRow | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [flaggingId, setFlaggingId] = useState<string | null>(null);
  const [flagReason, setFlagReason] = useState("");
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows = listQuery.data?.pending ?? [];
  const activeRows = listQuery.data?.active ?? [];
  const flaggedRows = listQuery.data?.flagged ?? [];
  const expiredRows = listQuery.data?.expired ?? [];
  const reportRows = useMemo(() => (listQuery.data?.reports ?? []) as ReportRow[], [listQuery.data]);

  const visibleRows =
    tab === "pending" ? rows : tab === "active" ? activeRows : tab === "expired" ? expiredRows : flaggedRows;

  // Grouped by posting so a posting reported by several jobseekers shows as
  // one card listing every reason, rather than one row per report.
  const groupedReports = useMemo(() => {
    const groups = new Map<
      string,
      {
        postingId: string;
        postingTitle: string;
        postingStatus: string;
        companyName: string;
        reports: ReportRow["report"][];
        reporterNames: string[];
      }
    >();
    for (const r of reportRows) {
      const existing = groups.get(r.postingId);
      if (existing) {
        existing.reports.push(r.report);
        existing.reporterNames.push(r.reporterName);
      } else {
        groups.set(r.postingId, {
          postingId: r.postingId,
          postingTitle: r.postingTitle,
          postingStatus: r.postingStatus,
          companyName: r.companyName,
          reports: [r.report],
          reporterNames: [r.reporterName],
        });
      }
    }
    return Array.from(groups.values());
  }, [reportRows]);

  // Drops the posting from the lists straight away (as the redesign does),
  // then refetches everything admin.* so the dashboard counts follow.
  function removeLocally(change: (data: ListData) => ListData) {
    queryClient.setQueryData<ListData>(orpc.admin.listJobPostings.queryKey(), (prev) => (prev ? change(prev) : prev));
    void queryClient.invalidateQueries({ queryKey: orpc.admin.key() });
  }

  async function approve(id: string) {
    setError(null);
    setBusyId(id);
    try {
      await updateMutation.mutateAsync({ id, action: "approve" });
      removeLocally((d) => ({ ...d, pending: d.pending.filter((r) => r.posting.id !== id) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("superadmin.jobPostings.approveError"));
    } finally {
      setBusyId(null);
    }
  }

  async function reject(id: string) {
    if (!rejectReason.trim()) return;
    setError(null);
    setBusyId(id);
    try {
      await updateMutation.mutateAsync({ id, action: "reject", reason: rejectReason.trim() });
      removeLocally((d) => ({ ...d, pending: d.pending.filter((r) => r.posting.id !== id) }));
      setRejectingId(null);
      setRejectReason("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("superadmin.jobPostings.rejectError"));
    } finally {
      setBusyId(null);
    }
  }

  async function flag(id: string) {
    if (!flagReason.trim()) return;
    setError(null);
    setBusyId(id);
    try {
      await updateMutation.mutateAsync({ id, action: "flag", reason: flagReason.trim() });
      // Flagging moves the posting out of "active" — same loop-back-to-
      // pending workflow as rejecting, so it drops off this list until the
      // employer edits and resubmits it. Also clears any reports for it
      // since they're now resolved.
      removeLocally((d) => ({
        ...d,
        active: d.active.filter((r) => r.posting.id !== id),
        reports: (d.reports as ReportRow[]).filter((r) => r.postingId !== id),
      }));
      setFlaggingId(null);
      setFlagReason("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("superadmin.jobPostings.flagError"));
    } finally {
      setBusyId(null);
    }
  }

  async function dismissReports(postingId: string) {
    setError(null);
    setBusyId(postingId);
    try {
      await updateMutation.mutateAsync({ id: postingId, action: "dismiss_reports" });
      removeLocally((d) => ({ ...d, reports: (d.reports as ReportRow[]).filter((r) => r.postingId !== postingId) }));
      setDismissingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("superadmin.jobPostings.dismissError"));
    } finally {
      setBusyId(null);
    }
  }

  // What jobseekers would actually get — a hidden salary is stripped for
  // them server-side, so it's left out here too.
  function jobseekerPosting(row: PendingRow): JobPosting {
    const posting = row.posting.showSalary ? row.posting : { ...row.posting, salaryMin: null, salaryMax: null };
    return toJobPosting(t, {
      ...row,
      posting: { ...posting, customScreeningQuestions: posting.customScreeningQuestions as PublicCustomQuestion[] },
    });
  }

  return (
    <SuperadminDashboardShell
      active="job-postings"
      heading={t("superadmin.nav.job-postings")}
      subheading={t("superadmin.jobPostings.subheading")}
    >
      {listQuery.isPending ? (
        <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
      ) : listQuery.isError || !listQuery.data ? (
        <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
      ) : (
        <>
          <JobDaysSetting days={listQuery.data.jobDays} />
          <div
            role="tablist"
            aria-label={t("superadmin.jobPostings.tabsLabel")}
            className="scrollbar-hide inline-flex max-w-full gap-[4px] overflow-x-auto rounded-full bg-[#F1F4F8] p-[4px]"
          >
            {TABS.map((key) => {
              const count =
                key === "pending"
                  ? rows.length
                  : key === "active"
                    ? activeRows.length
                    : key === "flagged"
                      ? flaggedRows.length
                      : key === "expired"
                        ? expiredRows.length
                        : groupedReports.length;
              const selected = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  data-db="admin.posting.review"
                  aria-selected={selected}
                  onClick={() => setTab(key)}
                  className={`flex shrink-0 items-center gap-[6px] whitespace-nowrap rounded-full px-[16px] py-[8px] text-sm transition-colors ${
                    selected ? "bg-white text-[#141B2E] shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-[#4B5468] hover:text-[#141B2E]"
                  }`}
                >
                  {t(`superadmin.jobPostings.tabs.${key}`)}
                  <span className={selected ? "text-brand-teal-dark" : "text-[#9AA3B2]"}>{count}</span>
                </button>
              );
            })}
          </div>

          <div className={`mt-[16px] ${gradientFrameClass("teal")}`}>
            <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
              {error && <p className="text-xs text-red-500">{error}</p>}

              {tab === "reports" ? (
                groupedReports.length === 0 ? (
                  <p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">
                    {t("superadmin.jobPostings.empty.reports")}
                  </p>
                ) : (
                  <div className="mt-[14px] flex flex-col gap-[12px]">
                    {groupedReports.map((group) => (
                      <div key={group.postingId} className="rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[16px]">
                        <div className="flex flex-wrap items-start justify-between gap-[8px]">
                          <div>
                            <p data-db="job.title" className="text-sm text-[#141B2E]">{group.postingTitle}</p>
                            <p data-db="job.company" className="mt-[2px] text-xs text-[#4B5468]">{group.companyName}</p>
                          </div>
                          <span className="rounded-full bg-[#F1F4F8] px-[10px] py-[3px] text-xs text-[#4B5468]">
                            {t("superadmin.jobPostings.reportCount", { count: group.reports.length })}
                          </span>
                        </div>

                        <div className="mt-[10px] flex flex-col gap-[8px]">
                          {group.reports.map((r, i) => (
                            <div key={r.id} data-db="jobseeker.jobs.report" className="rounded-[12px] border border-[#FBDBBE] bg-[#FFF7F0] p-[10px]">
                              <div className="flex items-center justify-between gap-[8px]">
                                <span className="text-xs text-[#C2600A]">
                                  {REPORT_REASONS.includes(r.reason) ? t(`superadmin.jobPostings.reportReasons.${r.reason}`) : r.reason}
                                </span>
                                <span className="text-xs text-[#9A5209]">{group.reporterNames[i]}</span>
                              </div>
                              {r.details && <p className="mt-[4px] text-xs text-[#9A5209]">{r.details}</p>}
                            </div>
                          ))}
                        </div>

                        {flaggingId === group.postingId ? (
                          <div className="mt-[12px] flex flex-col gap-[8px] border-t border-black/[0.06] pt-[12px]">
                            <input
                              type="text"
                              autoFocus
                              value={flagReason}
                              onChange={(e) => setFlagReason(e.target.value)}
                              placeholder={t("superadmin.jobPostings.flagReasonPlaceholder")}
                              className="h-[38px] w-full rounded-[12px] border border-black/[0.1] px-[14px] text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2] focus:border-brand-teal-dark"
                            />
                            <div className="flex gap-[8px]">
                              <button
                                type="button"
                                disabled={!flagReason.trim() || busyId === group.postingId}
                                onClick={() => flag(group.postingId)}
                                className="flex h-[36px] items-center justify-center rounded-full bg-orange-500 px-[16px] text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                {t("superadmin.jobPostings.confirmFlag")}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setFlaggingId(null);
                                  setFlagReason("");
                                }}
                                className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-[#141B2E] hover:bg-black/[0.03]"
                              >
                                {t("superadmin.cancel")}
                              </button>
                            </div>
                          </div>
                        ) : dismissingId === group.postingId ? (
                          <div className="mt-[12px] flex flex-col gap-[8px] border-t border-black/[0.06] pt-[12px]">
                            <p className="text-xs text-[#4B5468]">{t("superadmin.jobPostings.dismissConfirmText")}</p>
                            <div className="flex gap-[8px]">
                              <button
                                type="button"
                                disabled={busyId === group.postingId}
                                onClick={() => dismissReports(group.postingId)}
                                className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-[#141B2E] hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {t("superadmin.jobPostings.confirmDismiss")}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDismissingId(null)}
                                className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-[#141B2E] hover:bg-black/[0.03]"
                              >
                                {t("superadmin.cancel")}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-[12px] flex gap-[8px] border-t border-black/[0.06] pt-[12px]">
                            {group.postingStatus === "active" && (
                              <button
                                type="button"
                                disabled={busyId === group.postingId}
                                onClick={() => setFlaggingId(group.postingId)}
                                className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-orange-600 hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {t("superadmin.jobPostings.flagPosting")}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyId === group.postingId}
                              onClick={() => setDismissingId(group.postingId)}
                              className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-[#4B5468] hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {t("superadmin.jobPostings.dismissReports")}
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : visibleRows.length === 0 ? (
                <p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">
                  {t(`superadmin.jobPostings.empty.${tab}`)}
                </p>
              ) : (
                <div className="mt-[14px] flex flex-col gap-[12px]">
                  {visibleRows.map((row) => {
                    const { posting, companyName } = row;
                    return (
                      <div key={posting.id} className="rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[16px]">
                        <div className="flex flex-wrap items-start justify-between gap-[8px]">
                          <div>
                            <p data-db="job.title" className="text-sm text-[#141B2E]">{posting.title}</p>
                            <p data-db="job.company" className="mt-[2px] text-xs text-[#4B5468]">{companyName}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-[8px]">
                            <span data-db="postJob.industry" className="rounded-full bg-[#F1F4F8] px-[10px] py-[3px] text-xs text-[#4B5468]">
                              {posting.industry ?? t("superadmin.jobPostings.noIndustry")}
                            </span>
                            <button
                              type="button"
                              onClick={() => setViewingRow(row)}
                              className="flex h-[28px] items-center rounded-full border border-brand-teal-dark/30 px-[12px] text-xs text-brand-teal-dark hover:bg-brand-teal-soft"
                            >
                              {t("superadmin.jobPostings.viewAsJobseeker")}
                            </button>
                          </div>
                        </div>

                        <div className="mt-[8px] flex flex-wrap items-center gap-x-[8px] gap-y-[2px] text-xs text-[#4B5468]">
                          <span data-db="job.location">{posting.location || t("dashboard.locationNotSet")}</span>
                          <span className="text-[#C7CDD7]">·</span>
                          <span data-db="job.salary">
                            {formatSalary(t, posting.salaryMin, posting.salaryMax, posting.salaryPeriod) ??
                              t("dashboard.salaryNotDisclosed")}
                            {!posting.showSalary && t("superadmin.jobPostings.salaryHidden")}
                          </span>
                          <span className="text-[#C7CDD7]">·</span>
                          <span data-db="job.openings">{t("superadmin.jobPostings.openings", { count: posting.openings })}</span>
                        </div>

                        {posting.description && (
                          <div data-db="job.description">
                            <RichTextContent html={posting.description} className="mt-[10px] text-xs text-[#4B5468]" />
                          </div>
                        )}

                        {posting.skills.length > 0 && (
                          <div data-db="job.skills" className="mt-[10px] flex flex-wrap gap-[6px]">
                            {posting.skills.map((skill) => (
                              <span key={skill} className="rounded-full bg-brand-teal-soft px-[10px] py-[4px] text-xs text-brand-teal-dark">
                                {skill}
                              </span>
                            ))}
                          </div>
                        )}

                        {(tab === "active" || tab === "flagged" || tab === "expired") && (
                          <ClosingDate
                            key={`${posting.id}:${posting.expiresAt}`}
                            posting={posting}
                            expired={tab === "expired"}
                            onChanged={(updated) => {
                              // A reopened job moves to Active; a moved date shows at once.
                              const merged = { ...row, posting: { ...row.posting, status: updated.status, expiresAt: updated.expiresAt } };
                              const swap = (list: PendingRow[]) => list.map((r) => (r.posting.id === updated.id ? merged : r));
                              removeLocally((d) =>
                                tab === "expired"
                                  ? {
                                      ...d,
                                      expired: d.expired.filter((r) => r.posting.id !== updated.id),
                                      active: [merged, ...d.active],
                                    }
                                  : { ...d, active: swap(d.active), flagged: swap(d.flagged) },
                              );
                            }}
                          />
                        )}

                        {tab === "flagged" && posting.flagReason && (
                          <div data-db="admin.posting.review" className="mt-[10px] rounded-[12px] border border-[#FBDBBE] bg-[#FFF7F0] p-[12px]">
                            <p className="mb-[4px] text-xs text-[#C2600A]">{t("superadmin.jobPostings.flaggedAwaitingFix")}</p>
                            <p className="text-xs text-[#9A5209]">{posting.flagReason}</p>
                          </div>
                        )}

                        {tab === "pending" &&
                          (rejectingId === posting.id ? (
                            <div className="mt-[12px] flex flex-col gap-[8px] border-t border-black/[0.06] pt-[12px]">
                              <input
                                type="text"
                                autoFocus
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                placeholder={t("superadmin.jobPostings.rejectReasonPlaceholder")}
                                className="h-[38px] w-full rounded-[12px] border border-black/[0.1] px-[14px] text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2] focus:border-brand-teal-dark"
                              />
                              <div className="flex gap-[8px]">
                                <button
                                  type="button"
                                  disabled={!rejectReason.trim() || busyId === posting.id}
                                  onClick={() => reject(posting.id)}
                                  className="flex h-[36px] items-center justify-center rounded-full bg-red-500 px-[16px] text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  {t("superadmin.jobPostings.confirmRejection")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectingId(null);
                                    setRejectReason("");
                                  }}
                                  className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-[#141B2E] hover:bg-black/[0.03]"
                                >
                                  {t("superadmin.cancel")}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-[12px] flex gap-[8px] border-t border-black/[0.06] pt-[12px]">
                              <button
                                type="button"
                                disabled={busyId === posting.id}
                                onClick={() => approve(posting.id)}
                                className="flex h-[36px] items-center justify-center rounded-full bg-brand-teal-dark px-[16px] text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {t("superadmin.jobPostings.approve")}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === posting.id}
                                onClick={() => setRejectingId(posting.id)}
                                className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-red-500 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {t("superadmin.jobPostings.reject")}
                              </button>
                            </div>
                          ))}

                        {tab === "active" &&
                          (flaggingId === posting.id ? (
                            <div className="mt-[12px] flex flex-col gap-[8px] border-t border-black/[0.06] pt-[12px]">
                              <input
                                type="text"
                                autoFocus
                                value={flagReason}
                                onChange={(e) => setFlagReason(e.target.value)}
                                placeholder={t("superadmin.jobPostings.flagReasonPlaceholder")}
                                className="h-[38px] w-full rounded-[12px] border border-black/[0.1] px-[14px] text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2] focus:border-brand-teal-dark"
                              />
                              <div className="flex gap-[8px]">
                                <button
                                  type="button"
                                  disabled={!flagReason.trim() || busyId === posting.id}
                                  onClick={() => flag(posting.id)}
                                  className="flex h-[36px] items-center justify-center rounded-full bg-orange-500 px-[16px] text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  {t("superadmin.jobPostings.confirmFlag")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFlaggingId(null);
                                    setFlagReason("");
                                  }}
                                  className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-[#141B2E] hover:bg-black/[0.03]"
                                >
                                  {t("superadmin.cancel")}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-[12px] flex gap-[8px] border-t border-black/[0.06] pt-[12px]">
                              <button
                                type="button"
                                disabled={busyId === posting.id}
                                onClick={() => setFlaggingId(posting.id)}
                                className="flex h-[36px] items-center justify-center rounded-full border border-black/[0.1] px-[16px] text-sm text-orange-600 hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {t("superadmin.jobPostings.flagPosting")}
                              </button>
                            </div>
                          ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {viewingRow && (
        <JobseekerViewModal
          posting={jobseekerPosting(viewingRow)}
          subtitle={t("superadmin.jobPostings.jobseekerViewSubtitle", { company: viewingRow.companyName })}
          onClose={() => setViewingRow(null)}
          footer={
            tab === "pending" ? (
              <>
                <button
                  type="button"
                  disabled={busyId === viewingRow.posting.id}
                  onClick={async () => {
                    await approve(viewingRow.posting.id);
                    setViewingRow(null);
                  }}
                  className="flex h-[38px] items-center justify-center rounded-full bg-brand-teal-dark px-[22px] text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-1"
                >
                  {t("superadmin.jobPostings.approve")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    // Rejecting needs a reason — typed back on the list.
                    setRejectingId(viewingRow.posting.id);
                    setViewingRow(null);
                  }}
                  className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] px-[22px] text-sm text-red-500 hover:bg-red-50"
                >
                  {t("superadmin.jobPostings.reject")}
                </button>
              </>
            ) : undefined
          }
        />
      )}
    </SuperadminDashboardShell>
  );
}
