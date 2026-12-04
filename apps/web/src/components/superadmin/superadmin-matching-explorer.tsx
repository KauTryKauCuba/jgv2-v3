import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { BriefcaseIcon, CheckIcon, ChevronDownIcon, SearchIcon, XIcon } from "@/components/landing/icons";
import type { orpc } from "@/utils/orpc";

// The redesign's SuperadminMatchingView explorer parts: one job against every
// jobseeker (JobExplorer), one jobseeker against every live job
// (SeekerExplorer), and the part-by-part breakdown of one pair (PairRow).

export type JobDetail = Awaited<ReturnType<typeof orpc.admin.matchJob.call>>;
export type SeekerDetail = Awaited<ReturnType<typeof orpc.admin.matchSeeker.call>>;
/** One job × one jobseeker, without which side it is. */
type PairDetail = Omit<JobDetail["rows"][number], "seeker">;
type Component = PairDetail["components"][number];
type PartKey = Component["key"];

const EXPLORER_PAGE = 30;

export const jobChipClass =
  "rounded-full border border-[#EAEDF2] px-[12px] py-[6px] text-xs text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark";

const crossLinkClass =
  "mt-[10px] rounded-full border border-[#EAEDF2] bg-white px-[12px] py-[5px] text-xs text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark";

// Same segmented tabs as the employer Advertisement page, a size smaller on
// phones so both labels fit side by side.
const explorerTabClass = (active: boolean) =>
  `min-w-0 flex-1 whitespace-nowrap rounded-full px-[8px] py-[7px] text-xs transition-colors sm:px-[14px] sm:text-sm ${
    active ? "bg-white text-[#141B2E] shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-[#4B5468] hover:text-[#141B2E]"
  }`;

function pct(value: number) {
  return `${Math.round(value)}%`;
}

/** The words for a stored value (an arrangement, employment type, …), else the value itself, else "—". */
function word(t: TFunction, group: string, value: string | null | undefined) {
  if (!value) return "—";
  return t(`${group}.${value}`, { defaultValue: value });
}
const arrangementWord = (t: TFunction, v: string | null | undefined) => word(t, "dashboard.workArrangements", v);
const employmentWord = (t: TFunction, v: string | null | undefined) => word(t, "dashboard.employmentTypes", v);
const authorizationWord = (t: TFunction, v: string | null | undefined) => word(t, "landing.jobs.workAuthorizationType", v);
const licenceWord = (t: TFunction, v: string | null | undefined) => word(t, "employerJobs.drivingLicenses", v);

/** A compared value in words: years for experience, a code's label for arrangement / type, the text otherwise. */
function compareWord(t: TFunction, key: PartKey, value: string | number, side: "wanted" | "has") {
  if (key === "experience") {
    return side === "wanted"
      ? t("superadmin.matching.yearsPlus", { count: Number(value) })
      : t("superadmin.matching.years", { count: Number(value) });
  }
  if (key === "workArrangement") return arrangementWord(t, String(value));
  if (key === "employmentType") return employmentWord(t, String(value));
  return String(value) || "—";
}

