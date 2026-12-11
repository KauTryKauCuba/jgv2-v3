import type { AppRouterClient } from "@jobgiga-app/api/routers/index";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarIcon, UserIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { INTERVIEW_RESPONSE_STATUS_COLOR, STATUS_ICON, STATUS_ORDER, STATUS_TILE_GRADIENT } from "@/lib/applicants/status";
import { APPLICATION_STATUS_COLOR, relativeTimeAgo, statusLabel } from "@/lib/dashboard/pipeline";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { AiInterviewApplicationCard } from "@/components/video-interviews/ai-interview-application-card";
import { ApplicationFormFill } from "@/components/application-form/application-form-fill";
import { ApplicationTracker } from "./application-tracker";
import { InterviewCountdown } from "./interview-countdown";
import { JobseekerDashboardShell } from "./jobseeker-dashboard-shell";

type MyApplication = Awaited<ReturnType<AppRouterClient["application"]["myApplications"]>>[number];
type InterviewReply = "accepted" | "declined" | "reschedule_requested";

// The steps where the interview card shows (the redesign's list).
const INTERVIEW_CARD_STATUSES = ["interview", "interviewed", "evaluation", "evaluated"];
// Once decided, there's nothing left to withdraw (the API refuses it too).
const CLOSED_STATUSES = ["hired", "rejected", "withdrawn"];

/**
 * The redesign's JobseekerApplicationsView (/jobseeker/applications): every
 * application with its progress tracker, and the latest interview — where
 * the jobseeker accepts, declines or asks to reschedule it, then confirms
 * they attended once its time arrives.
 *
 * Data: application.myApplications; replies go through
 * application.respondToInterview / confirmAttendance (v1's interviews row,
 * which the employer's Applicants and Interviews pages read).
 * The AI interview card comes from aiInterview.mySummaries.
 */
