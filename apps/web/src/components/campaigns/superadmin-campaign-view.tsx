import {
  CAMPAIGN_AUDIENCES,
  type Campaign,
  type CampaignAudience,
  type CampaignClaimRow,
  LOW_STOCK_THRESHOLD,
} from "@jobgiga-app/api/shared/campaigns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { SuperadminDashboardShell, SuperadminPageMessage } from "@/components/superadmin/superadmin-dashboard-shell";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { CodeList, CodeUploader } from "./campaign-codes";
import { CampaignPeople, type PeopleFilter } from "./campaign-people";
import { CampaignWizard, firstOpenStep } from "./campaign-wizard";
import {
  btnFor,
  dangerBtn,
  errorText,
  formatDayT,
  formatMytDateTimeT,
  formatRm,
  PhasePill,
  periodText,
  primaryBtn,
  Stat,
  secondaryBtn,
  sideStyle,
} from "./campaign-parts";

type StatusAction = "live" | "pause" | "end" | "delete";
type DrawAction = { audience: CampaignAudience; action: "pick" | "announce" };
type Task = {
  key: string;
  tone: "todo" | "warn" | "info" | "done";
  icon: string;
  text: React.ReactNode;
  action?: { label: string; onClick: () => void; audience?: CampaignAudience };
};

const TASK_TONE: Record<Task["tone"], string> = {
  todo: "border-brand-teal-soft bg-brand-teal-page",
  warn: "border-[#FBE7B3] bg-[#FFF8E6]",
  info: "border-[#EAEDF2] bg-[#F8FAFB]",
  done: "border-[#CDEBD7] bg-[#E7F6EC]",
};

