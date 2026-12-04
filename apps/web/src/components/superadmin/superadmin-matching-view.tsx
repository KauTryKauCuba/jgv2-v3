import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import { type JobDetail, jobChipClass, MatchAvatar, SeekerExplorer, type SeekerDetail, JobExplorer } from "./superadmin-matching-explorer";

type MatchMap = Awaited<ReturnType<typeof orpc.admin.matchMap.call>>;

// Jobseekers are compact one-line rows; jobs are taller cards placed beside
// their own group of jobseekers.
const SEEKER_ROW = 30;
const JOB_ROW = 46;
const PAD = 12;
// The strongest this many connected jobseekers are drawn at first — past
// that the map gets too tall to read; "Show all" lifts it.
const MAP_SEEKERS_DEFAULT = 40;
const THRESHOLDS = [40, 50, 60, 70, 80, 90];

/**
 * The redesign's /superadmin/matching: how live jobs and jobseekers connect —
 * the same match score jobseekers see on job pages (admin.matchMap), with an
 * explorer for one job (admin.matchJob) or one jobseeker (admin.matchSeeker).
 */
export function SuperadminMatchingPage() {
  const { t } = useTranslation("common");
  const mapQuery = useQuery({ ...orpc.admin.matchMap.queryOptions(), meta: { suppressErrorToast: true } });
  return (
    <SuperadminDashboardShell active="matching" heading={t("superadmin.nav.matching")} subheading={t("superadmin.matching.subheading")}>
      {mapQuery.isPending ? (
        <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
      ) : mapQuery.isError || !mapQuery.data ? (
        <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
      ) : (
        <SuperadminMatchingView map={mapQuery.data} />
      )}
    </SuperadminDashboardShell>
  );
}

