import type { CustomAnswer, PublicCustomQuestion } from "@jobgiga-app/api/shared/screening-questions";
import { questionType } from "@jobgiga-app/api/shared/screening-questions";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SaveJobButton } from "@/components/dashboard/save-job-button";
import {
  type ActivePostingRow,
  drivingLicenseLabel,
  type JobPosting,
  JobPostingDetails,
  languageLevelLabel,
  languageRequirementLabel,
  PostingCard,
  qualificationLabel,
  toJobPosting,
  workAuthorizationLabel,
} from "@/components/jobs/job-posting-details";
import { sampleJobAdFill } from "@/data/landing/sample-job-ads";
import { buildDisplayPostings, type JobPosting as SampleJobPosting } from "@/data/landing/sample-job-postings";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";
import { relativeTimeAgo } from "@/lib/dashboard/pipeline";
import { formatSalary } from "@/lib/jobs/format";
import { getRevealOffset, getRevealStyle } from "@/lib/landing/card-reveal";
import { gradientFrameClass, inputClass as formInputClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { Dropdown } from "../dropdown";
import { SearchIcon } from "../icons";
import { Modal } from "../modal";
import { type FeaturedJobAd, FeaturedJobAds } from "./featured-job-ads";

const K = "landing.jobseeker.jobs";
const ALL = "all";

/** A live job ad from the API (ads.live). Its job details come from the listed posting. */
export type LiveJobAd = {
  id: string;
  jobPostingId: string | null;
  mediaType: "image" | "video";
  mediaUrl: string;
  companyVerified: boolean;
};

const REPORT_REASONS = ["spam", "scam", "discriminatory", "misleading", "inappropriate", "other"] as const;
type ReportReason = (typeof REPORT_REASONS)[number];

// The same fixed list the employer picks a minimum from, for the jobseeker
// to answer with their own highest level.
const QUALIFICATION_TIERS = ["SPM", "STPM", "Diploma", "Degree", "Master", "PhD", "Other"] as const;
const DRIVING_LICENSES = ["b2", "b", "d", "da", "e"] as const;
const LANGUAGE_LEVELS = ["basic", "conversational", "fluent", "native"] as const;
const WORK_AUTHORIZATIONS = ["citizen", "permanent_resident", "work_pass_holder", "needs_sponsorship"] as const;

// A "curated-*" id marks one of the sample listings rather than a real
// posting — Apply, Report and view tracking need a real one.
function isCurated(id: string): boolean {
  return id.startsWith("curated-");
}

// The API's messages a jobseeker can run into, in the page's language.
const SERVER_ERRORS: Record<string, string> = {
  "Finish your profile before applying.": `${K}.errors.finishProfile`,
  "This posting isn't accepting applications.": `${K}.errors.notAccepting`,
  "Finish your profile before reporting a posting.": `${K}.errors.finishProfileReport`,
  "This posting no longer exists.": `${K}.errors.postingGone`,
  "Choose a reason for reporting this posting.": `${K}.errors.chooseReason`,
};

function errorText(t: TFunction, err: unknown, fallbackKey: string): string {
  const message = err instanceof Error ? err.message : "";
  return t(SERVER_ERRORS[message] ?? fallbackKey);
}

type ScreeningAnswers = {
  yearsExperience: string;
  qualificationTier: string;
  drivingLicense: string;
  languageLevels: Record<string, string>;
  workAuthorization: string;
  // Keyed by question id, kept as typed: "yes"/"no", the picked option, a
  // number as text, or free text. Missing/"" means unanswered.
  customAnswers: Record<string, string>;
};

function blankScreeningAnswers(): ScreeningAnswers {
  return {
    yearsExperience: "",
    qualificationTier: "",
    drivingLicense: "",
    languageLevels: {},
    workAuthorization: "",
    customAnswers: {},
  };
}

// What the apply request carries for each answered question, by its type.
function customAnswersPayload(answers: Record<string, string>, questions: PublicCustomQuestion[]): CustomAnswer[] {
  const out: CustomAnswer[] = [];
  for (const q of questions) {
    const raw = (answers[q.id] ?? "").trim();
    if (!raw) continue;
    switch (questionType(q)) {
      case "choice":
        out.push({ questionId: q.id, choice: raw });
        break;
      case "number": {
        const n = Number(raw);
        if (Number.isFinite(n)) out.push({ questionId: q.id, number: n });
        break;
      }
      case "text":
        out.push({ questionId: q.id, text: raw });
        break;
      default:
        out.push({ questionId: q.id, answer: raw === "yes" });
    }
  }
  return out;
}

/** A sample listing → what the card and details panel show (labels translated here). */
function curatedToJobPosting(t: TFunction, s: SampleJobPosting): JobPosting {
  return {
    id: s.id,
    title: s.title,
    company: s.company,
    logoUrl: s.logoUrl,
    jobType: t(`landing.jobs.employmentType.${s.employmentType}`),
    location: s.location,
    salary: formatSalary(t, s.salaryMin, s.salaryMax, s.salaryPeriod, "long") ?? t("landing.jobs.salary.notDisclosed"),
    postedAgo: relativeTimeAgo(t, s.postedAt),
    description: s.description,
    responsibilities: s.responsibilities,
    industry: s.industry,
    workArrangement: t(`landing.jobs.workArrangement.${s.workArrangement}`),
    openings: s.openings,
    skills: s.skills,
    softSkills: s.softSkills,
    minYearsExperience: null,
    minQualificationTier: null,
    languages: s.languages,
    workAuthorizations: s.workAuthorizations,
    screeningEnabled: false,
    customQuestions: [],
  };
}

/** The employment type / work arrangement codes behind a card, for the filter pills. */
type Listing = { posting: JobPosting; employmentType: string; locationKey: string };

/**
 * The redesign's JobPostingHighlights — "Jobs posted on JobGiga": cards that
 * fade down out of the ribbon, featured job ads, then a sticky search and
 * filter bar over a job list and a details panel with Apply (and the
 * screening questions), Save and Report. Sample listings fill the list
 * until there are 6 real postings; once there are, every real one shows.
 * After applying, the redesign's video-pitch nudge shows for a jobseeker
 * without one (videoPitch.mine).
 */
export function JobPostingHighlights({
  postings = [],
  canApply = false,
  appliedJobIds = [],
  savedJobIds = [],
  jobAds = [],
  samples = true,
  eyebrow,
  title,
}: {
  postings?: ActivePostingRow[];
  /** Signed in — v3 has no per-session role; the jobseeker page is the jobseeker side. */
  canApply?: boolean;
  appliedJobIds?: string[];
  savedJobIds?: string[];
  jobAds?: LiveJobAd[];
  /** Fill a short list (and the featured row) with sample jobs. Off on Job Bonanza. */
  samples?: boolean;
  /** Other words above the list. */
  eyebrow?: string;
  title?: string;
}) {
  const { t } = useTranslation("common");
  const { ref, progress } = useScrollReveal();
  const [searchQuery, setSearchQuery] = useState("");
  const [locationQuery, setLocationQuery] = useState("");
  const [locationFilter, setLocationFilter] = useState(ALL);
  const [typeFilter, setTypeFilter] = useState(ALL);
  // Visual only, as in the redesign — both tabs show the same list.
  const [postingsTab, setPostingsTab] = useState<"all" | "new">("all");

  const [appliedIds, setAppliedIds] = useState(() => new Set(appliedJobIds));
  // The redesign's hasVideoPitch: after applying, a nudge to record one if they haven't.
  const pitchQuery = useQuery({
    ...orpc.videoPitch.mine.queryOptions(),
    enabled: canApply,
    retry: false,
    meta: { suppressErrorToast: true },
  });
  // Kept here (not just inside each heart) so switching postings in the
  // details panel shows each one's current saved state.
  const [savedIds, setSavedIds] = useState(() => new Set(savedJobIds));
  // The lists arrive after the first render once signed in.
  useEffect(() => setAppliedIds((prev) => new Set([...prev, ...appliedJobIds])), [appliedJobIds]);
  useEffect(() => setSavedIds(new Set(savedJobIds)), [savedJobIds]);
  const [applyError, setApplyError] = useState<string | null>(null);
  // Only opened for a posting with screening on — everything else applies in one click.
  const [screeningPostingId, setScreeningPostingId] = useState<string | null>(null);
  const [screeningAnswers, setScreeningAnswers] = useState<ScreeningAnswers>(() => blankScreeningAnswers());
  const [reportingPostingId, setReportingPostingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason | "">("");
  const [reportDetails, setReportDetails] = useState("");
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportedIds, setReportedIds] = useState<Set<string>>(() => new Set());

  const applyMutation = useMutation({ ...orpc.application.apply.mutationOptions(), meta: { suppressErrorToast: true } });
  const reportMutation = useMutation({ ...orpc.job.report.mutationOptions(), meta: { suppressErrorToast: true } });
  const viewMutation = useMutation({ ...orpc.job.recordView.mutationOptions(), meta: { suppressErrorToast: true } });
  const applying = applyMutation.isPending;
  const reporting = reportMutation.isPending;

  // Real postings first, curated samples filling up to 6.
  const listings = useMemo<Listing[]>(() => {
    const real = postings.map((row) => ({
      posting: toJobPosting(t, row),
      employmentType: row.posting.employmentType,
      locationKey: row.posting.location || "",
    }));
    const curatedCount = samples ? Math.max(0, 6 - real.length) : 0;
    const curated = buildDisplayPostings([])
      .slice(0, curatedCount)
      .map((s) => ({ posting: curatedToJobPosting(t, s), employmentType: s.employmentType, locationKey: s.location }));
    return real.length >= 6 ? real : [...real, ...curated];
  }, [postings, samples, t]);
  const allPostings = useMemo(() => listings.map((l) => l.posting), [listings]);
  const listingById = useMemo(() => new Map(listings.map((l) => [l.posting.id, l])), [listings]);

  const locations = useMemo(() => Array.from(new Set(listings.map((l) => l.locationKey).filter(Boolean))), [listings]);
  const jobTypes = useMemo(() => Array.from(new Set(listings.map((l) => l.employmentType))), [listings]);
  const locationText = (key: string) => (key === "Remote" ? t("landing.jobs.workArrangement.remote") : key);

  const filteredPostings = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const locQuery = locationQuery.trim().toLowerCase();
    return listings
      .filter(({ posting, employmentType, locationKey }) => {
        const matchesQuery =
          !query || posting.title.toLowerCase().includes(query) || posting.company.toLowerCase().includes(query);
        // Matches the shown (translated) label too, so "Jarak jauh" finds remote roles in Malay.
        const matchesLocationQuery =
          !locQuery || posting.location.toLowerCase().includes(locQuery) || locationText(locationKey).toLowerCase().includes(locQuery);
        const matchesLocation = locationFilter === ALL || locationKey === locationFilter;
        const matchesType = typeFilter === ALL || employmentType === typeFilter;
        return matchesQuery && matchesLocationQuery && matchesLocation && matchesType;
      })
      .map((l) => l.posting);
    // biome-ignore lint/correctness/useExhaustiveDependencies: locationText only depends on t.
  }, [listings, searchQuery, locationQuery, locationFilter, typeFilter, t]);

  // Derived: if the selected posting drops out of the results, the first one shows instead.
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const selectedPosting = filteredPostings.find((p) => p.id === selectedId) ?? filteredPostings[0];
  const detailRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  // Below lg the details panel stacks under the list, so bring it into view.
  function selectPosting(id: string) {
    setSelectedId(id);
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  // Each real ad's job details come from its listed posting (an ad whose
  // posting isn't listed is skipped, as in the redesign); picking it opens
  // that posting below. Sample ads fill the remaining slots and open their
  // sample listing while that's shown.
  const featuredAds = useMemo<FeaturedJobAd[]>(() => {
    const real = jobAds.flatMap((ad): FeaturedJobAd[] => {
      const listing = ad.jobPostingId ? listingById.get(ad.jobPostingId) : undefined;
      if (!listing || isCurated(listing.posting.id)) return [];
      return [
        {
          id: ad.id,
          jobPostingId: listing.posting.id,
          mediaType: ad.mediaType,
          mediaUrl: ad.mediaUrl,
          companyVerified: ad.companyVerified,
          jobTitle: listing.posting.title,
          companyName: listing.posting.company,
          companyLogoUrl: listing.posting.logoUrl,
          location: locationText(listing.locationKey) || t("jobDetails.notSpecified"),
          jobType: listing.posting.jobType,
        },
      ];
    });
    const sampleAds = sampleJobAdFill(
      real.length,
      real.map((a) => a.companyName),
    ).map((sample) => {
      const listing = listings.find(
        (l) => isCurated(l.posting.id) && l.posting.company === sample.company && l.posting.title === sample.jobTitle,
      );
      return {
        id: `sample-${sample.company}-${sample.jobTitle}`,
        jobPostingId: listing?.posting.id ?? "",
        mediaType: "image" as const,
        mediaUrl: sample.artwork,
        companyVerified: false,
        jobTitle: sample.jobTitle,
        companyName: sample.company,
        companyLogoUrl: sample.companyLogoUrl,
        location: locationText(sample.location),
        jobType: t(`landing.jobs.employmentType.${sample.employmentType}`),
        selectable: !!listing,
      };
    });
    return samples ? [...real, ...sampleAds] : real;
    // biome-ignore lint/correctness/useExhaustiveDependencies: locationText only depends on t.
  }, [jobAds, listings, listingById, samples, t]);

  // A featured job opens in the details panel: filters are cleared so it's
  // in the results, then the results scroll into view.
  function openFeaturedJob(id: string) {
    setSearchQuery("");
    setLocationQuery("");
    setLocationFilter(ALL);
    setTypeFilter(ALL);
    setSelectedId(id);
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    requestAnimationFrame(() =>
      (wide ? resultsRef : detailRef).current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  const screeningPosting = screeningPostingId ? allPostings.find((p) => p.id === screeningPostingId) : undefined;

  async function apply(jobId: string, answers?: ScreeningAnswers) {
    setApplyError(null);
    try {
      await applyMutation.mutateAsync({
        jobId,
        screeningAnswers: answers
          ? {
              yearsExperience: answers.yearsExperience.trim() ? Number(answers.yearsExperience) : null,
              qualificationTier: answers.qualificationTier || null,
              drivingLicense: answers.drivingLicense || null,
              // Keyed "language|dialect" — one answer per requirement.
              languages: Object.entries(answers.languageLevels)
                .filter(([, level]) => level)
                .map(([key, level]) => {
                  const [language, dialect] = key.split("|");
                  return { language, dialect: dialect || null, level };
                }),
              workAuthorization: answers.workAuthorization || null,
              customAnswers: customAnswersPayload(answers.customAnswers, screeningPosting?.customQuestions ?? []),
            }
          : undefined,
      });
      setAppliedIds((prev) => new Set(prev).add(jobId));
      setScreeningPostingId(null);
      setScreeningAnswers(blankScreeningAnswers());
    } catch (err) {
      setApplyError(errorText(t, err, `${K}.errors.applyFailed`));
    }
  }

  function startApply(posting: JobPosting) {
    setApplyError(null);
    if (posting.screeningEnabled) {
      setScreeningAnswers(blankScreeningAnswers());
      setScreeningPostingId(posting.id);
      return;
    }
    void apply(posting.id);
  }

  function closeReportModal() {
    setReportingPostingId(null);
    setReportReason("");
    setReportDetails("");
    setReportError(null);
  }

  async function submitReport() {
    if (!reportingPostingId || !reportReason) return;
    setReportError(null);
    try {
      await reportMutation.mutateAsync({ jobId: reportingPostingId, reason: reportReason, details: reportDetails.trim() || null });
      setReportedIds((prev) => new Set(prev).add(reportingPostingId));
      closeReportModal();
    } catch (err) {
      setReportError(errorText(t, err, `${K}.errors.reportFailed`));
    }
  }

  // Records a jobseeker's view once per posting — the API ignores anyone who
  // isn't a signed-in jobseeker and counts each one once, so this can fire
  // freely. Skipped for sample listings (no real posting behind them).
  const selectedRealId = selectedPosting && !isCurated(selectedPosting.id) ? selectedPosting.id : null;
  const recordView = viewMutation.mutate;
  useEffect(() => {
    if (!selectedRealId || !canApply) return;
    recordView({ jobId: selectedRealId });
  }, [selectedRealId, canApply, recordView]);

  // The list mounts once the postings have loaded, after the router's own
  // hash scroll — so "Find jobs" (/jobseeker#job-search) lands here.
  useEffect(() => {
    if (window.location.hash === "#job-search") document.getElementById("job-search")?.scrollIntoView({ block: "start" });
  }, []);

  // useScrollReveal stays at 0 under reduced motion ("collapsed and hidden"
  // here), so show the cards fully settled instead.
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(reduce.matches);
    sync();
    reduce.addEventListener("change", sync);
    return () => reduce.removeEventListener("change", sync);
  }, []);
  const revealProgress = reducedMotion ? 1 : progress;

  const pillClass =
    "min-h-[34px] rounded-[10px] border border-black/[0.1] px-[12px] text-sm text-[#4B5468] transition-colors aria-pressed:border-brand-gold-dark aria-pressed:bg-brand-gold-soft aria-pressed:text-brand-gold-dark";
  const filterPillClass =
    "flex h-[30px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-[14px] text-sm transition-colors";

  return (
    <div className="shell relative z-[1] -mt-[32px] pt-[clamp(32px,5vh,56px)] pb-[128px]">
      <div className="relative z-[1] mx-auto max-w-[720px] text-center">
        {/* Block wrapper so the pill and the inline-block heading never share a line. */}
        <div>
          <span className="inline-flex items-center rounded-full bg-brand-gold-soft px-[14px] py-[7px] text-xs text-brand-gold-dark">
            {eyebrow ?? t(`${K}.eyebrow`)}
          </span>
        </div>
        <h2
          className="mt-[16px] font-sans font-semibold text-[#141B2E]"
          style={{
            fontSize: "clamp(34px, 4vw, 56px)",
            lineHeight: 1.08,
            letterSpacing: "-0.02em",
            backgroundImage: "var(--brand-gradient-jobseeker)",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
            display: "inline-block",
            paddingBottom: "0.08em",
          }}
        >
          {title ?? t(`${K}.title`)}
        </h2>
      </div>

      {allPostings.length === 0 ? (
        <div
          id="job-search"
          className="relative z-0 mx-auto mt-[48px] max-w-[480px] scroll-mt-[90px] rounded-[14px] border border-[#EAEDF2] bg-white p-[22px] text-center"
        >
          <p className="text-sm text-[#4B5468]">{t(`${K}.noJobsYet`)}</p>
        </div>
      ) : (
        <>
          <div
            ref={ref}
            className="relative z-0 mt-[128px] grid grid-cols-1 items-stretch gap-[12px] sm:grid-cols-2 lg:grid-cols-4"
          >
            {filteredPostings.map((posting, i) => (
              <div
                key={posting.id}
                className="will-change-transform"
                style={getRevealStyle(revealProgress, getRevealOffset(i))}
              >
                <PostingCard posting={posting} />
              </div>
            ))}
          </div>

          {filteredPostings.length === 0 && (
            <div className="mt-[12px] rounded-[14px] border border-[#EAEDF2] bg-white p-[22px] text-center">
              <p className="text-sm text-[#4B5468]">{t(`${K}.noMatches`)}</p>
            </div>
          )}

          <FeaturedJobAds ads={featuredAds} onSelect={openFeaturedJob} />

          <div
            className={`z-30 mx-auto flex w-full flex-col gap-[14px] bg-brand-gold-page py-[14px] lg:sticky lg:top-0 ${
              featuredAds.length > 0 ? "mt-[56px]" : "mt-[64px]"
            }`}
          >
            <div
              role="group"
              aria-label={t(`${K}.filterLabel`)}
              className="scrollbar-hide mx-auto flex w-fit max-w-full items-center gap-[4px] overflow-x-auto rounded-full border border-black/[0.1] p-[3px]"
            >
              {[ALL, ...locations].map((location) => (
                <button
                  key={location}
                  data-db="job.cityId"
                  type="button"
                  role="radio"
                  aria-checked={locationFilter === location}
                  onClick={() => setLocationFilter(location)}
                  className={`${filterPillClass} ${
                    locationFilter === location ? "bg-brand-gold text-[#141B2E]" : "text-[#4B5468] hover:bg-black/[0.03]"
                  }`}
                >
                  {location === ALL ? t(`${K}.allLocations`) : locationText(location)}
                </button>
              ))}

              <span className="mx-[4px] h-[20px] w-px shrink-0 bg-black/[0.1]" />

              {[ALL, ...jobTypes].map((type) => (
                <button
                  key={type}
                  data-db="job.employmentType"
                  type="button"
                  role="radio"
                  aria-checked={typeFilter === type}
                  onClick={() => setTypeFilter(type)}
                  className={`${filterPillClass} ${
                    typeFilter === type ? "bg-brand-gold-dark text-white" : "text-[#4B5468] hover:bg-black/[0.03]"
                  }`}
                >
                  {type === ALL ? t(`${K}.allTypes`) : t(`landing.jobs.employmentType.${type}`, { defaultValue: type })}
                </button>
              ))}
            </div>

            <div
              id="job-search"
              className="flex scroll-mt-[90px] flex-col rounded-[29px] border border-black/[0.1] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:h-[58px] sm:flex-row sm:items-center"
            >
              <div className="flex h-[58px] shrink-0 items-center gap-[10px] px-[18px] sm:flex-1">
                <SearchIcon className="h-[16px] w-[16px] shrink-0 text-[#9AA3B2]" />
                <input
                  type="text"
                  data-db="search.jobs"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(`${K}.searchPlaceholder`)}
                  aria-label={t(`${K}.searchPlaceholder`)}
                  className="h-full w-full bg-transparent text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2]"
                />
              </div>

              <span className="mx-[6px] hidden h-[26px] w-px shrink-0 bg-black/[0.1] sm:block" />
              <span className="mx-[18px] block h-px shrink-0 bg-black/[0.1] sm:hidden" />

              <div className="flex h-[58px] shrink-0 items-center gap-[10px] px-[18px] sm:flex-1">
                <SearchIcon className="h-[16px] w-[16px] shrink-0 text-[#9AA3B2]" />
                <input
                  type="text"
                  data-db="job.cityId"
                  value={locationQuery}
                  onChange={(e) => setLocationQuery(e.target.value)}
                  placeholder={t(`${K}.locationPlaceholder`)}
                  aria-label={t(`${K}.locationPlaceholder`)}
                  className="h-full w-full bg-transparent text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2]"
                />
              </div>
            </div>
          </div>

          {selectedPosting && (
            <div
              ref={resultsRef}
              // Clears the sticky search bar above when a featured job scrolls here.
              className="relative z-0 mx-auto mt-[32px] grid w-full scroll-mt-[16px] grid-cols-1 gap-[16px] lg:scroll-mt-[170px] lg:grid-cols-[340px_1fr] lg:items-start"
            >
              <div className="flex flex-col gap-[12px] p-[4px]">
                <div
                  role="radiogroup"
                  aria-label={t(`${K}.tabsLabel`)}
                  className="grid h-[38px] grid-cols-2 gap-[4px] rounded-full border border-black/[0.1] p-[3px]"
                >
                  {(["all", "new"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="radio"
                      aria-checked={postingsTab === tab}
                      onClick={() => setPostingsTab(tab)}
                      className="flex h-[30px] items-center justify-center rounded-full text-sm text-[#4B5468] transition-colors hover:bg-black/[0.03] aria-checked:bg-brand-gold-dark aria-checked:text-white aria-checked:hover:bg-brand-gold-dark"
                    >
                      {t(tab === "all" ? `${K}.allJobs` : "landing.jobs.newToYou")}
                    </button>
                  ))}
                </div>
                {filteredPostings.map((posting) => (
                  <PostingCard
                    key={posting.id}
                    posting={posting}
                    selected={selectedPosting.id === posting.id}
                    onClick={() => selectPosting(posting.id)}
                  />
                ))}
              </div>

              <div
                ref={detailRef}
                data-testid="job-details-panel"
                className={`scroll-mt-[16px] lg:sticky lg:top-[150px] ${gradientFrameClass("gold")}`}
              >
                <div className="rounded-[19px] bg-white p-[16px] sm:p-[24px]">
                  <JobPostingDetails posting={selectedPosting} />

                  {(() => {
                    // Sample listings have no real posting behind them — Apply/Report only make sense for real ones.
                    if (isCurated(selectedPosting.id)) {
                      return <p className="mt-[24px] text-xs text-[#9AA3B2]">{t(`${K}.sampleListing`)}</p>;
                    }
                    const applied = appliedIds.has(selectedPosting.id);
                    if (!canApply) {
                      return (
                        <p className="mt-[24px] text-xs text-[#4B5468]">
                          {/* Like the redesign: back up to the hero to sign in. */}
                          <a href="#top" data-db="action.apply" className="text-brand-gold-dark hover:underline">
                            {t(`${K}.signInToApply`)}
                          </a>{" "}
                          {t(`${K}.toApply`)}
                        </p>
                      );
                    }
                    return (
                      <>
                        <div className="mt-[24px] flex flex-wrap items-center gap-[8px]">
                          <button
                            type="button"
                            data-db="action.apply"
                            disabled={applied || applying}
                            onClick={() => startApply(selectedPosting)}
                            className="flex h-[42px] items-center rounded-full bg-brand-gold px-[22px] text-sm text-[#141B2E] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {applied ? t(`${K}.applied`) : applying ? t(`${K}.applying`) : t(`${K}.applyNow`)}
                          </button>
                          <SaveJobButton
                            // Remount per posting so the heart reflects that posting.
                            key={selectedPosting.id}
                            variant="pill"
                            jobId={selectedPosting.id}
                            initialSaved={savedIds.has(selectedPosting.id)}
                            onChange={(saved) =>
                              setSavedIds((prev) => {
                                const next = new Set(prev);
                                if (saved) next.add(selectedPosting.id);
                                else next.delete(selectedPosting.id);
                                return next;
                              })
                            }
                          />
                        </div>
                        {applyError && !screeningPosting && <p className="mt-[8px] text-xs text-red-500">{applyError}</p>}
                        {applied && pitchQuery.isSuccess && !pitchQuery.data.pitch && (
                          <p className="mt-[10px] rounded-[12px] bg-brand-gold-soft px-[12px] py-[8px] text-xs text-[#4B5468]" data-testid="video-pitch-nudge">
                            🎥 {t("videoPitch.nudge.text")}{" "}
                            <a href="/jobseeker/profile#video-pitch" className="text-brand-gold-dark underline">
                              {t("videoPitch.nudge.link")}
                            </a>
                          </p>
                        )}
                      </>
                    );
                  })()}

                  {canApply &&
                    !isCurated(selectedPosting.id) &&
                    (reportedIds.has(selectedPosting.id) ? (
                      <p className="mt-[10px] text-xs text-[#9AA3B2]">{t(`${K}.reported`)}</p>
                    ) : (
                      <button
                        type="button"
                        data-db="jobseeker.jobs.report"
                        onClick={() => setReportingPostingId(selectedPosting.id)}
                        className="mt-[10px] text-sm text-[#9AA3B2] underline hover:text-[#141B2E]"
                      >
                        {t(`${K}.reportPosting`)}
                      </button>
                    ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {reportingPostingId && (
        <Modal ariaLabel={t(`${K}.reportPosting`)} onClose={closeReportModal}>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t(`${K}.reportPosting`)}</h2>
          <p className="mt-[6px] text-xs text-[#4B5468]">{t(`${K}.reportHint`)}</p>

          <div role="radiogroup" aria-label={t(`${K}.reportReason`)} className="mt-[14px] grid grid-cols-2 gap-[6px]">
            {REPORT_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                role="radio"
                aria-checked={reportReason === reason}
                onClick={() => setReportReason(reason)}
                className="h-[34px] rounded-full border border-black/[0.1] text-sm text-[#4B5468] transition-colors aria-checked:border-brand-gold-dark aria-checked:bg-brand-gold-soft aria-checked:text-brand-gold-dark"
              >
                {t(`superadmin.jobPostings.reportReasons.${reason}`)}
              </button>
            ))}
          </div>

          <textarea
            value={reportDetails}
            onChange={(e) => setReportDetails(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder={t(`${K}.reportDetailsPlaceholder`)}
            aria-label={t(`${K}.reportDetailsPlaceholder`)}
            className="mt-[10px] w-full resize-none rounded-[12px] border border-black/[0.1] px-[14px] py-[10px] text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2] focus:border-brand-gold-dark"
          />

          {reportError && <p className="mt-[8px] text-xs text-red-500">{reportError}</p>}

          <div className="mt-[14px] flex flex-col gap-[8px]">
            <button
              type="button"
              disabled={!reportReason || reporting}
              onClick={submitReport}
              className="flex h-[38px] items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {reporting ? t(`${K}.submitting`) : t(`${K}.submitReport`)}
            </button>
            <button
              type="button"
              onClick={closeReportModal}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t(`${K}.cancel`)}
            </button>
          </div>
        </Modal>
      )}

      {screeningPosting && (
        <Modal
          ariaLabel={t(`${K}.screening.ariaLabel`)}
          onClose={() => {
            setScreeningPostingId(null);
            setApplyError(null);
          }}
        >
          <h2 className="text-lg font-semibold text-[#141B2E]">{t(`${K}.screening.title`)}</h2>
          <p className="mt-[6px] text-xs text-[#4B5468]">{t(`${K}.screening.intro`, { company: screeningPosting.company })}</p>

          <div className="mt-[14px] flex flex-col gap-[12px]">
            {screeningPosting.minYearsExperience != null && (
              <label className="flex flex-col gap-[4px] text-xs text-[#4B5468]">
                {t(`${K}.screening.years`, { count: screeningPosting.minYearsExperience })}
                <input
                  type="number"
                  min={0}
                  value={screeningAnswers.yearsExperience}
                  onChange={(e) => setScreeningAnswers((prev) => ({ ...prev, yearsExperience: e.target.value }))}
                  className={formInputClass("gold")}
                />
              </label>
            )}

            {screeningPosting.minQualificationTier && (
              <label className="flex flex-col gap-[4px] text-xs text-[#4B5468]">
                {t(`${K}.screening.education`, { tier: qualificationLabel(t, screeningPosting.minQualificationTier) })}
                <Dropdown
                  label={t(`${K}.screening.educationLabel`)}
                  value={screeningAnswers.qualificationTier}
                  accent="gold"
                  options={[
                    { value: "", label: t(`${K}.screening.select`) },
                    ...QUALIFICATION_TIERS.map((tier) => ({ value: tier, label: qualificationLabel(t, tier) })),
                  ]}
                  onChange={(value) => setScreeningAnswers((prev) => ({ ...prev, qualificationTier: value }))}
                />
              </label>
            )}

            {screeningPosting.drivingLicense && (
              <label className="flex flex-col gap-[4px] text-xs text-[#4B5468]">
                {t(`${K}.screening.license`, { license: drivingLicenseLabel(t, screeningPosting.drivingLicense) })}
                <Dropdown
                  label={t(`${K}.screening.licenseLabel`)}
                  value={screeningAnswers.drivingLicense}
                  accent="gold"
                  options={[
                    { value: "", label: t(`${K}.screening.select`) },
                    ...DRIVING_LICENSES.map((value) => ({ value, label: drivingLicenseLabel(t, value) })),
                  ]}
                  onChange={(value) => setScreeningAnswers((prev) => ({ ...prev, drivingLicense: value }))}
                />
              </label>
            )}

            {(screeningPosting.screeningLanguages ?? screeningPosting.languages).map((required) => {
              const answerKey = `${required.language}|${required.dialect ?? ""}`;
              const name = languageRequirementLabel(t, required.language, required.dialect);
              return (
                <label key={answerKey} className="flex flex-col gap-[4px] text-xs text-[#4B5468]">
                  {t(`${K}.screening.language`, { language: name, level: languageLevelLabel(t, required.level) })}
                  <Dropdown
                    label={t(`${K}.screening.languageLabel`, { language: name })}
                    value={screeningAnswers.languageLevels[answerKey] ?? ""}
                    accent="gold"
                    options={[
                      { value: "", label: t(`${K}.screening.select`) },
                      ...LANGUAGE_LEVELS.map((value) => ({ value, label: languageLevelLabel(t, value) })),
                    ]}
                    onChange={(value) =>
                      setScreeningAnswers((prev) => ({
                        ...prev,
                        languageLevels: { ...prev.languageLevels, [answerKey]: value },
                      }))
                    }
                  />
                </label>
              );
            })}

            {screeningPosting.workAuthorizations.length > 0 && (
              <label className="flex flex-col gap-[4px] text-xs text-[#4B5468]">
                {t(`${K}.screening.workAuthorization`, {
                  list: screeningPosting.workAuthorizations.map((w) => workAuthorizationLabel(t, w)).join(", "),
                })}
                <Dropdown
                  label={t(`${K}.screening.workAuthorizationLabel`)}
                  value={screeningAnswers.workAuthorization}
                  accent="gold"
                  options={[
                    { value: "", label: t(`${K}.screening.select`) },
                    ...WORK_AUTHORIZATIONS.map((value) => ({ value, label: workAuthorizationLabel(t, value) })),
                  ]}
                  onChange={(value) => setScreeningAnswers((prev) => ({ ...prev, workAuthorization: value }))}
                />
              </label>
            )}

            {screeningPosting.customQuestions.map((q) => {
              const setAnswer = (value: string) =>
                setScreeningAnswers((prev) => ({ ...prev, customAnswers: { ...prev.customAnswers, [q.id]: value } }));
              const value = screeningAnswers.customAnswers[q.id] ?? "";
              const type = questionType(q);
              return (
                <div key={q.id} className="flex flex-col gap-[4px] text-xs text-[#4B5468]">
                  {q.question}
                  {type === "choice" ? (
                    <div className="flex flex-wrap gap-[8px]">
                      {(q.options ?? []).map((option) => (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={value === option}
                          onClick={() => setAnswer(option)}
                          className={pillClass}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  ) : type === "number" ? (
                    <input
                      type="number"
                      value={value}
                      onChange={(e) => setAnswer(e.target.value)}
                      aria-label={q.question}
                      className={formInputClass("gold")}
                    />
                  ) : type === "text" ? (
                    <textarea
                      value={value}
                      onChange={(e) => setAnswer(e.target.value)}
                      aria-label={q.question}
                      rows={3}
                      maxLength={1000}
                      className="w-full resize-none rounded-[12px] border border-black/[0.1] px-[14px] py-[10px] text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2] focus:border-brand-gold-dark"
                    />
                  ) : (
                    <div className="flex gap-[8px]">
                      {(["yes", "no"] as const).map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          aria-pressed={value === choice}
                          onClick={() => setAnswer(choice)}
                          className={`${pillClass} flex-1`}
                        >
                          {t(`${K}.screening.${choice}`)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {applyError && <p className="mt-[10px] text-xs text-red-500">{applyError}</p>}

          <div className="mt-[14px] flex flex-col gap-[8px]">
            <button
              type="button"
              disabled={applying}
              onClick={() => apply(screeningPosting.id, screeningAnswers)}
              className="flex h-[38px] items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {applying ? t(`${K}.submitting`) : t(`${K}.screening.submit`)}
            </button>
            <button
              type="button"
              onClick={() => {
                setScreeningPostingId(null);
                setApplyError(null);
              }}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t(`${K}.cancel`)}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