export function JobseekerApplicationsView() {
  const { t, i18n } = useTranslation("common");
  const queryClient = useQueryClient();
  const applicationsQuery = useQuery(orpc.application.myApplications.queryOptions());
  const resumeQuery = useQuery(orpc.jobseeker.myResume.queryOptions());
  // The AI interview card on each application (the redesign's aiInterview row field).
  const aiInterviewsQuery = useQuery({ ...orpc.aiInterview.mySummaries.queryOptions(), meta: { suppressErrorToast: true } });
  const aiInterviews = aiInterviewsQuery.data ?? {};
  const respondMutation = useMutation({
    ...orpc.application.respondToInterview.mutationOptions(),
    meta: { suppressErrorToast: true },
  });
  const attendanceMutation = useMutation({
    ...orpc.application.confirmAttendance.mutationOptions(),
    meta: { suppressErrorToast: true },
  });
  // Captured once — calling Date.now() during render is impure.
  const [now] = useState(() => Date.now());
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [responseError, setResponseError] = useState<string | null>(null);
  // v1's Withdraw: the application being confirmed.
  const [withdrawing, setWithdrawing] = useState<MyApplication | null>(null);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const withdrawMutation = useMutation({
    ...orpc.application.withdraw.mutationOptions(),
    meta: { suppressErrorToast: true },
    onSuccess: async () => {
      setWithdrawing(null);
      // Also the job list's "Applied" buttons and Saved Jobs: it can be applied to again.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.application.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.job.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.aiInterview.key() }),
      ]);
    },
    onError: (err) => setWithdrawError(err.message || t("myApplications.withdraw.error")),
  });
  // v1's Job Application Form, open for this application.
  const [formFor, setFormFor] = useState<string | null>(null);

  const rows = applicationsQuery.data ?? [];
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-US";

  function patchRow(applicationId: string, patch: Partial<MyApplication["application"]>) {
    queryClient.setQueryData<MyApplication[]>(orpc.application.myApplications.queryKey(), (old) =>
      old?.map((row) =>
        row.application.id === applicationId ? { ...row, application: { ...row.application, ...patch } } : row,
      ),
    );
  }

  async function respondToInterview(applicationId: string, response: InterviewReply) {
    setResponseError(null);
    setRespondingId(applicationId);
    try {
      await respondMutation.mutateAsync({ applicationId, response });
      patchRow(applicationId, { interviewResponseStatus: response });
    } catch (err) {
      setResponseError(err instanceof Error ? err.message : t("myApplications.responseError"));
    } finally {
      setRespondingId(null);
    }
  }

  async function confirmAttendance(applicationId: string) {
    setResponseError(null);
    setRespondingId(applicationId);
    try {
      await attendanceMutation.mutateAsync({ applicationId });
      patchRow(applicationId, { jobseekerConfirmedAttendance: true });
    } catch (err) {
      setResponseError(err instanceof Error ? err.message : t("myApplications.attendanceError"));
    } finally {
      setRespondingId(null);
    }
  }

  return (
    <JobseekerDashboardShell
      active="applications"
      heading={t("myApplications.heading")}
      subheading={t("myApplications.subheading")}
      resume={resumeQuery.data ?? null}
    >
      {applicationsQuery.isPending ? (
        <p className="rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
      ) : (
        <div className={`animate-fade-in-up ${gradientFrameClass("gold")}`}>
          <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <p className="mb-[12px] text-sm text-[#141B2E]">{t("myApplications.atAGlance")}</p>
            <div className="grid grid-cols-2 gap-[12px] sm:grid-cols-4 lg:grid-cols-5">
              {/* Same tile treatment as the employer's "Applicants at a glance". */}
              <div
                style={{ backgroundImage: "linear-gradient(to bottom, #C9CFDA, white 90%)" }}
                className={`gradient-noise relative flex flex-col gap-[4px] overflow-hidden rounded-[14px] p-[14px] ${
                  rows.length > 0 ? "" : "opacity-60"
                }`}
              >
                <span aria-hidden className="pointer-events-none absolute -top-[10%] -right-[10%]">
                  <UserIcon
                    className="icon-gradient-color h-[48px] w-[48px] opacity-40"
                    strokeWidth={0.7}
                    style={{ "--icon-accent": "#C9CFDA" } as React.CSSProperties}
                  />
                </span>
                <div className="relative flex items-start justify-between">
                  <span className="text-xl text-[#141B2E]">{rows.length}</span>
                  <UserIcon className="h-[16px] w-[16px] text-[#9AA3B2]" />
                </div>
                <span className="relative text-xs text-[#4B5468]">{t("myApplications.total")}</span>
              </div>
              {STATUS_ORDER.map((status) => {
                const count = rows.filter((a) => a.application.status === status).length;
                const color = APPLICATION_STATUS_COLOR[status] ?? APPLICATION_STATUS_COLOR.applied!;
                const Icon = STATUS_ICON[status]!;
                const gradient = STATUS_TILE_GRADIENT[status]!;
                return (
                  <div
                    key={status}
                    data-status-tile={status}
                    style={{ backgroundImage: `linear-gradient(to bottom, ${gradient}, white 90%)` }}
                    className={`gradient-noise relative flex flex-col gap-[4px] overflow-hidden rounded-[14px] p-[14px] ${
                      count > 0 ? "" : "opacity-60"
                    }`}
                  >
                    <span aria-hidden className="pointer-events-none absolute -top-[10%] -right-[10%]">
                      <Icon
                        className="icon-gradient-color h-[48px] w-[48px] opacity-40"
                        strokeWidth={0.7}
                        style={{ "--icon-accent": gradient } as React.CSSProperties}
                      />
                    </span>
                    <div className="relative flex items-start justify-between">
                      <span className="text-xl text-[#141B2E]">{count}</span>
                      <Icon className={`h-[16px] w-[16px] ${color.text}`} />
                    </div>
                    <span className={`relative text-xs ${color.text}`}>{statusLabel(t, status)}</span>
                  </div>
                );
              })}
            </div>

            <div className="mt-[24px]">
              <p data-db="jobseeker.applications.list" className="text-sm text-[#141B2E]">{t("myApplications.all")}</p>
              {responseError && <p className="mt-[6px] text-xs text-red-500">{responseError}</p>}

              {rows.length === 0 ? (
                <p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">
                  {t("dashboard.jobseeker.noApplications")}
                </p>
              ) : (
                <div className="mt-[10px] flex flex-col gap-[10px]">
                  {rows.map((row) => {
                    const { application, posting, companyName, events, responsiveness } = row;
                    const color = APPLICATION_STATUS_COLOR[application.status] ?? APPLICATION_STATUS_COLOR.applied!;
                    const details = application.interviewDetails;
                    const responseStatus = application.interviewResponseStatus;
                    const responseColor = responseStatus ? INTERVIEW_RESPONSE_STATUS_COLOR[responseStatus] : null;
                    const interviewTimeHasPassed = !!details && new Date(details.scheduledAt).getTime() <= now;
                    const busy = respondingId === application.id;
                    return (
                      <div
                        key={application.id}
                        data-application-id={application.id}
                        className="flex flex-col gap-[10px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]"
                      >
                        <div className="flex flex-col gap-[8px] sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0 flex-1">
                            <p data-db="job.title" className="truncate text-sm text-[#141B2E]">{posting.title}</p>
                            <p data-db="job.company" className="mt-[2px] text-xs text-[#4B5468]">
                              {companyName} · {posting.location || t("dashboard.locationNotSet")}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-[10px]">
                            <span data-db="application.appliedAt" className="text-xs text-[#9AA3B2]">
                              {t("dashboard.jobseeker.applied", { when: relativeTimeAgo(t, application.appliedAt) })}
                            </span>
                            <span
                              data-testid="application-status"
                              data-db="application.status"
                              className={`rounded-full px-[10px] py-[3px] text-xs ${color.bg} ${color.text}`}
                            >
                              {statusLabel(t, application.status)}
                            </span>
                          </div>
                        </div>

                        <div data-db="application.stages">
                        <ApplicationTracker
                          status={application.status}
                          appliedAt={application.appliedAt}
                          events={events}
                          companyName={companyName}
                          responsiveness={responsiveness}
                          now={now}
                        />
                        </div>

                        <div data-db="jobseeker.aiInterview">
                          <AiInterviewApplicationCard summary={aiInterviews[application.id]} companyName={companyName} />
                        </div>

                        {INTERVIEW_CARD_STATUSES.includes(application.status) && details && (
                          <div className="rounded-[12px] bg-[#F1ECFB] p-[12px]">
                            <div className="flex flex-wrap items-center justify-between gap-[6px]">
                              <p data-db="interview.roundMode" className="flex items-center gap-[6px] text-xs text-[#7C5CD1]">
                                <CalendarIcon className="h-[12px] w-[12px]" />
                                {t("myApplications.interview.round", {
                                  round: details.round,
                                  mode: t(`dashboard.interviewModes.${details.mode}`),
                                })}
                              </p>
                              {responseStatus && responseColor && (
                                <span
                                  data-testid="interview-response"
                                  data-db="employer.interviews.response"
                                  className={`rounded-full px-[9px] py-[2px] text-xs ${responseColor.bg} ${responseColor.text}`}
                                >
                                  {t(`applicants.interview.response.${responseStatus}`)}
                                </span>
                              )}
                            </div>
                            <p data-db="interview.when" className="mt-[4px] text-xs text-[#4B5468]">
                              {new Date(details.scheduledAt).toLocaleString(locale, {
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                              })}
                              {details.durationMinutes
                                ? ` · ${t("myApplications.interview.minutes", { count: details.durationMinutes })}`
                                : ""}
                            </p>
                            <InterviewCountdown scheduledAt={details.scheduledAt} className="mt-[4px] text-xs text-[#7C5CD1]" />
                            {details.mode === "onsite" && details.location && (
                              <p className="mt-[4px] text-xs text-[#4B5468]">📍 {details.location}</p>
                            )}
                            {details.mode === "online" && details.meetingLink && (
                              <p className="mt-[4px] truncate text-xs text-[#7C5CD1]">🔗 {details.meetingLink}</p>
                            )}
                            {details.notes && <p className="mt-[4px] text-xs text-[#4B5468]">{details.notes}</p>}

                            {responseStatus === "pending" && (
                              <div data-db="jobseeker.applications.interview" className="mt-[10px] flex flex-wrap gap-[6px]">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => respondToInterview(application.id, "accepted")}
                                  className="flex h-[30px] items-center justify-center rounded-full bg-brand-gold-dark px-[14px] text-sm text-[#141B2E] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {t("myApplications.interview.accept")}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => respondToInterview(application.id, "reschedule_requested")}
                                  className="flex h-[30px] items-center justify-center rounded-full border border-black/[0.1] px-[14px] text-sm text-[#141B2E] hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {t("myApplications.interview.reschedule")}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => respondToInterview(application.id, "declined")}
                                  className="flex h-[30px] items-center justify-center rounded-full border border-red-200 px-[14px] text-sm text-red-500 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {t("myApplications.interview.decline")}
                                </button>
                              </div>
                            )}

                            {responseStatus !== "declined" &&
                              responseStatus !== "reschedule_requested" &&
                              responseStatus !== "pending" &&
                              !application.jobseekerConfirmedAttendance && (
                                <div className="mt-[10px]">
                                  {!interviewTimeHasPassed && (
                                    <p className="mb-[6px] text-xs text-[#4B5468]">{t("myApplications.interview.unlocksLater")}</p>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busy || !interviewTimeHasPassed}
                                    data-db="jobseeker.applications.interview"
                                    onClick={() => confirmAttendance(application.id)}
                                    className="flex h-[30px] items-center justify-center rounded-full bg-brand-gold-dark px-[14px] text-sm text-[#141B2E] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    {t("myApplications.interview.attended")}
                                  </button>
                                </div>
                              )}
                            {application.jobseekerConfirmedAttendance && (
                              <p className="mt-[10px] text-xs text-brand-teal-dark">✓ {t("myApplications.interview.confirmed")}</p>
                            )}
                          </div>
                        )}

                        {application.applicationForm !== "none" && (
                          <div
                            data-db="applicationForm.answers"
                            className="flex flex-col gap-[8px] rounded-[12px] border border-[#F3E3B5] bg-[#FFF8E6] p-[12px] sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div>
                              <p className="text-xs text-[#141B2E]">{t("applicationForm.title")}</p>
                              <p className="text-xs text-[#4B5468]">
                                {application.applicationForm === "submitted"
                                  ? t("applicationForm.row.sent", { company: companyName })
                                  : t("applicationForm.row.todo", { company: companyName })}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setFormFor(application.id)}
                              className={`flex h-[30px] shrink-0 items-center justify-center rounded-full px-[14px] text-sm ${
                                application.applicationForm === "submitted"
                                  ? "border border-black/[0.1] text-[#141B2E] hover:bg-black/[0.03]"
                                  : "bg-brand-gold-dark text-[#141B2E] hover:opacity-90"
                              }`}
                            >
                              {application.applicationForm === "submitted" ? t("applicationForm.row.view") : t("applicationForm.row.fill")}
                            </button>
                          </div>
                        )}

                        {!CLOSED_STATUSES.includes(application.status) && (
                          <button
                            type="button"
                            data-db="application.withdraw"
                            onClick={() => {
                              setWithdrawError(null);
                              setWithdrawing(row);
                            }}
                            className="self-end text-xs text-[#9AA3B2] hover:text-red-500 hover:underline"
                          >
                            {t("myApplications.withdraw.button")}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {withdrawing && (
        <Modal onClose={withdrawMutation.isPending ? undefined : () => setWithdrawing(null)} ariaLabel={t("myApplications.withdraw.title")}>
          <p className="text-sm font-semibold text-[#141B2E]">{t("myApplications.withdraw.title")}</p>
          <p className="mt-[4px] text-xs leading-[17px] text-[#4B5468]">
            {t("myApplications.withdraw.body", { job: withdrawing.posting.title, company: withdrawing.companyName })}
          </p>
          {withdrawError && <p className="mt-[8px] text-xs text-red-500">{withdrawError}</p>}
          <div className="mt-[14px] flex gap-[8px]">
            <button
              type="button"
              disabled={withdrawMutation.isPending}
              onClick={() => withdrawMutation.mutate({ id: withdrawing.application.id })}
              className="flex h-[40px] flex-1 items-center justify-center rounded-full bg-[#E5484D] text-sm text-white hover:opacity-90 disabled:opacity-60"
            >
              {withdrawMutation.isPending ? t("myApplications.withdraw.pending") : t("myApplications.withdraw.confirm")}
            </button>
            <button
              type="button"
              disabled={withdrawMutation.isPending}
              onClick={() => setWithdrawing(null)}
              className="flex h-[40px] flex-1 items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03]"
            >
              {t("myApplications.withdraw.keep")}
            </button>
          </div>
        </Modal>
      )}
      {formFor && <ApplicationFormFill applicationId={formFor} onClose={() => setFormFor(null)} />}
    </JobseekerDashboardShell>
  );
}