function SuperadminMatchingView({ map }: { map: MatchMap }) {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const hasSample = map.jobs.some((j) => j.sample) || map.seekers.some((s) => s.sample);
  // Sample data starts hidden only when there are real jobs to look at instead.
  const [hideSample, setHideSample] = useState(() => map.jobs.some((j) => !j.sample));
  const hiddenSampleJobs = hideSample ? map.jobs.filter((j) => j.sample).length : 0;
  const pendingJobs = map.pendingJobs.filter((j) => !(hideSample && j.sample));
  const [minScore, setMinScore] = useState(map.alertMinScore);
  const [hover, setHover] = useState<{ kind: "job" | "seeker"; id: string } | null>(null);
  const [showAllSeekers, setShowAllSeekers] = useState(false);

  // The explorer looks at one job (every jobseeker for it) or one jobseeker
  // (every job for them); `expanded` is the open row on the other side.
  const [selected, setSelected] = useState<{ kind: "job" | "seeker"; id: string } | null>(null);
  const [jobDetail, setJobDetail] = useState<JobDetail | null>(null);
  const [seekerDetail, setSeekerDetail] = useState<SeekerDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const latestRequest = useRef(0);
  const explorerRef = useRef<HTMLDivElement>(null);

  // ---- The map ----------------------------------------------------------
  const view = useMemo(() => {
    const visibleJobs = map.jobs.filter((j) => !(hideSample && j.sample));
    const seekerById = new Map(map.seekers.map((s) => [s.id, s]));
    const jobIds = new Set(visibleJobs.map((j) => j.id));
    const edges = map.edges.filter((e) => {
      const seeker = seekerById.get(e.seeker);
      return e.score >= minScore && jobIds.has(e.job) && seeker && !(hideSample && seeker.sample);
    });

    // Each jobseeker's strongest connection decides which job's group they sit in.
    const best = new Map<string, { job: string; score: number }>();
    for (const e of edges) {
      const b = best.get(e.seeker);
      if (!b || e.score > b.score) best.set(e.seeker, { job: e.job, score: e.score });
    }
    const connected = [...best.keys()].sort((a, b) => best.get(b)!.score - best.get(a)!.score);
    const shown = new Set(showAllSeekers ? connected : connected.slice(0, MAP_SEEKERS_DEFAULT));
    const shownEdges = edges.filter((e) => shown.has(e.seeker));

    // Jobs with the most connections first; jobseekers grouped under their
    // strongest job in that order, strongest first within each group.
    // Counts every connection (the number on each job card), not just the ones drawn.
    const jobEdgeCount = new Map<string, number>();
    for (const e of edges) jobEdgeCount.set(e.job, (jobEdgeCount.get(e.job) ?? 0) + 1);
    const jobs = [...visibleJobs].sort((a, b) => (jobEdgeCount.get(b.id) ?? 0) - (jobEdgeCount.get(a.id) ?? 0));
    const jobOrder = new Map(jobs.map((j, i) => [j.id, i]));
    const seekers = [...shown]
      .map((id) => seekerById.get(id)!)
      .sort(
        (a, b) =>
          jobOrder.get(best.get(a.id)!.job)! - jobOrder.get(best.get(b.id)!.job)! || best.get(b.id)!.score - best.get(a.id)!.score,
      );
    const seekerY = new Map(seekers.map((s, i) => [s.id, PAD + i * SEEKER_ROW + SEEKER_ROW / 2]));

    // Each job sits level with the middle of its own group, nudged apart so
    // cards never overlap and kept inside the map.
    const height = Math.max(seekers.length * SEEKER_ROW, jobs.length * JOB_ROW) + PAD * 2;
    const groupY = new Map<string, number[]>();
    for (const s of seekers) {
      const job = best.get(s.id)!.job;
      groupY.set(job, [...(groupY.get(job) ?? []), seekerY.get(s.id)!]);
    }
    const minY = PAD + JOB_ROW / 2;
    const maxY = height - PAD - JOB_ROW / 2;
    const ys = jobs.map((j, i) => {
      const group = groupY.get(j.id);
      return group ? group.reduce((sum, y) => sum + y, 0) / group.length : minY + i * JOB_ROW;
    });
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i]!, i === 0 ? minY : ys[i - 1]! + JOB_ROW);
    for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i]!, i === ys.length - 1 ? maxY : ys[i + 1]! - JOB_ROW);
    const jobY = new Map(jobs.map((j, i) => [j.id, ys[i]!]));

    return {
      jobs,
      seekers,
      edges: shownEdges,
      height,
      jobY,
      seekerY,
      jobEdgeCount,
      connectedSeekers: connected.length,
      hiddenSeekers: connected.length - shown.size,
      totalSeekers: map.seekers.filter((s) => !(hideSample && s.sample)).length,
      // Counted over every connection, not just the ones drawn.
      totalEdges: edges.length,
      strong: edges.filter((e) => e.score >= map.alertMinScore).length,
    };
  }, [map, hideSample, minScore, showAllSeekers]);

  // What the map traces: the hovered node, else whatever is open in the explorer.
  const focus = hover ?? selected;
  const isLit = (e: { job: string; seeker: string }) => !focus || (focus.kind === "job" ? e.job === focus.id : e.seeker === focus.id);
  const litNodes = useMemo(() => {
    if (!focus) return null;
    const ids = new Set<string>([focus.id]);
    for (const e of view.edges) {
      if (focus.kind === "job" && e.job === focus.id) ids.add(e.seeker);
      if (focus.kind === "seeker" && e.seeker === focus.id) ids.add(e.job);
    }
    return ids;
  }, [focus, view.edges]);

  // ---- The explorer -----------------------------------------------------
  async function open(kind: "job" | "seeker", id: string, expandId: string | null = null) {
    setSelected({ kind, id });
    setExpanded(expandId);
    setDetailError(null);
    requestAnimationFrame(() => explorerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    // Every click supersedes any request still loading, so a late answer for
    // an earlier click can't replace what this one shows.
    const request = ++latestRequest.current;
    const loaded = kind === "job" ? jobDetail?.job.id === id : seekerDetail?.seeker.id === id;
    if (loaded) {
      setLoadingDetail(false);
      return;
    }
    setLoadingDetail(true);
    try {
      if (kind === "job") {
        const data = await queryClient.fetchQuery({ ...orpc.admin.matchJob.queryOptions({ input: { jobId: id } }), staleTime: 0 });
        if (request === latestRequest.current) setJobDetail(data);
      } else {
        const data = await queryClient.fetchQuery({ ...orpc.admin.matchSeeker.queryOptions({ input: { seekerId: id } }), staleTime: 0 });
        if (request === latestRequest.current) setSeekerDetail(data);
      }
    } catch {
      if (request !== latestRequest.current) return;
      setDetailError(kind === "job" ? t("superadmin.matching.jobLoadError") : t("superadmin.matching.seekerLoadError"));
    } finally {
      if (request === latestRequest.current) setLoadingDetail(false);
    }
  }
  const openJob = (jobId: string, seekerId: string | null = null) => open("job", jobId, seekerId);
  const openSeeker = (seekerId: string, jobId: string | null = null) => open("seeker", seekerId, jobId);
  const closeExplorer = () => {
    setSelected(null);
    setExpanded(null);
  };

  return (
    <div className="flex flex-col gap-[20px]">
      {/* Stats + controls */}
      <div className={`animate-fade-in-up ${gradientFrameClass("teal")}`} data-db="superadmin.matching">
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
          <div className="grid grid-cols-2 gap-[12px] lg:grid-cols-4">
            {[
              { label: t("superadmin.matching.tiles.jobs"), value: view.jobs.length },
              { label: t("superadmin.matching.tiles.seekers"), value: view.totalSeekers },
              { label: t("superadmin.matching.tiles.connections", { score: minScore }), value: view.totalEdges },
              { label: t("superadmin.matching.tiles.strong", { score: map.alertMinScore }), value: view.strong },
            ].map((tile) => (
              <div key={tile.label} className="flex flex-col gap-[4px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
                <span className="text-xl text-[#141B2E]">{tile.value}</span>
                <span className="text-xs text-[#4B5468]">{tile.label}</span>
              </div>
            ))}
          </div>

          <div className="mt-[16px] flex flex-wrap items-center gap-[10px]">
            <span className="text-xs text-[#4B5468]">{t("superadmin.matching.showFrom")}</span>
            <div className="flex rounded-full bg-[#F1F4F8] p-[3px]">
              {THRESHOLDS.map((threshold) => (
                <button
                  key={threshold}
                  type="button"
                  onClick={() => setMinScore(threshold)}
                  className={`rounded-full px-[12px] py-[5px] text-xs transition-colors ${
                    threshold === minScore
                      ? "bg-white text-[#141B2E] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                      : "text-[#4B5468] hover:text-[#141B2E]"
                  }`}
                >
                  {threshold}%
                </button>
              ))}
            </div>
            {hasSample && (
              <label className="ml-auto flex cursor-pointer items-center gap-[6px] text-xs text-[#4B5468]">
                <input
                  type="checkbox"
                  checked={hideSample}
                  onChange={(e) => setHideSample(e.target.checked)}
                  className="accent-brand-teal-dark"
                />
                {t("superadmin.matching.hideSample")}
              </label>
            )}
          </div>
        </div>
      </div>

      {/* Connection map */}
      <div className={`animate-fade-in-up ${gradientFrameClass("teal")}`} style={{ animationDelay: "60ms" }}>
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <p className="text-sm text-[#141B2E]">{t("superadmin.matching.mapTitle")}</p>
            <div className="flex items-center gap-[14px] text-xs text-[#4B5468]">
              <span className="flex items-center gap-[6px]">
                <span className="h-[3px] w-[18px] rounded-full bg-brand-teal-dark" /> {map.alertMinScore}%+
              </span>
              <span className="flex items-center gap-[6px]">
                <span className="h-[2px] w-[18px] rounded-full bg-brand-teal opacity-60" />{" "}
                {t("superadmin.matching.below", { score: map.alertMinScore })}
              </span>
            </div>
          </div>
          <p className="mt-[2px] text-xs text-[#9AA3B2]">{t("superadmin.matching.mapHint")}</p>

          {view.jobs.length === 0 ? (
            <div className="mt-[16px] flex flex-wrap items-center gap-[10px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-sm text-[#4B5468]">
              {hiddenSampleJobs > 0 ? (
                <>
                  <span>{t("superadmin.matching.sampleHidden", { count: hiddenSampleJobs })}</span>
                  <button
                    type="button"
                    onClick={() => setHideSample(false)}
                    className="h-[34px] rounded-full bg-brand-teal-dark px-[16px] text-sm text-white hover:opacity-90"
                  >
                    {t("superadmin.matching.showSample")}
                  </button>
                </>
              ) : (
                t("superadmin.matching.noLiveJobs")
              )}
            </div>
          ) : (
            <div className="mt-[14px] overflow-x-auto">
              <div className="relative flex min-w-[640px]" style={{ height: view.height }} onMouseLeave={() => setHover(null)}>
                {/* Jobs */}
                <div className="relative w-[34%] shrink-0">
                  {view.jobs.map((job) => {
                    const dim = litNodes && !litNodes.has(job.id);
                    const count = view.jobEdgeCount.get(job.id) ?? 0;
                    return (
                      <button
                        key={job.id}
                        type="button"
                        onMouseEnter={() => setHover({ kind: "job", id: job.id })}
                        onClick={() => openJob(job.id)}
                        style={{ top: view.jobY.get(job.id)! - JOB_ROW / 2 + 4, height: JOB_ROW - 8 }}
                        className={`absolute inset-x-0 flex items-center gap-[8px] rounded-[10px] border px-[10px] text-left transition-opacity ${
                          selected?.kind === "job" && selected.id === job.id
                            ? "border-brand-teal-dark bg-brand-teal-soft"
                            : "border-[#EAEDF2] bg-[#F8FAFB] hover:border-brand-teal"
                        } ${dim ? "opacity-30" : ""}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs text-[#141B2E]">{job.title}</span>
                          <span className="block truncate text-[11px] text-[#9AA3B2]">
                            {job.companyName}
                            {job.sample ? ` · ${t("superadmin.matching.sample")}` : ""}
                          </span>
                        </span>
                        <span className={`shrink-0 rounded-full px-[7px] py-[1px] text-[11px] ${count ? "bg-white text-brand-teal-dark" : "text-[#9AA3B2]"}`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Lines */}
                <svg className="h-full flex-1" viewBox={`0 0 100 ${view.height}`} preserveAspectRatio="none" aria-hidden>
                  {view.edges
                    .slice()
                    // Lit lines last, so they draw over the faded ones.
                    .sort((a, b) => Number(isLit(a)) - Number(isLit(b)) || a.score - b.score)
                    .map((e) => {
                      const y1 = view.jobY.get(e.job)!;
                      const y2 = view.seekerY.get(e.seeker)!;
                      const strong = e.score >= map.alertMinScore;
                      const lit = isLit(e);
                      return (
                        <path
                          key={`${e.job}:${e.seeker}`}
                          d={`M0 ${y1} C50 ${y1}, 50 ${y2}, 100 ${y2}`}
                          fill="none"
                          vectorEffect="non-scaling-stroke"
                          style={{ stroke: strong ? "var(--color-brand-teal-dark)" : "var(--color-brand-teal)" }}
                          strokeWidth={strong ? 1 + (e.score - map.alertMinScore) / 10 : 1}
                          strokeOpacity={focus ? (lit ? 0.9 : 0.06) : strong ? 0.55 : 0.3}
                          className="cursor-pointer"
                          onMouseEnter={() => setHover({ kind: "job", id: e.job })}
                          onClick={() => openJob(e.job, e.seeker)}
                        >
                          <title>{t("superadmin.matching.lineTitle", { score: e.score })}</title>
                        </path>
                      );
                    })}
                </svg>

                {/* Jobseekers */}
                <div className="relative w-[30%] shrink-0">
                  {view.seekers.map((seeker) => {
                    const dim = litNodes && !litNodes.has(seeker.id);
                    return (
                      <button
                        key={seeker.id}
                        type="button"
                        title={`${seeker.name} · ${seeker.targetRole}`}
                        onMouseEnter={() => setHover({ kind: "seeker", id: seeker.id })}
                        onClick={() => openSeeker(seeker.id)}
                        style={{ top: view.seekerY.get(seeker.id)! - SEEKER_ROW / 2 + 2, height: SEEKER_ROW - 4 }}
                        className={`absolute inset-x-0 flex items-center gap-[6px] rounded-full border px-[4px] pr-[10px] text-left transition-opacity ${
                          selected?.kind === "seeker" && selected.id === seeker.id
                            ? "border-brand-teal-dark bg-brand-teal-soft"
                            : "border-[#EAEDF2] bg-white hover:border-brand-teal"
                        } ${dim ? "opacity-30" : ""}`}
                      >
                        <MatchAvatar seeker={seeker} size={18} />
                        <span className="min-w-0 flex-1 truncate text-xs text-[#141B2E]">
                          {seeker.name}
                          {seeker.targetRole && <span className="text-[#9AA3B2]"> · {seeker.targetRole}</span>}
                        </span>
                      </button>
                    );
                  })}
                  {view.seekers.length === 0 && (
                    <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-xs text-[#9AA3B2]">
                      {t("superadmin.matching.noSeekerMatches", { score: minScore })}
                    </p>
                  )}
                </div>
              </div>
              {(view.hiddenSeekers > 0 || showAllSeekers) && view.connectedSeekers > MAP_SEEKERS_DEFAULT && (
                <div className="mt-[10px] flex flex-wrap items-center gap-[10px] text-xs text-[#9AA3B2]">
                  <span>
                    {showAllSeekers
                      ? t("superadmin.matching.showingAll", { count: view.connectedSeekers })
                      : t("superadmin.matching.showingStrongest", { shown: MAP_SEEKERS_DEFAULT, count: view.connectedSeekers })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllSeekers((s) => !s)}
                    className="rounded-full border border-[#EAEDF2] px-[12px] py-[5px] text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark"
                  >
                    {showAllSeekers ? t("superadmin.matching.showStrongest", { count: MAP_SEEKERS_DEFAULT }) : t("superadmin.matching.showAll")}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Explorer */}
      <div
        ref={explorerRef}
        className={`scroll-mt-[100px] animate-fade-in-up ${gradientFrameClass("teal")}`}
        style={{ animationDelay: "120ms" }}
      >
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
          {!selected ? (
            <>
              <p className="text-sm text-[#141B2E]">{t("superadmin.matching.explorer")}</p>
              <p className="mt-[2px] text-xs text-[#9AA3B2]">{t("superadmin.matching.explorerHint")}</p>
              <p className="mt-[14px] text-xs text-[#4B5468]">{t("superadmin.matching.liveJobs")}</p>
              <div className="mt-[6px] flex flex-wrap gap-[8px]">
                {view.jobs.map((job) => (
                  <button key={job.id} type="button" onClick={() => openJob(job.id)} className={jobChipClass}>
                    {job.title}
                  </button>
                ))}
                {view.jobs.length === 0 && <span className="text-xs text-[#9AA3B2]">{t("superadmin.matching.noLiveJobsNow")}</span>}
              </div>
              {pendingJobs.length > 0 && (
                <>
                  <p className="mt-[14px] text-xs text-[#4B5468]">
                    {t("superadmin.matching.pending")}{" "}
                    <span className="text-[#9AA3B2]">{t("superadmin.matching.pendingHint")}</span>
                  </p>
                  <div className="mt-[6px] flex flex-wrap gap-[8px]">
                    {pendingJobs.map((job) => (
                      <button key={job.id} type="button" onClick={() => openJob(job.id)} className={`${jobChipClass} border-dashed`}>
                        {job.title} <span className="text-[#9AA3B2]">· {job.companyName}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          ) : loadingDetail ? (
            <p className="text-sm text-[#4B5468]">
              {selected.kind === "job" ? t("superadmin.matching.scoringJob") : t("superadmin.matching.scoringSeeker")}
            </p>
          ) : detailError ? (
            <div className="flex flex-wrap items-center gap-[10px]">
              <p className="text-sm text-[#C0362C]">{detailError}</p>
              <button type="button" onClick={() => open(selected.kind, selected.id, expanded)} className={jobChipClass}>
                {t("superadmin.matching.tryAgain")}
              </button>
              <button type="button" onClick={closeExplorer} className="text-sm text-[#9AA3B2] hover:text-[#141B2E]">
                {t("common.close")}
              </button>
            </div>
          ) : selected.kind === "job" && jobDetail?.job.id === selected.id ? (
            <JobExplorer
              key={jobDetail.job.id}
              detail={jobDetail}
              hideSample={hideSample}
              expanded={expanded}
              onExpand={setExpanded}
              onClose={closeExplorer}
              onOpenSeeker={(seekerId) => openSeeker(seekerId, jobDetail.job.id)}
            />
          ) : selected.kind === "seeker" && seekerDetail?.seeker.id === selected.id ? (
            <SeekerExplorer
              key={seekerDetail.seeker.id}
              detail={seekerDetail}
              hideSample={hideSample}
              expanded={expanded}
              onExpand={setExpanded}
              onClose={closeExplorer}
              onOpenJob={(jobId) => openJob(jobId, seekerDetail.seeker.id)}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
