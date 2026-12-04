import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dropdown } from "@/components/landing/dropdown";
import { SearchIcon, UserIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";

type JobseekerRow = Awaited<ReturnType<typeof orpc.admin.listJobseekers.call>>[number];

type FilterKey = "all" | "pitch" | "noApplications";
const FILTER_KEYS: FilterKey[] = ["all", "pitch", "noApplications"];

function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function Avatar({ url }: { url: string | null }) {
  if (!url) {
    return (
      <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-[#F1ECFB] text-[#7C5CD1]">
        <UserIcon className="h-[16px] w-[16px]" />
      </div>
    );
  }
  return <img src={url} alt="" className="h-[38px] w-[38px] shrink-0 rounded-full object-cover" />;
}

const pill = "rounded-full px-[9px] py-[3px] text-xs";

/**
 * The redesign's SuperadminJobseekersView: every jobseeker account, which
 * features each is using, and their video pitch to watch (admin.listJobseekers).
 * Watching here goes straight to the file and is never recorded as a view.
 */
export function SuperadminJobseekersView() {
  const { t, i18n } = useTranslation("common");
  const listQuery = useQuery({ ...orpc.admin.listJobseekers.queryOptions(), meta: { suppressErrorToast: true } });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [watching, setWatching] = useState<JobseekerRow | null>(null);
  const searchTerm = search.trim().toLowerCase();
  const dateLocale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";

  const jobseekers = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const visible = useMemo(
    () =>
      jobseekers.filter((j) => {
        if (filter === "pitch" && !j.videoPitch) return false;
        if (filter === "noApplications" && j.applicationCount > 0) return false;
        if (!searchTerm) return true;
        return [j.fullName, j.email, j.phone, j.location, j.targetRole]
          .filter((v): v is string => !!v)
          .some((v) => v.toLowerCase().includes(searchTerm));
      }),
    [jobseekers, filter, searchTerm],
  );
  const pitchCount = jobseekers.filter((j) => j.videoPitch).length;
  const filterOptions = FILTER_KEYS.map((value) => ({ value, label: t(`superadmin.jobseekers.filter.${value}`) }));

  return (
    <SuperadminDashboardShell
      active="jobseekers"
      heading={t("superadmin.nav.jobseekers")}
      subheading={t("superadmin.jobseekers.subheading")}
    >
      {listQuery.isPending ? (
        <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
      ) : listQuery.isError || !listQuery.data ? (
        <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
      ) : (
        <div className="rounded-[20px] bg-gradient-to-br from-brand-teal via-white to-brand-teal p-px shadow-[0_1px_2px_rgba(0,0,0,0.04),0_16px_40px_-24px_rgba(20,27,46,0.2)]">
          <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <div className="flex flex-wrap items-center gap-[8px]">
              <p data-db="superadmin.jobseekers.list" className="text-sm text-[#141B2E]">
                {t("superadmin.jobseekers.allTitle")}
              </p>
              <span className="rounded-full bg-[#F1ECFB] px-[10px] py-[3px] text-xs text-[#7C5CD1]">{jobseekers.length}</span>
              {pitchCount > 0 && (
                <span className="rounded-full bg-[#FFF3D6] px-[10px] py-[3px] text-xs text-[#A67C00]">
                  🎥 {t("superadmin.jobseekers.withPitchCount", { count: pitchCount })}
                </span>
              )}
            </div>

            <div className="mt-[14px] flex flex-col gap-[8px] sm:flex-row">
              <div className="flex flex-1 items-center gap-[8px] rounded-[12px] border border-black/[0.1] px-[12px] focus-within:border-brand-teal-dark">
                <SearchIcon className="h-[13px] w-[13px] shrink-0 text-[#9AA3B2]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("superadmin.jobseekers.searchPlaceholder")}
                  aria-label={t("superadmin.jobseekers.searchLabel")}
                  className="h-[38px] w-full bg-transparent text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2]"
                />
              </div>
              <div className="sm:w-[220px]">
                <Dropdown label={t("superadmin.jobseekers.show")} value={filter} options={filterOptions} onChange={setFilter} />
              </div>
            </div>

            {jobseekers.length === 0 ? (
              <p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">
                {t("superadmin.jobseekers.none")}
              </p>
            ) : visible.length === 0 ? (
              <p className="mt-[14px] text-sm text-[#9AA3B2]">{t("superadmin.jobseekers.noMatch")}</p>
            ) : (
              <div className="mt-[14px] flex flex-col gap-[10px]">
                {visible.map((jobseeker) => (
                  <div
                    key={jobseeker.id}
                    className="flex flex-col gap-[10px] rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-[10px]">
                      <Avatar url={jobseeker.avatarUrl} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-[#141B2E]">{jobseeker.fullName}</p>
                        <p className="mt-[1px] truncate text-xs text-[#4B5468]">
                          {jobseeker.targetRole || t("superadmin.jobseekers.noTargetRole")} ·{" "}
                          {jobseeker.location || t("superadmin.jobseekers.noLocation")}
                        </p>
                        <p className="mt-[1px] truncate text-xs text-[#9AA3B2]">
                          {jobseeker.email}
                          {jobseeker.phone ? ` · ${jobseeker.phone}` : ""}
                        </p>
                        <div className="mt-[6px] flex flex-wrap gap-[6px]">
                          {jobseeker.videoPitch && (
                            <button
                              type="button"
                              onClick={() => setWatching(jobseeker)}
                              className={`${pill} bg-[#FFF3D6] text-[#A67C00] hover:opacity-80`}
                            >
                              ▶ {t("superadmin.jobseekers.videoPitch", { duration: formatDuration(jobseeker.videoPitch.durationSeconds) })}
                              {!jobseeker.videoPitch.visible && ` · ${t("superadmin.jobseekers.hidden")}`}
                            </button>
                          )}
                          {jobseeker.savedJobCount > 0 && (
                            <span className={`${pill} bg-[#FCE7EF] text-[#C2416B]`}>
                              ♥ {t("superadmin.jobseekers.saved", { count: jobseeker.savedJobCount })}
                            </span>
                          )}
                          {jobseeker.coverLetterCount > 0 && (
                            <span className={`${pill} bg-brand-teal-soft text-brand-teal-dark`}>
                              {t("superadmin.jobseekers.coverLetters", { count: jobseeker.coverLetterCount })}
                            </span>
                          )}
                          <span
                            className={`${pill} ${jobseeker.jobAlertsEnabled ? "bg-[#E7F6EC] text-[#2F7D4F]" : "bg-[#F1F4F8] text-[#9AA3B2]"}`}
                          >
                            {jobseeker.jobAlertsEnabled ? t("superadmin.jobseekers.alertsOn") : t("superadmin.jobseekers.alertsOff")}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-[10px] text-xs text-[#9AA3B2] sm:flex-col sm:items-end sm:gap-[4px]">
                      <span className="rounded-full bg-brand-teal-soft px-[10px] py-[3px] text-xs text-brand-teal-dark">
                        {t("superadmin.jobseekers.applications", { count: jobseeker.applicationCount })}
                      </span>
                      <span>
                        {t("superadmin.jobseekers.joined", { date: new Date(jobseeker.createdAt).toLocaleDateString(dateLocale) })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {watching?.videoPitch && (
        <Modal ariaLabel={t("superadmin.jobseekers.pitchTitle", { name: watching.fullName })} onClose={() => setWatching(null)}>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t("superadmin.jobseekers.pitchTitle", { name: watching.fullName })}</h2>
          <p className="mt-[4px] text-xs text-[#9AA3B2]">
            {t("superadmin.jobseekers.moderationNote")}
            {!watching.videoPitch.visible && ` ${t("superadmin.jobseekers.hiddenNote")}`}
          </p>
          {watching.videoPitch.intro && <p className="mt-[10px] text-sm text-[#141B2E]">“{watching.videoPitch.intro}”</p>}
          <video
            key={watching.videoPitch.id}
            src={watching.videoPitch.videoUrl}
            controls
            autoPlay
            playsInline
            className="mt-[12px] max-h-[60vh] w-full rounded-[12px] bg-black object-contain"
          />
        </Modal>
      )}
    </SuperadminDashboardShell>
  );
}
