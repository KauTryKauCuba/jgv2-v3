import type { MatchComponent } from "@jobgiga-app/api/shared/matching";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ResponsivenessBadge } from "@/components/companies/responsiveness-badge";
import { JobseekerDashboardShell } from "@/components/dashboard/jobseeker-dashboard-shell";
import { SaveJobButton } from "@/components/dashboard/save-job-button";
import { CheckIcon, XIcon } from "@/components/landing/icons";
import { relativeTimeAgo } from "@/lib/dashboard/pipeline";
import { formatSalary, officeDaysLabel, startAvailabilityLabel } from "@/lib/jobs/format";
import { fullPostingAddress } from "@/lib/jobs/posting-location";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { BonanzaBadge } from "./bonanza-badge";
import {
  CompanyLogo,
  drivingLicenseLabel,
  languageLevelLabel,
  languageRequirementLabel,
  qualificationLabel,
  workAuthorizationLabel,
} from "./job-posting-details";
import { PostingConditions } from "./posting-conditions";
import { RichTextContent } from "./rich-text-content";

// Same bands and labels as the employer's Top Matches, so "80% strong match"
// means the same thing on both sides.
const BREAKDOWN_KEYS: MatchComponent[] = [
  "skills",
  "softSkills",
  "niceToHaveSkills",
  "experience",
  "industry",
  "workArrangement",
  "employmentType",
];

function matchBand(score: number): { key: "strong" | "good" | "possible"; bg: string; text: string } {
  if (score >= 80) return { key: "strong", bg: "bg-[#E7F6EC]", text: "text-[#2F9E56]" };
  if (score >= 60) return { key: "good", bg: "bg-brand-teal-soft", text: "text-brand-teal-dark" };
  return { key: "possible", bg: "bg-[#F1F4F8]", text: "text-[#4B5468]" };
}

const K = "jobPage";

/**
 * The redesign's JobPostingDetailView (/jobseeker/jobs/[slug]): inside the
 * jobseeker dashboard shell, the signed-in jobseeker's match for the role,
 * then the posting itself with its Save heart and the company's reply
 * speed. Like the redesign, applying happens from the job list on
 * /jobseeker — this page has no Apply button. Opening it counts a view.
 * Data: job.get (and job.recordView), jobseeker.myResume for the sidebar.
 */
