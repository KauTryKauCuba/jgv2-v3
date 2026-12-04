import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BellIcon } from "@/components/landing/icons";
import { formatSalary, relativeTimeAgo } from "@/lib/dashboard/pipeline";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { JobseekerDashboardShell } from "./jobseeker-dashboard-shell";
import { SaveJobButton } from "./save-job-button";

/**
 * The redesign's SavedJobsView (/jobseeker/saved): the "New job alerts"
 * switch and every hearted job — open ones link to the job's page, closed
 * ones say so and can still be un-saved.
 *
 * Data: job.bookmark.listSavedJobs (v1's saved_job + job), the switch on
 * jobseeker.jobAlerts / setJobAlerts (jobseeker_profile.job_alerts_enabled).
 * v3 keeps the switch's choice but doesn't send alerts yet (no notifications).
 */
export function JobseekerSavedJobsView() {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const savedQuery = useQuery(orpc.job.bookmark.listSavedJobs.queryOptions());
  const alertsQuery = useQuery(orpc.jobseeker.jobAlerts.queryOptions());
  const resumeQuery = useQuery(orpc.jobseeker.myResume.queryOptions());
  const alertsMutation = useMutation({ ...orpc.jobseeker.setJobAlerts.mutationOptions(), meta: { suppressErrorToast: true } });

  // Un-saving here removes the card right away (the heart's request runs
  // in the background, same as everywhere else).
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
  const [alertsOverride, setAlertsOverride] = useState<boolean | null>(null);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const alertsEnabled = alertsOverride ?? alertsQuery.data?.enabled ?? true;
  const visible = (savedQuery.data ?? []).filter((row) => !removedIds.has(row.posting.id));

  async function toggleAlerts() {
    const next = !alertsEnabled;
    setAlertsOverride(next);
    setAlertsError(null);
    try {
      await alertsMutation.mutateAsync({ enabled: next });
      void queryClient.invalidateQueries({ queryKey: orpc.jobseeker.jobAlerts.key() });
    } catch {
      setAlertsOverride(!next);
      setAlertsError(t("savedJobs.alertsError"));
    }
  }

  return (
    <JobseekerDashboardShell
      active="saved"
      heading={t("savedJobs.heading")}
      subheading={t("savedJobs.subheading")}
      resume={resumeQuery.data ?? null}
    >
      <div className="flex flex-col gap-[20px]">
        <div className={`animate-fade-in-up ${gradientFrameClass("gold")}`}>
          <div className="flex items-start gap-[12px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-brand-gold-soft text-brand-gold-dark">
              <BellIcon className="h-[16px] w-[16px]" />
            </span>
            <div className="min-w-0 flex-1">
              <p data-db="jobseeker.jobAlerts" className="text-sm text-[#141B2E]">{t("savedJobs.alertsTitle")}</p>
              <p className="mt-[2px] text-xs text-[#4B5468]">{t("savedJobs.alertsBody")}</p>
              {alertsError && <p className="mt-[6px] text-xs text-red-500">{alertsError}</p>}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={alertsEnabled}
              aria-label={t("savedJobs.alertsTitle")}
              disabled={alertsMutation.isPending || alertsQuery.isPending}
              onClick={toggleAlerts}
              className={`relative mt-[4px] h-[24px] w-[42px] shrink-0 rounded-full transition-colors disabled:opacity-60 ${
                alertsEnabled ? "bg-brand-gold-dark" : "bg-[#D7DCE4]"
              }`}
            >
              <span
                className={`absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-[left] ${
                  alertsEnabled ? "left-[21px]" : "left-[3px]"
                }`}
              />
            </button>
          </div>
        </div>

        <div className={`animate-fade-in-up ${gradientFrameClass("gold")}`} style={{ animationDelay: "60ms" }}>
          <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <div className="flex items-center gap-[8px]">
              <p data-db="jobseeker.jobs.save" className="text-sm text-[#141B2E]">{t("savedJobs.listTitle")}</p>
              <span
                data-testid="saved-count"
                className="rounded-full bg-brand-gold-soft px-[10px] py-[3px] text-xs text-brand-gold-dark"
              >
                {visible.length}
              </span>
            </div>

            {savedQuery.isPending ? (
              <p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-center text-xs text-[#9AA3B2]">
                {t("nav.loading")}
              </p>
            ) : visible.length === 0 ? (
              <p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">
                {t("savedJobs.empty")}{" "}
                <Link to="/jobseeker" hash="job-search" className="text-brand-gold-dark hover:underline">
                  {t("savedJobs.browse")}
                </Link>
              </p>
            ) : (
              <div className="mt-[14px] flex flex-col gap-[10px]">
                {visible.map(({ posting, companyName, savedAt, hasApplied }) => {
                  const isOpen = posting.status === "active";
                  const salary =
                    formatSalary(t, posting.salaryMin, posting.salaryMax, posting.salaryPeriod) ??
                    t("dashboard.salaryNotDisclosed");
                  const details = (
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-[6px]">
                        <p className={`truncate text-sm ${isOpen ? "text-[#141B2E]" : "text-[#9AA3B2]"}`}>{posting.title}</p>
                        {hasApplied && (
                          <span className="rounded-full bg-[#E7F6EC] px-[8px] py-[1px] text-xs text-[#2F9E56]">
                            {t("savedJobs.applied")}
                          </span>
                        )}
                        {!isOpen && (
                          <span className="rounded-full bg-[#F1F4F8] px-[8px] py-[1px] text-xs text-[#4B5468]">
                            {t("savedJobs.closed")}
                          </span>
                        )}
                      </div>
                      <p className="mt-[2px] text-xs text-[#4B5468]">{companyName}</p>
                      <div className="mt-[6px] flex flex-wrap items-center gap-x-[8px] gap-y-[2px] text-xs text-[#4B5468]">
                        <span>{posting.location || t("dashboard.locationNotSet")}</span>
                        <span className="text-[#C7CDD7]">·</span>
                        <span>
                          {t(`dashboard.employmentTypes.${posting.employmentType}`, { defaultValue: posting.employmentType })}
                        </span>
                        <span className="text-[#C7CDD7]">·</span>
                        <span>
                          {t(`dashboard.workArrangements.${posting.workArrangement}`, { defaultValue: posting.workArrangement })}
                        </span>
                        <span className="text-[#C7CDD7]">·</span>
                        <span>{salary}</span>
                      </div>
                      <p className="mt-[4px] text-xs text-[#9AA3B2]">
                        {t("savedJobs.savedAgo", { when: relativeTimeAgo(t, savedAt) })}
                      </p>
                    </div>
                  );
                  const heart = (
                    <SaveJobButton
                      jobId={posting.id}
                      initialSaved
                      onChange={(saved) => {
                        if (!saved) setRemovedIds((prev) => new Set(prev).add(posting.id));
                      }}
                    />
                  );
                  const rowClass = "flex items-start gap-[10px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]";
                  // Closed postings no longer have a page to open.
                  return isOpen && posting.slug ? (
                    <Link
                      key={posting.id}
                      to="/jobseeker/jobs/$slug"
                      params={{ slug: posting.slug }}
                      data-saved-job={posting.id}
                      className={`${rowClass} transition-colors hover:bg-[#F1F4F8]`}
                    >
                      {details}
                      {heart}
                    </Link>
                  ) : (
                    <div key={posting.id} data-saved-job={posting.id} className={rowClass}>
                      {details}
                      {heart}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </JobseekerDashboardShell>
  );
}