export function MatchAvatar({ seeker, size = 24 }: { seeker: { name: string; avatarUrl: string | null }; size?: number }) {
  const style = { width: size, height: size };
  return seeker.avatarUrl ? (
    <img src={seeker.avatarUrl} alt="" style={style} className="shrink-0 rounded-full object-cover" />
  ) : (
    <span
      style={style}
      className="flex shrink-0 items-center justify-center rounded-full bg-brand-teal-soft text-[11px] font-semibold text-brand-teal-dark"
    >
      {seeker.name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

function TabBar<T extends string>({ tabs, active, onChange }: { tabs: [T, string][]; active: T; onChange: (tab: T) => void }) {
  return (
    <div className="flex w-full max-w-[420px] rounded-full bg-[#F1F4F8] p-[4px]" role="tablist">
      {tabs.map(([key, label]) => (
        <button key={key} type="button" role="tab" aria-selected={active === key} onClick={() => onChange(key)} className={explorerTabClass(active === key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

// ---- One job, every jobseeker ----------------------------------------------

export function JobExplorer({
  detail,
  hideSample,
  expanded,
  onExpand,
  onClose,
  onOpenSeeker,
}: {
  detail: JobDetail;
  hideSample: boolean;
  expanded: string | null;
  onExpand: (id: string | null) => void;
  onClose: () => void;
  onOpenSeeker: (seekerId: string) => void;
}) {
  const { t } = useTranslation("common");
  const [eligibleOnly, setEligibleOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(EXPLORER_PAGE);
  const [tab, setTab] = useState<"jobseekers" | "parameters">("jobseekers");

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return detail.rows.filter(
      (r) =>
        !(hideSample && r.seeker.sample) &&
        (!eligibleOnly || r.eligible) &&
        (!q || r.seeker.name.toLowerCase().includes(q) || r.seeker.targetRole.toLowerCase().includes(q)),
    );
  }, [detail.rows, hideSample, eligibleOnly, search]);

  // A row opened from the map is shown even if it's past the first page.
  const visible = rows.slice(0, shown);
  const linked = expanded ? rows.find((r) => r.seeker.id === expanded) : undefined;
  if (linked && !visible.includes(linked)) visible.push(linked);

  const { job } = detail;
  const live = job.status === "active";
  // Everyone (bar hidden sample data), not just the rows the search/filters leave showing.
  const alertCount = detail.rows.filter((r) => r.getsAlert && !(hideSample && r.seeker.sample)).length;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-[10px]">
        <div className="min-w-0">
          <p className="text-xs text-[#9AA3B2]">{t("superadmin.matching.explorer")}</p>
          <h2 className="mt-[2px] flex flex-wrap items-center gap-[8px] text-xl font-semibold text-[#141B2E]">
            {job.title}
            {!live && (
              <span className="rounded-full bg-[#FFF3D6] px-[9px] py-[2px] text-xs font-normal text-[#9A6B00]">
                {job.status === "pending"
                  ? t("superadmin.matching.pendingNotLive")
                  : t(`dashboard.postingStatus.${job.status}`, { defaultValue: job.status })}
              </span>
            )}
          </h2>
          <p className="text-sm text-[#4B5468]">
            {job.companyName}
            {job.sample ? ` · ${t("superadmin.matching.sample")}` : ""} ·{" "}
            {live ? (
              <a href={`/jobseeker/jobs/${job.slug}`} target="_blank" rel="noreferrer" className="text-brand-teal-dark hover:underline">
                {t("superadmin.matching.viewJob")}
              </a>
            ) : (
              <Link to="/superadmin/job-postings" className="text-brand-teal-dark hover:underline">
                {t("superadmin.matching.reviewInPostings")}
              </Link>
            )}
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-sm text-[#9AA3B2] hover:text-[#141B2E]">
          {t("common.close")}
        </button>
      </div>

      <div className="mt-[14px] flex flex-wrap items-center gap-[10px]">
        <TabBar
          tabs={[
            ["jobseekers", t("superadmin.matching.rankedSeekers", { count: rows.length })],
            ["parameters", t("superadmin.matching.parameters")],
          ]}
          active={tab}
          onChange={setTab}
        />
        <span className="rounded-full bg-brand-teal-soft px-[10px] py-[4px] text-xs text-brand-teal-dark">
          {live ? t("superadmin.matching.wouldGetAlert", { count: alertCount }) : t("superadmin.matching.approvingWouldSend", { count: alertCount })}
        </span>
      </div>

      <div role="tabpanel" hidden={tab !== "parameters"}>
        <MatchingParameters job={job} />
      </div>

      <div role="tabpanel" hidden={tab !== "jobseekers"}>
        <div className="mt-[14px] flex flex-wrap items-center gap-[10px]">
          <div className="relative min-w-[200px] flex-1">
            <SearchIcon className="pointer-events-none absolute left-[12px] top-1/2 h-[13px] w-[13px] -translate-y-1/2 text-[#9AA3B2]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("superadmin.matching.searchSeekers")}
              aria-label={t("superadmin.matching.searchSeekers")}
              className="h-[38px] w-full rounded-full border border-[#EAEDF2] pl-[34px] pr-[14px] text-sm text-[#141B2E] outline-none focus:border-brand-teal-dark"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-[6px] text-xs text-[#4B5468]">
            <input type="checkbox" checked={eligibleOnly} onChange={(e) => setEligibleOnly(e.target.checked)} className="accent-brand-teal-dark" />
            {t("superadmin.matching.eligibleOnly")}
          </label>
        </div>

        <ul className="mt-[14px] flex flex-col gap-[8px]">
          {visible.map((row, i) => (
            <PairRow
              key={row.seeker.id}
              rank={rows.indexOf(row) + 1 || i + 1}
              row={row}
              title={row.seeker.name}
              subtitle={row.seeker.targetRole}
              avatar={<MatchAvatar seeker={row.seeker} size={28} />}
              sample={row.seeker.sample}
              alertMinScore={detail.alertMinScore}
              open={expanded === row.seeker.id}
              onToggle={() => onExpand(expanded === row.seeker.id ? null : row.seeker.id)}
              footer={
                <button type="button" onClick={() => onOpenSeeker(row.seeker.id)} className={crossLinkClass}>
                  {t("superadmin.matching.seeEveryJob", { name: row.seeker.name })}
                </button>
              }
            />
          ))}
        </ul>
        {rows.length === 0 && <p className="mt-[10px] text-sm text-[#4B5468]">{t("superadmin.matching.noSeekersForFilters")}</p>}
        {rows.length > shown && (
          <button
            type="button"
            onClick={() => setShown((s) => s + EXPLORER_PAGE)}
            className="mx-auto mt-[12px] flex h-[38px] items-center rounded-full border border-[#EAEDF2] px-[18px] text-sm text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark"
          >
            {t("superadmin.matching.showMore", { count: rows.length - shown })}
          </button>
        )}
      </div>
    </>
  );
}

// ---- One jobseeker, every live job ------------------------------------------

export function SeekerExplorer({
  detail,
  hideSample,
  expanded,
  onExpand,
  onClose,
  onOpenJob,
}: {
  detail: SeekerDetail;
  hideSample: boolean;
  expanded: string | null;
  onExpand: (id: string | null) => void;
  onClose: () => void;
  onOpenJob: (jobId: string) => void;
}) {
  const { t } = useTranslation("common");
  const [tab, setTab] = useState<"jobs" | "profile">("jobs");
  const [eligibleOnly, setEligibleOnly] = useState(false);
  const { seeker } = detail;
  const rows = detail.rows.filter((r) => !(hideSample && r.job.sample) && (!eligibleOnly || r.eligible));
  const strong = rows.filter((r) => r.eligible && r.score >= detail.alertMinScore).length;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-[10px]">
        <div className="flex min-w-0 items-center gap-[12px]">
          <MatchAvatar seeker={seeker} size={40} />
          <div className="min-w-0">
            <p className="text-xs text-[#9AA3B2]">{t("superadmin.matching.seekerView")}</p>
            <h2 className="mt-[2px] text-xl font-semibold text-[#141B2E]">{seeker.name}</h2>
            <p className="text-sm text-[#4B5468]">
              {seeker.targetRole}
              {seeker.sample ? ` · ${t("superadmin.matching.sample")}` : ""}
              {!seeker.alertsOn ? ` · ${t("superadmin.matching.alertsOff")}` : ""}
            </p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="text-sm text-[#9AA3B2] hover:text-[#141B2E]">
          {t("common.close")}
        </button>
      </div>

      <div className="mt-[14px] flex flex-wrap items-center gap-[10px]">
        <TabBar
          tabs={[
            ["jobs", t("superadmin.matching.matchingJobs", { count: rows.length })],
            ["profile", t("superadmin.matching.profileUsed")],
          ]}
          active={tab}
          onChange={setTab}
        />
        <span className="rounded-full bg-brand-teal-soft px-[10px] py-[4px] text-xs text-brand-teal-dark">
          {t("superadmin.matching.strongMatches", { count: strong, score: detail.alertMinScore })}
        </span>
      </div>

      <div role="tabpanel" hidden={tab !== "profile"}>
        <SeekerProfileUsed seeker={seeker} />
      </div>

      <div role="tabpanel" hidden={tab !== "jobs"}>
        <label className="mt-[14px] flex cursor-pointer items-center gap-[6px] text-xs text-[#4B5468]">
          <input type="checkbox" checked={eligibleOnly} onChange={(e) => setEligibleOnly(e.target.checked)} className="accent-brand-teal-dark" />
          {t("superadmin.matching.eligibleOnly")}
        </label>
        <ul className="mt-[12px] flex flex-col gap-[8px]">
          {rows.map((row, i) => (
            <PairRow
              key={row.job.id}
              rank={i + 1}
              row={row}
              title={row.job.title}
              subtitle={row.job.companyName}
              avatar={
                <span className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full bg-brand-teal-soft text-brand-teal-dark">
                  <BriefcaseIcon className="h-[13px] w-[13px]" />
                </span>
              }
              sample={row.job.sample}
              alertMinScore={detail.alertMinScore}
              open={expanded === row.job.id}
              onToggle={() => onExpand(expanded === row.job.id ? null : row.job.id)}
              footer={
                <button type="button" onClick={() => onOpenJob(row.job.id)} className={crossLinkClass}>
                  {t("superadmin.matching.openJob", { title: row.job.title })}
                </button>
              }
            />
          ))}
        </ul>
        {rows.length === 0 && <p className="mt-[10px] text-sm text-[#4B5468]">{t("superadmin.matching.noLiveJobsToShow")}</p>}
      </div>
    </>
  );
}

/** What matching reads from one jobseeker's profile, what it's compared with, and what's ignored. */
function SeekerProfileUsed({ seeker }: { seeker: SeekerDetail["seeker"] }) {
  const { t } = useTranslation("common");
  const { used, notUsed } = seeker;
  const chips = (items: string[]) =>
    items.length ? (
      <span className="flex flex-wrap gap-[4px]">
        {items.map((v) => (
          <span key={v} className="rounded-full bg-[#F1F4F8] px-[7px] py-[1px] text-[#141B2E]">
            {v}
          </span>
        ))}
      </span>
    ) : (
      <span className="text-[#9AA3B2]">{t("superadmin.matching.none")}</span>
    );
  const mustPass = "mustPass";
  const rowsUsed: { key: string; value: React.ReactNode; weight: string }[] = [
    { key: "workAuthorization", value: authorizationWord(t, used.workAuthorization), weight: mustPass },
    { key: "drivingLicense", value: used.drivingLicense ? licenceWord(t, used.drivingLicense) : t("superadmin.matching.none"), weight: mustPass },
    { key: "skills", value: chips(used.skills), weight: "35% / 10% / 10%" },
    { key: "softSkills", value: chips(used.softSkills), weight: "—" },
    { key: "otherSkills", value: chips(used.otherSkills), weight: "—" },
    { key: "yearsExperience", value: t("superadmin.matching.years", { count: used.yearsExperience }), weight: "15%" },
    { key: "preferredIndustry", value: used.preferredIndustry || "—", weight: "10%" },
    { key: "workArrangement", value: arrangementWord(t, used.workArrangement), weight: "10%" },
    { key: "employmentType", value: employmentWord(t, used.employmentType), weight: "10%" },
  ];
  const rm = (n: number | null) => (n === null ? "—" : `RM ${n.toLocaleString("en-MY")}`);
  const notUsedRows = [
    { key: "location", value: notUsed.location || "—" },
    {
      key: "expectedSalary",
      value: notUsed.expectedSalaryMin === null && notUsed.expectedSalaryMax === null ? "—" : `${rm(notUsed.expectedSalaryMin)} – ${rm(notUsed.expectedSalaryMax)}`,
    },
    { key: "targetRole", value: notUsed.targetRole || "—" },
    { key: "noticePeriod", value: word(t, "applicants.noticePeriods", notUsed.noticePeriod) },
  ];
  return (
    <div className="mt-[14px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
      <p className="text-xs text-[#9AA3B2]">{t("superadmin.matching.profileIntro")}</p>
      <div className="mt-[10px] overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-xs">
          <thead>
            <tr className="text-[#9AA3B2]">
              <th className="pb-[6px] font-normal">{t("superadmin.matching.profileField")}</th>
              <th className="pb-[6px] font-normal">{t("superadmin.matching.theirProfile")}</th>
              <th className="pb-[6px] font-normal">{t("superadmin.matching.comparedWith")}</th>
              <th className="pb-[6px] text-right font-normal">{t("superadmin.matching.weight")}</th>
            </tr>
          </thead>
          <tbody>
            {rowsUsed.map((r) => (
              <tr key={r.key} className="border-t border-[#EAEDF2] align-top">
                <td className="py-[7px] pr-[10px] text-[#141B2E]">{t(`superadmin.matching.profileFields.${r.key}`)}</td>
                <td className="py-[7px] pr-[10px] text-[#141B2E]">{r.value}</td>
                <td className="py-[7px] pr-[10px] text-[#4B5468]">{t(`superadmin.matching.profileAgainst.${r.key}`)}</td>
                <td className="py-[7px] text-right text-[#141B2E]">
                  {r.weight === mustPass ? (
                    <span className="rounded-full bg-[#FDE8E8] px-[7px] py-[1px] text-[#C0362C]">{t("superadmin.matching.mustPass")}</span>
                  ) : (
                    r.weight
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-[16px] border-t border-[#EAEDF2] pt-[14px]">
        <p className="text-sm text-[#141B2E]">{t("superadmin.matching.notUsedTitle")}</p>
        <ul className="mt-[8px] grid grid-cols-1 gap-[6px] sm:grid-cols-2">
          {notUsedRows.map((f) => (
            <li key={f.key} className="rounded-[10px] border border-[#EAEDF2] bg-white px-[12px] py-[8px] text-xs">
              <span className="block text-[#9AA3B2]">{t(`superadmin.matching.notUsed.${f.key}`)}</span>
              <span className="text-[#4B5468]">{f.value}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** What this posting matches on: each job field, the jobseeker field it's compared with, and its weight. */
function MatchingParameters({ job }: { job: JobDetail["job"] }) {
  const { t } = useTranslation("common");
  const { workAuthorizations, drivingLicense } = job.requirements;
  const chip = "rounded-full bg-[#F1F4F8] px-[7px] py-[1px] text-[#141B2E]";
  const hardFilters = [
    {
      key: "workAuthorization",
      jobValue: workAuthorizations.length ? workAuthorizations.map((w) => authorizationWord(t, w)).join(", ") : null,
      companyOff: job.hardFiltersOff.workAuthorization,
    },
    {
      key: "drivingLicense",
      jobValue: drivingLicense ? licenceWord(t, drivingLicense) : null,
      companyOff: job.hardFiltersOff.drivingLicense,
    },
  ];
  const anyCompanyOff = hardFilters.some((f) => f.companyOff) || job.parameters.some((p) => p.companyOff);
  const jobValueText = (p: JobDetail["job"]["parameters"][number]) =>
    p.key === "experience"
      ? t("superadmin.matching.yearsPlus", { count: Number(p.jobValue) })
      : p.key === "workArrangement"
        ? arrangementWord(t, String(p.jobValue))
        : p.key === "employmentType"
          ? employmentWord(t, String(p.jobValue))
          : String(p.jobValue);
  return (
    <div className="mt-[14px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
      <p className="text-xs text-[#9AA3B2]">{t("superadmin.matching.parametersIntro")}</p>
      <div className="mt-[10px] overflow-x-auto">
        <table className="w-full min-w-[620px] text-left text-xs">
          <thead>
            <tr className="text-[#9AA3B2]">
              <th className="pb-[6px] font-normal">{t("superadmin.matching.part")}</th>
              <th className="pb-[6px] font-normal">{t("superadmin.matching.jobSets")}</th>
              <th className="pb-[6px] font-normal">{t("superadmin.matching.comparedWithSeekers")}</th>
              <th className="pb-[6px] text-right font-normal">{t("superadmin.matching.weight")}</th>
              <th className="pb-[6px] text-right font-normal">{t("superadmin.matching.countsFor")}</th>
            </tr>
          </thead>
          <tbody>
            {hardFilters.map((f) => (
              <tr key={f.key} className="border-t border-[#EAEDF2] align-top">
                <td className="py-[7px] pr-[10px] text-[#141B2E]">
                  <PartLabel label={t(`superadmin.matching.hardFilters.${f.key}`)} rule={t(`superadmin.matching.hardRules.${f.key}`)} companyOff={f.companyOff} />
                </td>
                <td className="py-[7px] pr-[10px] text-[#141B2E]">
                  {f.jobValue ?? <span className="text-[#9AA3B2]">{t("superadmin.matching.anyNotRequired")}</span>}
                </td>
                <td className="py-[7px] pr-[10px] text-[#4B5468]">{t(`superadmin.matching.hardFilters.${f.key}`)}</td>
                <td className="py-[7px] text-right text-[#9AA3B2]">—</td>
                <td className="py-[7px] text-right">
                  {f.jobValue ? (
                    <span className="rounded-full bg-[#FDE8E8] px-[7px] py-[1px] text-[#C0362C]">{t("superadmin.matching.mustPass")}</span>
                  ) : (
                    <span className="text-[#9AA3B2]">—</span>
                  )}
                </td>
              </tr>
            ))}
            {job.parameters.map((p) => (
              <tr key={p.key} className={`border-t border-[#EAEDF2] align-top ${p.jobValue === null ? "text-[#9AA3B2]" : ""}`}>
                <td className={`py-[7px] pr-[10px] ${p.jobValue === null ? "" : "text-[#141B2E]"}`}>
                  <PartLabel label={t(`superadmin.matching.parts.${p.key}`)} rule={t(`superadmin.matching.rules.${p.key}`)} companyOff={p.companyOff} />
                </td>
                <td className="py-[7px] pr-[10px]">
                  {p.jobValue === null ? (
                    t("superadmin.matching.notSetSkipped")
                  ) : Array.isArray(p.jobValue) ? (
                    <span className="flex flex-wrap gap-[4px]">
                      {p.jobValue.map((v) => (
                        <span key={v} className={chip}>
                          {v}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="text-[#141B2E]">{jobValueText(p)}</span>
                  )}
                </td>
                <td className={`py-[7px] pr-[10px] ${p.jobValue === null ? "" : "text-[#4B5468]"}`}>
                  {t(`superadmin.matching.comparedWithParts.${p.key}`)}
                </td>
                <td className="py-[7px] text-right">{pct(p.weight * 100)}</td>
                <td className={`py-[7px] text-right ${p.effectiveWeight === null ? "" : "font-semibold text-[#141B2E]"}`}>
                  {/* One decimal when re-balanced (e.g. 11.8%), so the column visibly adds up to 100. */}
                  {p.effectiveWeight === null ? "—" : `${Number((p.effectiveWeight * 100).toFixed(1))}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-[8px] text-xs text-[#9AA3B2]">{t("superadmin.matching.countsForNote")}</p>
      {anyCompanyOff && <p className="mt-[6px] text-xs text-[#9A6B00]">{t("superadmin.matching.companyOffNote", { company: job.companyName })}</p>}
      <p className="mt-[6px] text-xs text-[#9AA3B2]">{t("superadmin.matching.neverCompared")}</p>

      <ScreeningRequirements screening={job.screening} />
    </div>
  );
}

/** A part's name, its scoring rule in plain words, and whether the company switched it off. */
function PartLabel({ label, rule, companyOff }: { label: string; rule: string; companyOff: boolean }) {
  const { t } = useTranslation("common");
  return (
    <>
      <span className="flex flex-wrap items-center gap-[6px]">
        {label}
        {companyOff && (
          <span className="rounded-full bg-[#FFF3D6] px-[7px] py-[1px] text-[11px] text-[#9A6B00]">{t("superadmin.matching.offForCompany")}</span>
        )}
      </span>
      <span className="mt-[2px] block max-w-[220px] text-[11px] leading-[15px] text-[#9AA3B2]">{rule}</span>
    </>
  );
}

/** The job's pre-screening questions — asked when applying, and only used for applicants (employer Top Matches). */
function ScreeningRequirements({ screening }: { screening: JobDetail["job"]["screening"] }) {
  const { t } = useTranslation("common");
  const hasPreferred = screening.requirements.some((r) => r.preferred);
  return (
    <div className="mt-[16px] border-t border-[#EAEDF2] pt-[14px]">
      <p className="text-sm text-[#141B2E]">{t("superadmin.matching.screening.title")}</p>
      {!screening.enabled ? (
        <p className="mt-[2px] text-xs text-[#9AA3B2]">{t("superadmin.matching.screening.off")}</p>
      ) : (
        <>
          <p className="mt-[2px] text-xs text-[#9AA3B2]">{t("superadmin.matching.screening.intro")}</p>
          {screening.requirements.length === 0 && screening.unscored.length === 0 ? (
            <p className="mt-[8px] text-xs text-[#4B5468]">{t("superadmin.matching.screening.noneSet")}</p>
          ) : (
            <ul className="mt-[10px] flex flex-col">
              {screening.requirements.map((r, i) => (
                <li
                  key={`${i}-${r.label}`}
                  className="flex items-start justify-between gap-[12px] border-t border-[#EAEDF2] py-[7px] text-xs first:border-t-0"
                >
                  <span className="text-[#141B2E]">{r.label}</span>
                  {r.preferred ? (
                    <span className="shrink-0 rounded-full bg-brand-teal-soft px-[7px] py-[1px] text-brand-teal-dark">
                      {t("superadmin.matching.screening.preferredAdds")}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full bg-[#FDE8E8] px-[7px] py-[1px] text-[#C0362C]">{t("superadmin.matching.mustPass")}</span>
                  )}
                </li>
              ))}
              {screening.unscored.map((q, i) => (
                <li
                  key={`u-${i}`}
                  className="flex items-start justify-between gap-[12px] border-t border-[#EAEDF2] py-[7px] text-xs first:border-t-0"
                >
                  <span className="text-[#4B5468]">{q}</span>
                  <span className="shrink-0 rounded-full bg-[#F1F4F8] px-[7px] py-[1px] text-[#9AA3B2]">
                    {t("superadmin.matching.screening.notScored")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {hasPreferred && (
            <p className="mt-[6px] text-xs text-[#9AA3B2]">
              {t("superadmin.matching.screening.preferredNote", { points: screening.preferredMaxBonus })}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** An applicant as the employer sees them in Top Matches: screening result, preferred bonus and final score. */
function ApplicantBlock({ applicant }: { applicant: NonNullable<PairDetail["applicant"]> }) {
  const { t } = useTranslation("common");
  const { screening } = applicant;
  return (
    <div className="mt-[12px] rounded-[10px] border border-[#EAEDF2] bg-white p-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <p className="text-xs text-[#141B2E]">{t("superadmin.matching.applicant.title")}</p>
        <span className="text-sm font-semibold text-[#141B2E]">{pct(applicant.score)}</span>
      </div>
      <p className={`mt-[4px] text-xs ${applicant.eligible ? "text-[#1F7A3F]" : "text-[#C0362C]"}`}>
        {applicant.eligible
          ? t("superadmin.matching.applicant.eligible")
          : t("superadmin.matching.applicant.notEligible", { reasons: applicant.reasons.join("; ") })}
        {screening ? t("superadmin.matching.applicant.fromAnswers") : t("superadmin.matching.applicant.fromProfile")}
      </p>
      {screening && screening.items.length > 0 && (
        <ul className="mt-[8px] flex flex-col gap-[4px]">
          {screening.items.map((item, i) => (
            <li key={`${i}-${item.label}`} className="flex items-start gap-[8px] text-xs">
              <span
                className={`mt-[1px] flex h-[14px] w-[14px] shrink-0 items-center justify-center rounded-full ${
                  item.met ? "bg-[#1F7A3F]" : item.preferred ? "bg-[#C9CED6]" : "bg-[#C0362C]"
                }`}
              >
                {item.met ? <CheckIcon className="h-[8px] w-[8px] text-white" /> : <XIcon className="h-[7px] w-[7px] text-white" />}
              </span>
              <span className="min-w-0 flex-1 text-[#141B2E]">{item.label}</span>
              <span className="shrink-0 text-[#9AA3B2]">
                {item.preferred ? t("superadmin.matching.applicant.preferred") : t("superadmin.matching.mustPass")}
              </span>
            </li>
          ))}
        </ul>
      )}
      {screening && screening.preferredTotal > 0 && (
        <p className="mt-[8px] text-xs text-[#4B5468]">
          {t("superadmin.matching.applicant.bonus", { met: screening.preferredMet, total: screening.preferredTotal, count: screening.bonus })}
        </p>
      )}
      <p className="mt-[6px] text-[11px] text-[#9AA3B2]">
        {screening && screening.preferredTotal > 0
          ? t("superadmin.matching.applicant.switchesBonus")
          : t("superadmin.matching.applicant.switches")}
      </p>
    </div>
  );
}

/**
 * One job × one jobseeker: the score, badges, and on expand the part-by-part
 * breakdown. Used both ways round — a jobseeker in a job's list, or a job in
 * a jobseeker's list — so the header (`title`, `subtitle`, `avatar`) is passed in.
 */
function PairRow({
  rank,
  row,
  title,
  subtitle,
  avatar,
  sample,
  alertMinScore,
  open,
  onToggle,
  footer,
}: {
  rank: number;
  row: PairDetail;
  title: string;
  subtitle: string;
  avatar: React.ReactNode;
  sample: boolean;
  alertMinScore: number;
  open: boolean;
  onToggle: () => void;
  footer?: React.ReactNode;
}) {
  const { t } = useTranslation("common");
  const barTone = !row.eligible ? "bg-[#C99089]" : row.fitScore >= alertMinScore ? "bg-brand-teal-dark" : "bg-brand-teal";
  const badge = "rounded-full px-[7px] py-[1px] text-[11px]";
  return (
    <li className={`rounded-[14px] border ${open ? "border-brand-teal-dark" : "border-[#EAEDF2]"} bg-[#F8FAFB]`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-[10px] p-[12px] text-left">
        <span className="w-[22px] shrink-0 text-right text-xs text-[#9AA3B2]">{rank}</span>
        {avatar}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-[6px]">
            <span className="truncate text-sm text-[#141B2E]">{title}</span>
            {sample && <span className={`${badge} bg-[#F1F4F8] text-[#9AA3B2]`}>{t("superadmin.matching.sample")}</span>}
            {row.applied && <span className={`${badge} bg-[#F1ECFB] text-[#7C5CD1]`}>{t("superadmin.matching.badges.applied")}</span>}
            {row.applicant?.screening &&
              (row.applicant.eligible ? (
                <span className={`${badge} bg-[#E3F4EA] text-[#1F7A3F]`}>{t("superadmin.matching.badges.passedScreening")}</span>
              ) : (
                <span className={`${badge} bg-[#FDE8E8] text-[#C0362C]`}>{t("superadmin.matching.badges.failedScreening")}</span>
              ))}
            {row.getsAlert && <span className={`${badge} bg-brand-teal-soft text-brand-teal-dark`}>{t("superadmin.matching.badges.getsAlert")}</span>}
            {!row.eligible && <span className={`${badge} bg-[#FDE8E8] text-[#C0362C]`}>{t("superadmin.matching.badges.notEligible")}</span>}
          </span>
          <span className="block truncate text-xs text-[#9AA3B2]">{subtitle}</span>
        </span>
        <span className="hidden w-[120px] shrink-0 sm:block">
          <span className="block h-[6px] overflow-hidden rounded-full bg-[#EAEDF2]">
            <span className={`block h-full rounded-full ${barTone}`} style={{ width: `${row.fitScore}%` }} />
          </span>
        </span>
        <span className="w-[44px] shrink-0 text-right text-sm text-[#141B2E]">{pct(row.eligible ? row.score : row.fitScore)}</span>
        <ChevronDownIcon className={`h-[10px] w-[10px] shrink-0 text-[#9AA3B2] transition-transform ${open ? "" : "-rotate-90"}`} />
      </button>

      {open && (
        <div className="border-t border-[#EAEDF2] px-[12px] pb-[14px] pt-[12px]">
          {!row.eligible && (
            <p className="mb-[10px] rounded-[10px] bg-[#FDE8E8] px-[12px] py-[8px] text-xs leading-[17px] text-[#C0362C]">
              {t("superadmin.matching.failsHardFilter", { reasons: row.ineligibleReasons.join("; ") })}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead>
                <tr className="text-[#9AA3B2]">
                  <th className="pb-[6px] font-normal">{t("superadmin.matching.part")}</th>
                  <th className="pb-[6px] font-normal">{t("superadmin.matching.why")}</th>
                  <th className="pb-[6px] text-right font-normal">{t("superadmin.matching.match")}</th>
                  <th className="pb-[6px] text-right font-normal">{t("superadmin.matching.weight")}</th>
                  <th className="pb-[6px] text-right font-normal">{t("superadmin.matching.points")}</th>
                </tr>
              </thead>
              <tbody>
                {row.components.map((c) => (
                  <ComponentRow key={c.key} c={c} />
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#EAEDF2] text-[#141B2E]">
                  <td className="pt-[8px]" colSpan={4}>
                    {t("superadmin.matching.fitScore")}
                    <span className="ml-[6px] text-[#9AA3B2]">{t("superadmin.matching.fitScoreNote")}</span>
                  </td>
                  <td className="pt-[8px] text-right font-semibold">{pct(row.fitScore)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {row.components.some((c) => c.companyOff && c.value !== null) && (
            <p className="mt-[8px] text-xs text-[#9A6B00]">{t("superadmin.matching.companyOffRowNote")}</p>
          )}
          {row.applicant && <ApplicantBlock applicant={row.applicant} />}
          {!row.alertsOn && <p className="mt-[8px] text-xs text-[#9AA3B2]">{t("superadmin.matching.hasAlertsOff")}</p>}
          {footer}
        </div>
      )}
    </li>
  );
}

function ComponentRow({ c }: { c: Component }) {
  const { t } = useTranslation("common");
  return (
    <tr className={`border-t border-[#EAEDF2] align-top ${c.value === null ? "text-[#9AA3B2]" : "text-[#141B2E]"}`}>
      <td className="py-[7px] pr-[10px]">
        <PartLabel label={t(`superadmin.matching.parts.${c.key}`)} rule={t(`superadmin.matching.rules.${c.key}`)} companyOff={c.companyOff} />
      </td>
      <td className="py-[7px] pr-[10px]">
        {c.value === null ? (
          t("superadmin.matching.notSetOnJob")
        ) : c.detail?.kind === "skills" ? (
          <span className="flex flex-wrap gap-[4px]">
            {c.detail.matched.map((s) => (
              <span
                key={`m-${s.skill}`}
                title={s.via ? t("superadmin.matching.matchedAs", { via: s.via }) : undefined}
                className="rounded-full bg-[#E3F4EA] px-[7px] py-[1px] text-[#1F7A3F]"
              >
                {s.skill}
                {s.via && <span className="text-[#1F7A3F]/70"> · {t("superadmin.matching.as", { via: s.via })}</span>}
              </span>
            ))}
            {c.detail.missing.map((s) => (
              <span key={`x-${s}`} className="rounded-full bg-[#FDE8E8] px-[7px] py-[1px] text-[#C0362C] line-through decoration-[#C0362C]/40">
                {s}
              </span>
            ))}
          </span>
        ) : c.detail?.kind === "compare" ? (
          <span className="text-[#4B5468]">
            {t("superadmin.matching.wants")} <span className="text-[#141B2E]">{compareWord(t, c.key, c.detail.wanted, "wanted")}</span> ·{" "}
            {t("superadmin.matching.has")} <span className="text-[#141B2E]">{compareWord(t, c.key, c.detail.has, "has")}</span>
          </span>
        ) : null}
      </td>
      <td className="py-[7px] text-right">{c.value === null ? "—" : pct(c.value * 100)}</td>
      <td className="py-[7px] text-right">{pct(c.weight * 100)}</td>
      <td className="py-[7px] text-right">{c.points === null ? "—" : c.points.toFixed(1)}</td>
    </tr>
  );
}