export function JobPostingDetailView({ slug }: { slug: string }) {
  const { t } = useTranslation("common");
  const query = useQuery({
    ...orpc.job.get.queryOptions({ input: { slug } }),
    retry: false,
    meta: { suppressErrorToast: true },
  });
  const resumeQuery = useQuery({ ...orpc.jobseeker.myResume.queryOptions(), meta: { suppressErrorToast: true } });
  const view = useMutation({ ...orpc.job.recordView.mutationOptions(), meta: { suppressErrorToast: true } });
  const recordView = view.mutate;
  const postingId = query.data?.posting.id;
  useEffect(() => {
    if (postingId) recordView({ jobId: postingId });
  }, [postingId, recordView]);

  const data = query.data;
  const posting = data?.posting;

  return (
    <JobseekerDashboardShell
      active="overview"
      resume={resumeQuery.data ?? null}
      heading={posting?.title ?? (query.isError ? t(`${K}.notFoundTitle`) : "")}
      subheading={data?.companyName ?? ""}
    >
      <Link to="/jobseeker/dashboard" className="text-sm text-[#9AA3B2] hover:text-[#141B2E]">
        {t(`${K}.backToDashboard`)}
      </Link>

      {query.isPending ? (
        <p className="mt-[16px] rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
      ) : !data || !posting ? (
        <p className="mt-[16px] rounded-[14px] bg-white p-[16px] text-center text-sm text-[#4B5468]">{t(`${K}.notFound`)}</p>
      ) : (
        <>
          {data.match && (
            <div className={`mt-[16px] ${gradientFrameClass("gold")}`}>
              <div className="rounded-[19px] bg-white p-[18px]">
                <div className="flex flex-wrap items-center justify-between gap-[10px]">
                  <p className="text-sm text-[#141B2E]">{t(`${K}.yourMatch`)}</p>
                  {(() => {
                    const band = matchBand(data.match.score);
                    return (
                      <span data-testid="match-score" className={`rounded-full px-[10px] py-[4px] text-xs ${band.bg} ${band.text}`}>
                        {t(`${K}.matchScore`, { score: data.match.score, band: t(`dashboard.matches.bands.${band.key}`) })}
                      </span>
                    );
                  })()}
                </div>

                {!data.match.eligible && data.match.ineligibleReasons.length > 0 && (
                  <p className="mt-[8px] text-xs text-red-500">
                    {data.match.ineligibleReasons.map((r) => t(`${K}.ineligible.${r}`)).join(" · ")}
                  </p>
                )}

                <div className="mt-[10px] flex flex-wrap items-center gap-x-[12px] gap-y-[6px] text-xs text-[#4B5468]">
                  {BREAKDOWN_KEYS.map((key) => {
                    const value = data.match?.breakdown[key];
                    if (value === null || value === undefined) return null;
                    const pass = value >= 0.5;
                    return (
                      <span key={key} className="flex items-center gap-[4px]">
                        {pass ? (
                          <CheckIcon className="h-[10px] w-[10px] text-[#2F9E56]" />
                        ) : (
                          <XIcon className="h-[10px] w-[10px] text-red-400" />
                        )}
                        {t(`dashboard.matches.criteria.${key}`)}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div data-db="jobseeker.jobs.view" className={`mt-[16px] ${gradientFrameClass("gold")}`}>
            <div className="rounded-[19px] bg-white p-[24px]">
              <div className="flex items-start justify-between gap-[16px]">
                <div>
                  <p data-db="job.title" className="text-lg text-[#141B2E]">{posting.title}</p>
                  <p data-db="organization.legalName" className="mt-[4px] text-sm text-[#4B5468]">{data.companyName}</p>
                  {posting.isBonanza && <BonanzaBadge className="mr-[6px] mt-[8px]" />}
                  <ResponsivenessBadge responsiveness={data.responsiveness} showRate className="mt-[8px]" />
                </div>
                <div className="flex shrink-0 items-center gap-[10px]">
                  <SaveJobButton jobId={posting.id} initialSaved={data.saved} />
                  <div className="flex h-[56px] w-[56px] items-center justify-center">
                    <CompanyLogo url={data.companyLogoUrl} className="h-[44px] w-[56px]" />
                  </div>
                </div>
              </div>

              <div className="mt-[16px] flex flex-wrap items-center gap-[8px] text-xs">
                {posting.industry && (
                  <span className="rounded-full bg-[#F1F4F8] px-[10px] py-[4px] text-[#4B5468]">{posting.industry}</span>
                )}
                <span className="rounded-full bg-[#F1F4F8] px-[10px] py-[4px] text-[#4B5468]">
                  {posting.location === "Remote" ? t("landing.jobs.workArrangement.remote") : posting.location}
                </span>
                <span className="rounded-full bg-[#F1F4F8] px-[10px] py-[4px] text-[#4B5468]">
                  {t(`landing.jobs.employmentType.${posting.employmentType}`, { defaultValue: posting.employmentType })}
                </span>
                <span className="rounded-full bg-[#F1F4F8] px-[10px] py-[4px] text-[#4B5468]">
                  {t(`landing.jobs.workArrangement.${posting.workArrangement}`, { defaultValue: posting.workArrangement })}
                </span>
                <span className="rounded-full bg-[#F1F4F8] px-[10px] py-[4px] text-[#4B5468]">
                  {formatSalary(t, posting.salaryMin, posting.salaryMax, posting.salaryPeriod) ?? t("landing.jobs.salary.notDisclosed")}
                </span>
                <span className="rounded-full bg-[#F1F4F8] px-[10px] py-[4px] text-[#4B5468]">
                  {t("landing.jobs.openings", { count: posting.openings })}
                </span>
                <span className="text-[#9AA3B2]">{t("landing.jobs.posted", { ago: relativeTimeAgo(t, posting.createdAt) })}</span>
              </div>

              <RichTextContent html={posting.description} className="mt-[20px] text-sm leading-[22px] text-[#4B5468]" />

              <div className="mt-[20px]">
                <p className="text-xs text-[#141B2E]">{t("landing.jobs.jobDescription")}</p>
                <RichTextContent html={posting.responsibilities} className="mt-[6px] text-sm leading-[22px] text-[#4B5468]" />
              </div>

              {posting.skills.length > 0 && (
                <div className="mt-[20px]">
                  <p className="text-xs text-[#141B2E]">{t("landing.jobs.skillsRequired")}</p>
                  <div className="mt-[8px] flex flex-wrap gap-[6px]">
                    {posting.skills.map((skill) => (
                      <span key={skill} className="rounded-full bg-brand-gold px-[12px] py-[6px] text-xs text-[#141B2E]">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {posting.softSkills.length > 0 && (
                <div className="mt-[16px]">
                  <p className="text-xs text-[#141B2E]">{t("landing.jobs.softSkills")}</p>
                  <div className="mt-[8px] flex flex-wrap gap-[6px]">
                    {posting.softSkills.map((skill) => (
                      <span key={skill} className="rounded-full bg-[#F1F4F8] px-[12px] py-[6px] text-xs text-[#141B2E]">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {posting.languages.length > 0 && (
                <div className="mt-[16px]">
                  <p className="text-xs text-[#141B2E]">{t("landing.jobs.languages")}</p>
                  <div className="mt-[8px] flex flex-wrap gap-[6px]">
                    {posting.languages.map((l) => (
                      <span
                        key={`${l.language}|${l.dialect ?? ""}`}
                        className="rounded-full bg-[#F1F4F8] px-[12px] py-[6px] text-xs text-[#141B2E]"
                      >
                        {languageRequirementLabel(t, l.language, l.dialect)} · {languageLevelLabel(t, l.level)}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <PostingConditions
                benefits={posting.benefits ?? []}
                startLabel={startAvailabilityLabel(t, posting.startAvailability)}
                workingHours={posting.workingHours ?? null}
                officeDays={posting.workArrangement === "hybrid" ? officeDaysLabel(t, posting.officeDaysPerWeek) : null}
                contact={posting.contact ?? null}
              />

              {posting.location && (
                <div className="mt-[16px]">
                  <p className="text-xs text-[#141B2E]">{t("landing.jobs.location")}</p>
                  <p className="mt-[2px] text-sm text-[#4B5468]">{fullPostingAddress(posting)}</p>
                  <iframe
                    title={t("landing.jobs.mapFor", { location: posting.location })}
                    src={`https://www.google.com/maps?q=${encodeURIComponent(fullPostingAddress(posting))}&output=embed`}
                    loading="lazy"
                    className="mt-[8px] h-[160px] w-full rounded-[12px] border border-black/[0.08]"
                  />
                </div>
              )}

              {posting.screeningEnabled && (
                <div className="mt-[24px] border-t border-black/[0.06] pt-[16px]">
                  <p className="text-sm text-[#141B2E]">{t("jobDetails.screeningRequirements")}</p>
                  <div className="mt-[12px] grid grid-cols-1 gap-x-[20px] gap-y-[12px] sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-[#4B5468]">{t("jobDetails.minimumExperience")}</p>
                      <p className="mt-[2px] text-sm text-[#141B2E]">
                        {posting.minYearsExperience == null
                          ? t(`${K}.noRequirement`)
                          : t("jobDetails.years", { count: posting.minYearsExperience })}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#4B5468]">{t("jobDetails.minimumEducation")}</p>
                      <p className="mt-[2px] text-sm text-[#141B2E]">
                        {posting.minQualificationTier ? qualificationLabel(t, posting.minQualificationTier) : t(`${K}.noRequirement`)}
                      </p>
                    </div>
                    {posting.drivingLicense && (
                      <div>
                        <p className="text-xs text-[#4B5468]">{t("jobDetails.drivingLicense")}</p>
                        <p className="mt-[2px] text-sm text-[#141B2E]">{drivingLicenseLabel(t, posting.drivingLicense)}</p>
                      </div>
                    )}
                    {posting.askLanguages !== false && posting.languages.length > 0 && (
                      <div>
                        <p className="text-xs text-[#4B5468]">{t("jobDetails.languagesRequired")}</p>
                        <p className="mt-[2px] text-sm text-[#141B2E]">
                          {posting.languages
                            .map((l) => `${languageRequirementLabel(t, l.language, l.dialect)} — ${languageLevelLabel(t, l.level)}`)
                            .join(", ")}
                        </p>
                      </div>
                    )}
                    {posting.workAuthorizations.length > 0 && (
                      <div className="sm:col-span-2">
                        <p className="text-xs text-[#4B5468]">{t("landing.jobs.workAuthorization")}</p>
                        <p className="mt-[2px] text-sm text-[#141B2E]">
                          {posting.workAuthorizations.map((w) => workAuthorizationLabel(t, w)).join(", ")}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </JobseekerDashboardShell>
  );
}