/** The "More" menu next to the main buttons. */
function MoreMenu({ items }: { items: { label: string; onClick: () => void; danger?: boolean }[] }) {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  if (items.length === 0) return null;
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className={secondaryBtn}>
        {t("campaigns.view.more")} <ChevronDownIcon className="h-[9px] w-[9px]" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-[calc(100%+8px)] right-0 z-30 w-[230px] rounded-[14px] border border-black/[0.06] bg-white py-[6px] shadow-[0_4px_12px_rgba(0,0,0,0.08)]"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className={`block w-full px-[16px] py-[9px] text-left text-sm hover:bg-black/[0.03] ${item.danger ? "text-red-500" : "text-[#141B2E]"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Picked lucky draw winners, before anyone is told. */
function WinnersPanel({
  campaign,
  audience,
  claims,
  busy,
  onSwap,
  onAnnounce,
}: {
  campaign: Campaign;
  audience: CampaignAudience;
  claims: CampaignClaimRow[];
  busy: string | null;
  onSwap: (claimId: string) => void;
  onAnnounce: () => void;
}) {
  const { t } = useTranslation("common");
  const reward = campaign.rewards[audience];
  const picked = claims.filter((c) => c.audience === audience && c.status === "selected");
  const gold = audience === "jobseeker";
  return (
    <div
      style={sideStyle(audience)}
      className={`rounded-[14px] border p-[14px] ${gold ? "border-brand-gold-soft bg-brand-gold-page" : "border-brand-teal-soft bg-brand-teal-page"}`}
    >
      <p className="text-sm text-[#141B2E]">
        🎁 <span className="font-semibold">{t(`campaigns.view.winnersPicked.${audience}`)}</span> — {reward.title}
      </p>
      <p className="mt-[2px] text-xs text-[#4B5468]">{t("campaigns.view.winnersHint")}</p>
      <ul className="mt-[10px] flex flex-col gap-[6px]">
        {picked.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-[10px] rounded-[12px] bg-white p-[10px]">
            <span className="text-base" aria-hidden>
              🏆
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-[#141B2E]">{c.userName || c.userEmail}</p>
              <p className="truncate text-xs text-[#4B5468]">
                {c.userEmail} · {c.phone}
                {c.companyName ? ` · ${c.companyName}` : ""}
              </p>
            </div>
            <button type="button" disabled={busy !== null} onClick={() => onSwap(c.id)} className={`${secondaryBtn} h-[32px]`}>
              {busy === `swap-${c.id}` ? t("campaigns.view.picking") : t("campaigns.view.pickSomeoneElse")}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" disabled={busy !== null || picked.length === 0} onClick={onAnnounce} className={`${btnFor(audience)} mt-[12px]`}>
        {t("campaigns.view.confirmAnnounce")}
      </button>
    </div>
  );
}

/** /superadmin/campaigns/new (id null) and /superadmin/campaigns/<id>. */
export function SuperadminCampaignPage({ id }: { id: string | null }) {
  const { t } = useTranslation("common");
  const campaignQuery = useQuery({
    ...orpc.campaigns.get.queryOptions({ input: { id: id ?? "" } }),
    enabled: !!id,
    staleTime: 0,
    meta: { suppressErrorToast: true },
  });
  const claimsQuery = useQuery({
    ...orpc.campaigns.claims.queryOptions({ input: { id: id ?? "" } }),
    enabled: !!id,
    staleTime: 0,
    meta: { suppressErrorToast: true },
  });
  if (id && (campaignQuery.isPending || claimsQuery.isPending || campaignQuery.isError || claimsQuery.isError)) {
    return (
      <SuperadminDashboardShell active="campaigns" heading={t("superadmin.nav.campaigns")} subheading={t("campaigns.list.subheading")}>
        {campaignQuery.isPending || claimsQuery.isPending ? (
          <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
        ) : (
          <SuperadminPageMessage error>{t("campaigns.view.notFound")}</SuperadminPageMessage>
        )}
      </SuperadminDashboardShell>
    );
  }
  return <SuperadminCampaignView key={id ?? "new"} initialCampaign={campaignQuery.data ?? null} initialClaims={claimsQuery.data ?? []} />;
}

function SuperadminCampaignView({ initialCampaign, initialClaims }: { initialCampaign: Campaign | null; initialClaims: CampaignClaimRow[] }) {
  const { t, i18n } = useTranslation("common");
  const lang = i18n.resolvedLanguage;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const opts = { meta: { suppressErrorToast: true } };
  const statusMutation = useMutation(orpc.campaigns.setStatus.mutationOptions(opts));
  const deleteMutation = useMutation(orpc.campaigns.delete.mutationOptions(opts));
  const pickMutation = useMutation(orpc.campaigns.pickWinners.mutationOptions(opts));
  const swapMutation = useMutation(orpc.campaigns.swapWinner.mutationOptions(opts));
  const announceMutation = useMutation(orpc.campaigns.announce.mutationOptions(opts));
  const exportMutation = useMutation(orpc.campaigns.exportClaims.mutationOptions(opts));
  const [campaign, setCampaign] = useState(initialCampaign);
  const [claims, setClaims] = useState(initialClaims);
  const [editing, setEditing] = useState(false);
  const [peopleFilter, setPeopleFilter] = useState<PeopleFilter>("waiting");
  const [confirm, setConfirm] = useState<StatusAction | null>(null);
  const [drawConfirm, setDrawConfirm] = useState<DrawAction | null>(null);
  const [codesSide, setCodesSide] = useState<CampaignAudience | null>(null);
  const [codesReload, setCodesReload] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  function update(next: Campaign, nextClaims?: CampaignClaimRow[]) {
    setCampaign(next);
    if (nextClaims) setClaims(nextClaims);
    // The sidebar's waiting count, and the list page.
    void queryClient.invalidateQueries({ queryKey: orpc.campaigns.key() });
  }
  async function reloadClaims(id: string) {
    setClaims(await queryClient.fetchQuery({ ...orpc.campaigns.claims.queryOptions({ input: { id } }), staleTime: 0 }));
  }

  // ---- Setting up (new or draft) and editing: the step-by-step guide. ----
  if (!campaign || campaign.status === "draft" || editing) {
    const creating = !editing;
    return (
      <SuperadminDashboardShell
        active="campaigns"
        heading={
          creating
            ? campaign?.name
              ? t("campaigns.view.setUp", { name: campaign.name })
              : t("campaigns.view.newHeading")
            : t("campaigns.view.editHeading")
        }
        headerAction={
          <Link to="/superadmin/campaigns" className={secondaryBtn}>
            {t("campaigns.view.allCampaigns")}
          </Link>
        }
        subheading={creating ? t("campaigns.view.setUpSubheading") : t("campaigns.view.editSubheading")}
      >
        <CampaignWizard
          campaign={campaign}
          mode={creating ? "create" : "edit"}
          startAt={creating && campaign ? firstOpenStep(campaign) : "basics"}
          onCampaign={(c) => {
            setCampaign(c);
            void queryClient.invalidateQueries({ queryKey: orpc.campaigns.list.key() });
          }}
          onFinish={(c) => {
            void queryClient.invalidateQueries({ queryKey: orpc.campaigns.key() });
            if (c.status === "draft") {
              navigate({ to: "/superadmin/campaigns" });
              return;
            }
            setCampaign(c);
            setEditing(false);
            setNote(
              creating
                ? c.phase === "scheduled"
                  ? t("campaigns.view.scheduledNote")
                  : t("campaigns.view.liveNote")
                : t("campaigns.view.savedNote"),
            );
            window.scrollTo({ top: 0 });
          }}
          onCancel={() => (editing ? setEditing(false) : navigate({ to: "/superadmin/campaigns" }))}
        />
      </SuperadminDashboardShell>
    );
  }

  // ---- A campaign that has gone live: what needs doing. ----
  const c = campaign;
  const stats = CAMPAIGN_AUDIENCES.map((a) => c.stats[a]);
  const waiting = stats.reduce((n, s) => n + s.pending, 0);
  const given = stats.reduce((n, s) => n + s.approved + s.won, 0);
  const voucherSides = CAMPAIGN_AUDIENCES.filter((a) => c.rewards[a].type === "voucher" && (c.rewards[a].enabled || c.stats[a].claims > 0));
  const drawSides = CAMPAIGN_AUDIENCES.filter((a) => c.rewards[a].type === "draw" && (c.rewards[a].enabled || c.stats[a].claims > 0));
  const codesLeft = voucherSides.reduce((n, a) => n + c.stats[a].codesAvailable, 0);
  const entries = drawSides.reduce((n, a) => n + c.stats[a].claims, 0);
  const spent = voucherSides.reduce((n, a) => n + (c.rewards[a].valueRm ?? 0) * c.stats[a].approved, 0);
  const ended = c.phase === "finished";
  const totalClaims = stats.reduce((n, s) => n + s.claims, 0);
  const sideWord = (a: CampaignAudience) => t(`campaigns.sideLower.${a}`);

  const statusLine = (() => {
    switch (c.phase) {
      case "draft":
        return t("campaigns.view.status.draft");
      case "scheduled":
        return t("campaigns.view.status.scheduled", { date: formatDayT(t, c.startsOn as string, lang) });
      case "running":
        return c.endsOn ? t("campaigns.view.status.runningUntil", { date: formatDayT(t, c.endsOn, lang) }) : t("campaigns.view.status.running");
      case "paused":
        return t("campaigns.view.status.paused");
      case "finished":
        return t("campaigns.view.status.ended", {
          date: c.endedAt ? formatMytDateTimeT(c.endedAt, lang) : formatDayT(t, c.endsOn as string, lang),
        });
    }
  })();

  const reviewNow = () => {
    setPeopleFilter("waiting");
    document.getElementById("campaign-people")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const tasks: Task[] = [];
  if (c.phase === "scheduled") {
    tasks.push({
      key: "scheduled",
      tone: "info",
      icon: "🗓️",
      text: t("campaigns.view.tasks.scheduled", { date: formatDayT(t, c.startsOn as string, lang) }),
    });
  }
  if (c.phase === "paused") {
    tasks.push({
      key: "paused",
      tone: "warn",
      icon: "⏸️",
      text: t("campaigns.view.status.paused"),
      action: { label: t("campaigns.view.resume"), onClick: () => setConfirm("live") },
    });
  }
  if (waiting > 0) {
    tasks.push({
      key: "waiting",
      tone: "todo",
      icon: "🟡",
      text: (
        <>
          <span className="font-semibold">{t("campaigns.view.tasks.waiting", { count: waiting })}</span> {t("campaigns.view.tasks.waitingAction")}
        </>
      ),
      action: { label: t("campaigns.view.reviewNow"), onClick: reviewNow },
    });
  }
  if (!ended) {
    for (const a of voucherSides.filter((s) => c.rewards[s].enabled)) {
      const left = c.stats[a].codesAvailable;
      if (left < LOW_STOCK_THRESHOLD) {
        tasks.push({
          key: `codes-${a}`,
          tone: "warn",
          icon: "🟠",
          text:
            left === 0 ? (
              <>
                <span className="font-semibold">{t("campaigns.view.tasks.noCodes", { side: sideWord(a) })}</span> {t("campaigns.view.tasks.noCodesAction")}
              </>
            ) : (
              <>
                <span className="font-semibold">{t("campaigns.view.tasks.fewCodes", { count: left, side: sideWord(a) })}</span>{" "}
                {t("campaigns.view.tasks.fewCodesAction")}
              </>
            ),
          action: { label: t("campaigns.view.addCodes"), onClick: () => setCodesSide(a), audience: a },
        });
      }
    }
  }
  for (const a of drawSides) {
    const r = c.rewards[a];
    const n = c.stats[a].claims;
    if (!ended) {
      tasks.push({
        key: `draw-${a}`,
        tone: "info",
        icon: "🎁",
        text: t("campaigns.view.tasks.drawRunning", { side: sideWord(a), entries: t("campaigns.list.entries", { count: n }), count: r.winnerCount }),
      });
    } else if (!r.drawnAt) {
      tasks.push(
        n > 0
          ? {
              key: `draw-${a}`,
              tone: "todo",
              icon: "🎁",
              text: (
                <>
                  <span className="font-semibold">{t("campaigns.view.tasks.readyToPick", { side: sideWord(a) })}</span> —{" "}
                  {t("campaigns.list.entries", { count: n })}.
                </>
              ),
              action: { label: t("campaigns.view.pickWinners"), onClick: () => setDrawConfirm({ audience: a, action: "pick" }), audience: a },
            }
          : { key: `draw-${a}`, tone: "info", icon: "🎁", text: t("campaigns.view.tasks.nobodyEntered", { side: sideWord(a) }) },
      );
    } else if (r.announcedAt) {
      const winners = claims.filter((x) => x.audience === a && x.status === "won").map((x) => x.userName || x.userEmail);
      tasks.push({
        key: `draw-${a}`,
        tone: "done",
        icon: "🏆",
        text: winners.length
          ? t(`campaigns.view.tasks.announcedWon.${a}`, { names: winners.join(", ") })
          : t(`campaigns.view.tasks.announced.${a}`),
      });
    }
  }
  const needsYou =
    tasks.some((task) => task.tone === "todo" || task.tone === "warn") || drawSides.some((a) => c.rewards[a].drawnAt && !c.rewards[a].announcedAt);
  if (!needsYou) {
    tasks.unshift({ key: "ok", tone: "done", icon: "✅", text: ended ? t("campaigns.view.tasks.allDone") : t("campaigns.view.tasks.allGood") });
  }

  async function runStatus(action: StatusAction) {
    setBusy("status");
    setError(null);
    try {
      if (action === "delete") {
        await deleteMutation.mutateAsync({ id: c.id });
        void queryClient.invalidateQueries({ queryKey: orpc.campaigns.key() });
        navigate({ to: "/superadmin/campaigns" });
        return;
      }
      update(await statusMutation.mutateAsync({ id: c.id, action }));
      setConfirm(null);
      setNote(action === "live" ? t("campaigns.view.resumedNote") : action === "pause" ? t("campaigns.view.pausedNote") : t("campaigns.view.endedNote"));
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(null);
    }
  }

  async function runDraw(body: { audience?: CampaignAudience; action: "pick" | "announce" | "swap"; claimId?: string }) {
    setBusy(body.action === "swap" ? `swap-${body.claimId}` : "draw");
    setError(null);
    setNote(null);
    try {
      if (body.action === "swap") {
        const data = await swapMutation.mutateAsync({ id: c.id, claimId: body.claimId! });
        update(data.campaign);
        setNote(data.replaced ? t("campaigns.view.swappedNote") : t("campaigns.view.swappedNoneNote"));
      } else if (body.action === "pick") {
        update((await pickMutation.mutateAsync({ id: c.id, audience: body.audience! })).campaign);
      } else {
        update((await announceMutation.mutateAsync({ id: c.id, audience: body.audience! })).campaign);
        setNote(t("campaigns.view.announcedNote"));
      }
      await reloadClaims(c.id);
      setDrawConfirm(null);
    } catch (err) {
      setError(errorText(t, err));
      setDrawConfirm(null);
    } finally {
      setBusy(null);
    }
  }

  async function downloadCsv() {
    setError(null);
    try {
      const { filename, csv } = await exportMutation.mutateAsync({ id: c.id });
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(errorText(t, err));
    }
  }

  const menu: { label: string; onClick: () => void; danger?: boolean }[] = [];
  if (!ended) menu.push({ label: t("campaigns.view.menu.edit"), onClick: () => setEditing(true) });
  for (const a of voucherSides) menu.push({ label: t("campaigns.view.menu.codes", { side: t(`campaigns.side.${a}`) }), onClick: () => setCodesSide(a) });
  if (c.phase === "running" || c.phase === "scheduled") menu.push({ label: t("campaigns.view.menu.pause"), onClick: () => setConfirm("pause") });
  if (totalClaims > 0) menu.push({ label: t("campaigns.view.menu.download"), onClick: () => void downloadCsv() });
  if (totalClaims === 0 && c.phase !== "running" && c.phase !== "scheduled") {
    menu.push({ label: t("campaigns.view.menu.delete"), onClick: () => setConfirm("delete"), danger: true });
  }

  return (
    <SuperadminDashboardShell
      active="campaigns"
      heading={c.name}
      headerAction={
        <Link to="/superadmin/campaigns" className={secondaryBtn}>
          {t("campaigns.view.allCampaigns")}
        </Link>
      }
      subheading={t("campaigns.view.subheading", { period: periodText(t, c, lang) })}
    >
      <div className="flex flex-col gap-[16px]">
        {note && <p className="rounded-[12px] border border-[#CDEBD7] bg-[#E7F6EC] p-[12px] text-sm text-[#2F7D4F]">{note}</p>}
        {error && !confirm && <p className="rounded-[12px] border border-red-200 bg-red-50 p-[12px] text-sm text-red-600">{error}</p>}

        {/* Where it stands, the main button and the numbers. */}
        <div className={gradientFrameClass("teal")} data-db="superadmin.campaigns">
          <div className="flex flex-col gap-[14px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <div className="flex flex-wrap items-center justify-between gap-[12px]">
              <div className="flex min-w-0 flex-wrap items-center gap-[10px]">
                <PhasePill phase={c.phase} />
                <p className="text-sm text-[#4B5468]">{statusLine}</p>
              </div>
              <div className="flex flex-wrap gap-[8px]">
                {c.phase === "paused" && (
                  <button type="button" onClick={() => setConfirm("live")} className={primaryBtn}>
                    {t("campaigns.view.resume")}
                  </button>
                )}
                {!ended && (
                  <button type="button" onClick={() => setConfirm("end")} className={secondaryBtn}>
                    {t("campaigns.view.end")}
                  </button>
                )}
                <MoreMenu items={menu} />
              </div>
            </div>
            <div className={`grid grid-cols-2 gap-[10px] ${voucherSides.length && drawSides.length ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
              <Stat
                label={t("campaigns.view.stats.waiting")}
                value={waiting}
                hint={waiting ? t("campaigns.view.stats.reviewThem") : undefined}
                onClick={waiting ? reviewNow : undefined}
              />
              <Stat
                label={t("campaigns.view.stats.given")}
                value={given}
                hint={spent ? t("campaigns.view.stats.spent", { amount: formatRm(spent) }) : undefined}
              />
              {voucherSides.length > 0 && (
                <Stat
                  label={t("campaigns.view.stats.codesLeft")}
                  value={codesLeft}
                  onClick={() => setCodesSide(voucherSides[0]!)}
                  hint={t("campaigns.view.stats.manage")}
                />
              )}
              {drawSides.length > 0 && <Stat label={t("campaigns.view.stats.entries")} value={entries} />}
            </div>
          </div>
        </div>

        {/* What to do next */}
        <div className={gradientFrameClass("teal")}>
          <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <h2 className="text-base font-semibold text-[#141B2E]">{t("campaigns.view.whatNext")}</h2>
            <ul className="mt-[12px] flex flex-col gap-[8px]">
              {tasks.map((task) => (
                <li key={task.key} className={`flex flex-wrap items-center gap-[10px] rounded-[14px] border p-[12px] ${TASK_TONE[task.tone]}`}>
                  <span className="text-base" aria-hidden>
                    {task.icon}
                  </span>
                  <p className="min-w-0 flex-1 text-sm text-[#141B2E]">{task.text}</p>
                  {task.action && (
                    <button
                      type="button"
                      onClick={task.action.onClick}
                      style={task.action.audience ? sideStyle(task.action.audience) : undefined}
                      className={task.action.audience ? btnFor(task.action.audience) : primaryBtn}
                    >
                      {task.action.label}
                    </button>
                  )}
                </li>
              ))}
              {drawSides
                .filter((a) => c.rewards[a].drawnAt && !c.rewards[a].announcedAt)
                .map((a) => (
                  <li key={`winners-${a}`}>
                    <WinnersPanel
                      campaign={c}
                      audience={a}
                      claims={claims}
                      busy={busy}
                      onSwap={(claimId) => runDraw({ action: "swap", claimId })}
                      onAnnounce={() => setDrawConfirm({ audience: a, action: "announce" })}
                    />
                  </li>
                ))}
            </ul>
          </div>
        </div>

        <div id="campaign-people" className="scroll-mt-[96px]">
          <CampaignPeople campaign={c} claims={claims} filter={peopleFilter} onFilter={setPeopleFilter} onUpdate={update} />
        </div>
      </div>

      {confirm && (
        <Modal ariaLabel={t(`campaigns.view.confirm.${confirm}.title`)} onClose={() => busy === null && setConfirm(null)}>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t(`campaigns.view.confirm.${confirm}.title`)}</h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">{t(`campaigns.view.confirm.${confirm}.body`)}</p>
          {error && <p className="mt-[10px] text-sm text-red-500">{error}</p>}
          <div className="mt-[18px] flex flex-col gap-[8px]">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => runStatus(confirm)}
              className={confirm === "end" || confirm === "delete" ? dangerBtn : primaryBtn}
            >
              {busy ? t("campaigns.working") : t(`campaigns.view.confirm.${confirm}.button`)}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirm(null);
                setError(null);
              }}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("superadmin.cancel")}
            </button>
          </div>
        </Modal>
      )}

      {drawConfirm && (
        <Modal
          ariaLabel={drawConfirm.action === "pick" ? t("campaigns.view.pickWinners") : t("campaigns.view.confirmAnnounce")}
          onClose={() => busy === null && setDrawConfirm(null)}
        >
          {drawConfirm.action === "pick" ? (
            <>
              <h2 className="text-lg font-semibold text-[#141B2E]">{t("campaigns.view.pickTitle")}</h2>
              <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">
                {t("campaigns.view.pickBody", {
                  count: Math.min(c.rewards[drawConfirm.audience].winnerCount, c.stats[drawConfirm.audience].claims),
                  entries: c.stats[drawConfirm.audience].claims,
                })}
              </p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold text-[#141B2E]">{t("campaigns.view.announceTitle")}</h2>
              <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">{t("campaigns.view.announceBody")}</p>
            </>
          )}
          <div className="mt-[18px] flex flex-col gap-[8px]">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => runDraw(drawConfirm)}
              style={sideStyle(drawConfirm.audience)}
              className={btnFor(drawConfirm.audience)}
            >
              {busy ? t("campaigns.working") : drawConfirm.action === "pick" ? t("campaigns.view.pickWinners") : t("campaigns.view.confirmAnnounce")}
            </button>
            <button
              type="button"
              onClick={() => setDrawConfirm(null)}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("superadmin.cancel")}
            </button>
          </div>
        </Modal>
      )}

      {codesSide && (
        <Modal ariaLabel={t(`campaigns.view.codesTitle.${codesSide}`)} onClose={() => setCodesSide(null)} large>
          <div style={sideStyle(codesSide)}>
            <div className="flex items-start justify-between gap-[10px]">
              <div>
                <h2 className={`text-lg font-semibold ${codesSide === "jobseeker" ? "text-brand-gold-dark" : "text-brand-teal-dark"}`}>
                  {t(`campaigns.view.codesTitle.${codesSide}`)}
                </h2>
                <p className="mt-[2px] text-sm text-[#4B5468]">
                  {t("campaigns.view.codesSummary", {
                    ready: c.stats[codesSide].codesAvailable,
                    waiting: c.stats[codesSide].pending,
                    given: c.stats[codesSide].approved,
                  })}
                </p>
              </div>
              <button type="button" onClick={() => setCodesSide(null)} className={`${secondaryBtn} h-[32px]`}>
                {t("campaigns.view.done")}
              </button>
            </div>
            {voucherSides.length > 1 && (
              <div className="mt-[12px] flex gap-[6px]">
                {voucherSides.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setCodesSide(a)}
                    aria-pressed={a === codesSide}
                    style={sideStyle(a)}
                    className={`rounded-full border px-[12px] py-[6px] text-xs ${
                      a === codesSide
                        ? a === "jobseeker"
                          ? "border-brand-gold-dark bg-brand-gold-soft text-brand-gold-dark"
                          : "border-brand-teal-dark bg-brand-teal-soft text-brand-teal-dark"
                        : "border-black/[0.1] text-[#4B5468]"
                    }`}
                  >
                    {t(`campaigns.side.${a}`)}
                  </button>
                ))}
              </div>
            )}
            {!ended && (
              <div className="mt-[16px]">
                <p className="mb-[8px] text-sm text-[#141B2E]">{t("campaigns.view.addMoreCodes")}</p>
                <CodeUploader
                  key={codesSide}
                  campaign={c}
                  audience={codesSide}
                  onCampaign={(next) => update(next)}
                  onAdded={() => setCodesReload((n) => n + 1)}
                />
              </div>
            )}
            <div className="mt-[20px]">
              <CodeList key={codesSide} campaign={c} audience={codesSide} onCampaign={(next) => update(next)} reloadKey={codesReload} />
            </div>
          </div>
        </Modal>
      )}
    </SuperadminDashboardShell>
  );
}
