import {
  CAMPAIGN_AUDIENCES,
  CAMPAIGN_NAME_MAX,
  CAMPAIGN_TERMS_MAX,
  type Campaign,
  type CampaignAudience,
  type CampaignRewardType,
  REWARD_DETAILS_MAX,
  REWARD_TITLE_MAX,
  termsTemplate,
  todayInMalaysia,
} from "@jobgiga-app/api/shared/campaigns";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DatePicker } from "@/components/form/date-picker";
import { Switch } from "@/components/landing/switch";
import { gradientFrameClass, inputClass, textareaClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { CodeUploader } from "./campaign-codes";
import { errorText, formatDayT, Notice, primaryBtn, secondaryBtn, sideStyle } from "./campaign-parts";

// The redesign's CampaignWizard: setting up a campaign, one step at a time —
//   1. Name & dates  2. Who gets what  3. Voucher codes (only if a side uses
//   vouchers)  4. Review & go live.
// The same steps edit a campaign later ("Edit settings"), ending in "Save".
// Every "Next" saves, so a half-finished setup stays as a draft.

type RewardDraft = { enabled: boolean; type: CampaignRewardType; title: string; details: string; valueRm: string; winnerCount: string };
type Draft = {
  name: string;
  needsApproval: boolean;
  startsOn: string;
  endsOn: string;
  terms: string;
  rewards: Record<CampaignAudience, RewardDraft>;
};
type StepKey = "basics" | "rewards" | "codes" | "review";

const blankReward = (): RewardDraft => ({ enabled: true, type: "voucher", title: "", details: "", valueRm: "", winnerCount: "1" });

const toDraft = (c: Campaign | null): Draft =>
  c
    ? {
        name: c.name,
        needsApproval: c.needsApproval,
        startsOn: c.startsOn ?? "",
        endsOn: c.endsOn ?? "",
        terms: c.terms,
        rewards: Object.fromEntries(
          CAMPAIGN_AUDIENCES.map((a) => {
            const r = c.rewards[a];
            return [
              a,
              {
                enabled: r.enabled,
                type: r.type,
                title: r.title,
                details: r.details,
                valueRm: r.valueRm === null ? "" : String(r.valueRm),
                winnerCount: String(r.winnerCount),
              },
            ];
          }),
        ) as Draft["rewards"],
      }
    : { name: "", needsApproval: true, startsOn: "", endsOn: "", terms: termsTemplate(), rewards: { employer: blankReward(), jobseeker: blankReward() } };

const toPayload = (d: Draft) => ({
  ...d,
  startsOn: d.startsOn || null,
  endsOn: d.endsOn || null,
  rewards: Object.fromEntries(
    CAMPAIGN_AUDIENCES.map((a) => {
      const r = d.rewards[a];
      return [a, { ...r, valueRm: r.valueRm.trim() === "" ? null : Number(r.valueRm), winnerCount: Number(r.winnerCount) || 1 }];
    }),
  ),
});

/** The first step that still needs something — where a draft picks up again. */
export function firstOpenStep(c: Campaign): StepKey {
  if (!c.name) return "basics";
  const enabled = CAMPAIGN_AUDIENCES.filter((a) => c.rewards[a].enabled);
  if (enabled.length === 0 || enabled.some((a) => !c.rewards[a].title)) return "rewards";
  if (enabled.some((a) => c.rewards[a].type === "voucher" && c.stats[a].codesAvailable === 0)) return "codes";
  return "review";
}

function MoreOptions({ label, children }: { label?: string; children: React.ReactNode }) {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-sm text-brand-teal-dark hover:underline">
        {open ? "▾" : "▸"} {label ?? t("campaigns.wizard.moreOptions")}
      </button>
      {open && <div className="mt-[12px] flex flex-col gap-[16px]">{children}</div>}
    </div>
  );
}

function ChoiceCard({
  selected,
  disabled,
  title,
  hint,
  accent,
  onClick,
}: {
  selected: boolean;
  disabled?: boolean;
  title: React.ReactNode;
  hint: string;
  accent: "teal" | "gold";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={`rounded-[14px] border p-[12px] text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        selected
          ? accent === "gold"
            ? "border-brand-gold-dark bg-brand-gold-page"
            : "border-brand-teal-dark bg-brand-teal-page"
          : "border-black/[0.1] hover:bg-black/[0.02]"
      }`}
    >
      <span className="text-sm text-[#141B2E]">{title}</span>
      <span className="mt-[2px] block text-xs leading-[17px] text-[#4B5468]">{hint}</span>
    </button>
  );
}

function VerifyBarPreview({ audience, reward }: { audience: CampaignAudience; reward: RewardDraft }) {
  const { t } = useTranslation("common");
  const gold = audience === "jobseeker";
  const title = reward.title.trim() || t(`campaigns.wizard.placeholderTitle.${reward.type}`);
  return (
    <div
      style={sideStyle(audience)}
      className={`flex items-center gap-[10px] rounded-[12px] px-[12px] py-[9px] text-white ${gold ? "bg-brand-gold-dark" : "bg-brand-teal-bar"}`}
    >
      <p className="min-w-0 flex-1 text-sm font-semibold">{t(`campaigns.verifyBar.${reward.type}`, { title })}</p>
      <span className={`shrink-0 rounded-full bg-white px-[12px] py-[5px] text-xs ${gold ? "text-brand-gold-dark" : "text-brand-teal-dark"}`}>
        {t("campaigns.verifyBar.button")}
      </span>
    </div>
  );
}

function RewardCard({
  audience,
  reward,
  locked,
  winnersLocked,
  onChange,
}: {
  audience: CampaignAudience;
  reward: RewardDraft;
  locked: boolean;
  winnersLocked: boolean;
  onChange: (patch: Partial<RewardDraft>) => void;
}) {
  const { t } = useTranslation("common");
  const gold = audience === "jobseeker";
  const accent = gold ? "gold" : "teal";
  const voucher = reward.type === "voucher";
  return (
    <div style={sideStyle(audience)} className={gradientFrameClass(accent)}>
      <div className="flex flex-col gap-[16px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
        <div className="flex items-start justify-between gap-[12px]">
          <div>
            <h2 className={`text-base font-semibold ${gold ? "text-brand-gold-dark" : "text-brand-teal-dark"}`}>{t(`campaigns.side.${audience}`)}</h2>
            <p className="mt-[2px] text-xs text-[#9AA3B2]">{t(`campaigns.wizard.who.${audience}`)}</p>
          </div>
          <Switch
            on={reward.enabled}
            accent={accent}
            label={t(`campaigns.wizard.giveReward.${audience}`)}
            onChange={() => onChange({ enabled: !reward.enabled })}
          />
        </div>

        {!reward.enabled ? (
          <p className="rounded-[12px] bg-[#F8FAFB] p-[12px] text-sm text-[#9AA3B2]">{t(`campaigns.wizard.noReward.${audience}`)}</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-[8px] sm:grid-cols-2">
              <ChoiceCard
                accent={accent}
                selected={voucher}
                disabled={locked && !voucher}
                onClick={() => onChange({ type: "voucher" })}
                title={<>🎟️ {t("campaigns.wizard.voucherCode")}</>}
                hint={t("campaigns.wizard.voucherHint")}
              />
              <ChoiceCard
                accent={accent}
                selected={!voucher}
                disabled={locked && voucher}
                onClick={() => onChange({ type: "draw" })}
                title={<>🎁 {t("campaigns.type.draw")}</>}
                hint={t("campaigns.wizard.drawHint")}
              />
            </div>
            {locked && <p className="-mt-[8px] text-xs text-[#9AA3B2]">{t("campaigns.wizard.typeLocked")}</p>}

            <div>
              <label htmlFor={`${audience}-title`} className="block text-sm text-[#141B2E]">
                {voucher ? t("campaigns.wizard.whatGet") : t("campaigns.wizard.whatPrize")}
              </label>
              <input
                id={`${audience}-title`}
                value={reward.title}
                maxLength={REWARD_TITLE_MAX}
                onChange={(e) => onChange({ title: e.target.value })}
                placeholder={voucher ? t("campaigns.wizard.voucherPlaceholder") : t("campaigns.wizard.prizePlaceholder")}
                className={`${inputClass(accent)} mt-[6px]`}
              />
            </div>

            {!voucher && (
              <div>
                <label htmlFor={`${audience}-winners`} className="block text-sm text-[#141B2E]">
                  {t("campaigns.wizard.howManyWinners")}
                </label>
                <input
                  id={`${audience}-winners`}
                  inputMode="numeric"
                  value={reward.winnerCount}
                  disabled={winnersLocked}
                  onChange={(e) => onChange({ winnerCount: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                  className={`${inputClass(accent).replace("w-full ", "")} mt-[6px] w-[120px] disabled:bg-[#F1F4F8]`}
                />
              </div>
            )}

            <MoreOptions>
              <div>
                <label htmlFor={`${audience}-details`} className="block text-sm text-[#141B2E]">
                  {voucher ? t("campaigns.wizard.howToUse") : t("campaigns.wizard.aboutPrize")}
                </label>
                <textarea
                  id={`${audience}-details`}
                  rows={3}
                  value={reward.details}
                  maxLength={REWARD_DETAILS_MAX}
                  onChange={(e) => onChange({ details: e.target.value })}
                  placeholder={voucher ? t("campaigns.wizard.howToUsePlaceholder") : t("campaigns.wizard.aboutPrizePlaceholder")}
                  className={`${textareaClass(accent)} mt-[6px]`}
                />
              </div>
              {voucher && (
                <div>
                  <label htmlFor={`${audience}-value`} className="block text-sm text-[#141B2E]">
                    {t("campaigns.wizard.value")}
                  </label>
                  <div className="mt-[6px] flex items-center gap-[8px]">
                    <span className="text-sm text-[#4B5468]">RM</span>
                    <input
                      id={`${audience}-value`}
                      inputMode="decimal"
                      value={reward.valueRm}
                      onChange={(e) => onChange({ valueRm: e.target.value.replace(/[^\d.]/g, "") })}
                      placeholder="5"
                      className={`${inputClass(accent).replace("w-full ", "")} w-[120px]`}
                    />
                  </div>
                  <p className="mt-[4px] text-xs text-[#9AA3B2]">{t("campaigns.wizard.onlyYou")}</p>
                </div>
              )}
            </MoreOptions>
          </>
        )}
      </div>
    </div>
  );
}

export function CampaignWizard({
  campaign,
  mode,
  startAt,
  onCampaign,
  onFinish,
  onCancel,
}: {
  campaign: Campaign | null;
  mode: "create" | "edit";
  startAt?: StepKey;
  onCampaign: (c: Campaign) => void;
  onFinish: (c: Campaign) => void;
  onCancel: () => void;
}) {
  const { t, i18n } = useTranslation("common");
  const lang = i18n.resolvedLanguage;
  const opts = { meta: { suppressErrorToast: true } };
  const createMutation = useMutation(orpc.campaigns.create.mutationOptions(opts));
  const updateMutation = useMutation(orpc.campaigns.update.mutationOptions(opts));
  const statusMutation = useMutation(orpc.campaigns.setStatus.mutationOptions(opts));
  const [draft, setDraft] = useState<Draft>(() => toDraft(campaign));
  const [step, setStep] = useState<StepKey>(startAt ?? "basics");
  const [busy, setBusy] = useState<"next" | "live" | "save" | null>(null);
  // A server error, as it came back.
  const [error, setError] = useState<string | null>(null);
  // After a "Next" that wasn't ready: show what's missing, worked out live,
  // so the message goes away as soon as it's fixed.
  const [checking, setChecking] = useState(false);

  const voucherSides = CAMPAIGN_AUDIENCES.filter((a) => draft.rewards[a].enabled && draft.rewards[a].type === "voucher");
  const steps: { key: StepKey; label: string }[] = [
    { key: "basics", label: t("campaigns.wizard.steps.basics") },
    { key: "rewards", label: t("campaigns.wizard.steps.rewards") },
    ...(voucherSides.length ? [{ key: "codes" as const, label: t("campaigns.wizard.steps.codes") }] : []),
    { key: "review", label: mode === "create" ? t("campaigns.wizard.steps.reviewLive") : t("campaigns.wizard.steps.reviewSave") },
  ];
  const index = Math.max(
    0,
    steps.findIndex((s) => s.key === step),
  );
  const current = steps[index]!.key;
  const today = todayInMalaysia();
  const day = (d: string) => formatDayT(t, d, lang);
  const sideWord = (a: CampaignAudience) => t(`campaigns.sideLower.${a}`);
  const setReward = (a: CampaignAudience, patch: Partial<RewardDraft>) =>
    setDraft((d) => ({ ...d, rewards: { ...d.rewards, [a]: { ...d.rewards[a], ...patch } } }));

  /** What stops this step being finished, in plain words. */
  function problem(key: StepKey): string | null {
    if (key === "basics") {
      if (!draft.name.trim()) return t("campaigns.wizard.problems.name");
      if (draft.endsOn && draft.endsOn < today && draft.endsOn !== campaign?.endsOn) return t("campaigns.wizard.problems.endPassed");
      if (draft.startsOn && draft.endsOn && draft.endsOn < draft.startsOn) return t("campaigns.wizard.problems.endBeforeStart");
    }
    if (key === "rewards") {
      const enabled = CAMPAIGN_AUDIENCES.filter((a) => draft.rewards[a].enabled);
      if (enabled.length === 0) return t("campaigns.wizard.problems.noSide");
      for (const a of enabled) {
        const r = draft.rewards[a];
        if (!r.title.trim()) return t("campaigns.wizard.problems.title", { side: sideWord(a) });
        if (r.type === "draw" && !(Number(r.winnerCount) >= 1)) return t("campaigns.wizard.problems.winners", { side: sideWord(a) });
      }
    }
    // Only when setting up: a live campaign that has run out can still be edited.
    if (key === "codes" && campaign && mode === "create") {
      const empty = voucherSides.find((a) => campaign.stats[a].codesAvailable === 0);
      if (empty && campaign.phase !== "finished") return t("campaigns.wizard.problems.codes", { side: sideWord(empty) });
    }
    return null;
  }

  /** Saves everything so far (creating the campaign the first time). */
  async function persist(): Promise<Campaign> {
    let saved = campaign;
    if (!saved) {
      saved = await createMutation.mutateAsync({ name: draft.name });
      // The address becomes the campaign's own, without reloading the page.
      window.history.replaceState(window.history.state, "", `/superadmin/campaigns/${saved.id}`);
    }
    const updated = await updateMutation.mutateAsync({ id: saved.id, campaign: toPayload(draft) });
    onCampaign(updated);
    return updated;
  }

  async function next() {
    setError(null);
    if (problem(current)) return setChecking(true);
    setBusy("next");
    try {
      // The codes step only adds codes (saved as they're added) — nothing else to save.
      if (current !== "codes") await persist();
      setChecking(false);
      setStep(steps[index + 1]!.key);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(null);
    }
  }

  async function finish(goLive: boolean) {
    setError(null);
    const open = steps.find((s) => problem(s.key));
    if (open) {
      setStep(open.key);
      return setChecking(true);
    }
    setBusy(goLive ? "live" : "save");
    try {
      let saved = await persist();
      if (goLive) saved = await statusMutation.mutateAsync({ id: saved.id, action: "live" });
      onFinish(saved);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(null);
    }
  }

  function back() {
    setError(null);
    setChecking(false);
    if (index === 0) onCancel();
    else setStep(steps[index - 1]!.key);
  }

  const claimsFor = (a: CampaignAudience) => campaign?.stats[a].claims ?? 0;
  const enabledSides = CAMPAIGN_AUDIENCES.filter((a) => draft.rewards[a].enabled);
  const startsLater = !!draft.startsOn && draft.startsOn > today;
  const drawn = !!campaign?.rewards.employer.drawnAt || !!campaign?.rewards.jobseeker.drawnAt;

  return (
    <div className="flex flex-col gap-[16px]" data-db="superadmin.campaigns">
      {/* Steps */}
      <ol className="flex flex-wrap items-center gap-x-[8px] gap-y-[8px]">
        {steps.map((s, i) => {
          const done = i < index;
          const here = i === index;
          return (
            <li key={s.key} className="flex items-center gap-[8px]">
              <button
                type="button"
                disabled={i > index || busy !== null}
                onClick={() => {
                  setError(null);
                  setChecking(false);
                  setStep(s.key);
                }}
                className="flex items-center gap-[8px] disabled:cursor-default"
              >
                <span
                  className={`flex h-[26px] w-[26px] items-center justify-center rounded-full text-xs ${
                    here ? "bg-brand-teal-dark text-white" : done ? "bg-brand-teal-soft text-brand-teal-dark" : "bg-[#F1F4F8] text-[#9AA3B2]"
                  }`}
                >
                  {done ? "✓" : i + 1}
                </span>
                <span className={`text-sm ${here ? "text-[#141B2E]" : done ? "text-[#4B5468]" : "text-[#9AA3B2]"}`}>{s.label}</span>
              </button>
              {i < steps.length - 1 && <span className="h-px w-[18px] bg-[#D7DCE4]" />}
            </li>
          );
        })}
      </ol>

      {current === "basics" && (
        <div className={gradientFrameClass("teal")}>
          <div className="flex flex-col gap-[20px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <div>
              <label htmlFor="campaign-name" className="block text-sm font-semibold text-[#141B2E]">
                {t("campaigns.wizard.name")}
              </label>
              <input
                id="campaign-name"
                autoFocus={mode === "create"}
                value={draft.name}
                maxLength={CAMPAIGN_NAME_MAX}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder={t("campaigns.wizard.namePlaceholder")}
                className={`${inputClass("teal")} mt-[8px]`}
              />
              <p className="mt-[6px] text-xs text-[#9AA3B2]">{t("campaigns.wizard.nameHint")}</p>
            </div>

            <div className="rounded-[12px] bg-[#F8FAFB] p-[12px]">
              <p className="text-sm text-[#141B2E]">📱 {t("campaigns.wizard.triggerTitle")}</p>
              <p className="mt-[4px] text-xs leading-[18px] text-[#4B5468]">{t("campaigns.wizard.triggerHint")}</p>
            </div>

            <div>
              <p className="text-sm font-semibold text-[#141B2E]">{t("campaigns.wizard.whenEnd")}</p>
              <div className="mt-[8px] grid grid-cols-1 gap-[8px] sm:grid-cols-2">
                <ChoiceCard
                  accent="teal"
                  selected={!draft.endsOn}
                  disabled={drawn}
                  onClick={() => setDraft({ ...draft, endsOn: "" })}
                  title={t("campaigns.wizard.whenIEnd")}
                  hint={t("campaigns.wizard.whenIEndHint")}
                />
                <ChoiceCard
                  accent="teal"
                  selected={!!draft.endsOn}
                  disabled={drawn}
                  onClick={() => !draft.endsOn && setDraft({ ...draft, endsOn: draft.startsOn > today ? draft.startsOn : today })}
                  title={t("campaigns.wizard.onADate")}
                  hint={t("campaigns.wizard.onADateHint")}
                />
              </div>
              {!!draft.endsOn && (
                <div className="mt-[10px] max-w-[260px]">
                  <DatePicker
                    id="campaign-end"
                    value={draft.endsOn}
                    onChange={(v) => setDraft({ ...draft, endsOn: v })}
                    min={draft.startsOn && draft.startsOn > today ? draft.startsOn : today}
                  />
                  <p className="mt-[4px] text-xs text-[#9AA3B2]">{t("campaigns.wizard.malaysiaTime")}</p>
                </div>
              )}
            </div>

            <MoreOptions label={t("campaigns.wizard.startLater")}>
              <div className="max-w-[260px]">
                <label htmlFor="campaign-start" className="block text-sm text-[#141B2E]">
                  {t("campaigns.wizard.startDate")}
                </label>
                <div className="mt-[6px]">
                  <DatePicker
                    id="campaign-start"
                    value={draft.startsOn}
                    onChange={(v) => setDraft({ ...draft, startsOn: v })}
                    min={today}
                    max={draft.endsOn || undefined}
                  />
                </div>
                <p className="mt-[4px] text-xs text-[#9AA3B2]">
                  {draft.startsOn ? (
                    <>
                      {t("campaigns.wizard.startsBy", { date: day(draft.startsOn) })}{" "}
                      <button type="button" onClick={() => setDraft({ ...draft, startsOn: "" })} className="text-brand-teal-dark hover:underline">
                        {t("campaigns.wizard.startNow")}
                      </button>
                    </>
                  ) : (
                    t("campaigns.wizard.startEmpty")
                  )}
                </p>
              </div>
            </MoreOptions>
          </div>
        </div>
      )}

      {current === "rewards" && (
        <div className="grid grid-cols-1 items-start gap-[16px] xl:grid-cols-2">
          {CAMPAIGN_AUDIENCES.map((a) => (
            <RewardCard
              key={a}
              audience={a}
              reward={draft.rewards[a]}
              locked={claimsFor(a) > 0}
              winnersLocked={!!campaign?.rewards[a].drawnAt}
              onChange={(patch) => setReward(a, patch)}
            />
          ))}
        </div>
      )}

      {current === "codes" && campaign && (
        <div className="flex flex-col gap-[16px]">
          {voucherSides.map((a) => {
            const gold = a === "jobseeker";
            const ready = campaign.stats[a].codesAvailable;
            return (
              <div key={a} style={sideStyle(a)} className={gradientFrameClass(gold ? "gold" : "teal")}>
                <div className="flex flex-col gap-[14px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
                  <div className="flex flex-wrap items-start justify-between gap-[10px]">
                    <div>
                      <h2 className={`text-base font-semibold ${gold ? "text-brand-gold-dark" : "text-brand-teal-dark"}`}>
                        {t(`campaigns.view.codesTitle.${a}`)}
                      </h2>
                      <p className="mt-[2px] text-xs text-[#9AA3B2]">{draft.rewards[a].title}</p>
                    </div>
                    <span
                      className={`rounded-full px-[10px] py-[3px] text-xs ${ready ? "bg-[#E7F6EC] text-[#2F7D4F]" : "bg-[#F1F4F8] text-[#9AA3B2]"}`}
                    >
                      {ready ? `✓ ${t("campaigns.wizard.codesReady", { count: ready })}` : t("campaigns.wizard.noCodesYet")}
                    </span>
                  </div>
                  <p className="text-sm text-[#4B5468]">{t("campaigns.wizard.codesIntro")}</p>
                  <CodeUploader campaign={campaign} audience={a} onCampaign={onCampaign} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {current === "review" && (
        <div className={gradientFrameClass("teal")}>
          <div className="flex flex-col gap-[20px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <div>
              <h2 className="text-base font-semibold text-[#141B2E]">{draft.name}</h2>
              <p className="mt-[2px] text-sm text-[#4B5468]">
                {startsLater ? t("campaigns.wizard.starts", { date: day(draft.startsOn) }) : t("campaigns.wizard.startsOnLive")} ·{" "}
                {draft.endsOn ? t("campaigns.wizard.endsAfter", { date: day(draft.endsOn) }) : t("campaigns.wizard.runsUntil")}
              </p>
            </div>

            <div className="flex flex-col gap-[14px]">
              {CAMPAIGN_AUDIENCES.map((a) => {
                const r = draft.rewards[a];
                return (
                  <div key={a}>
                    <p className="text-sm text-[#141B2E]">
                      <span className="font-semibold">{t(`campaigns.side.${a}`)}:</span>{" "}
                      {!r.enabled
                        ? t("campaigns.wizard.reviewNoReward")
                        : r.type === "voucher"
                          ? `🎟️ ${t("campaigns.wizard.reviewVoucher", { title: r.title, count: campaign?.stats[a].codesAvailable ?? 0 })}`
                          : `🎁 ${t("campaigns.wizard.reviewDraw", { title: r.title, count: Number(r.winnerCount) || 1 })}`}
                    </p>
                    {r.enabled && (
                      <div className="mt-[6px]">
                        <VerifyBarPreview audience={a} reward={r} />
                      </div>
                    )}
                  </div>
                );
              })}
              {enabledSides.length > 0 && <p className="text-xs text-[#9AA3B2]">{t("campaigns.wizard.barNote")}</p>}
            </div>

            <MoreOptions>
              {voucherSides.length > 0 && (
                <div className="flex items-start justify-between gap-[12px]">
                  <div>
                    <p className="text-sm text-[#141B2E]">{t("campaigns.wizard.approval")}</p>
                    <p className="mt-[2px] text-xs leading-[18px] text-[#9AA3B2]">{t("campaigns.wizard.approvalHint")}</p>
                  </div>
                  <Switch
                    on={draft.needsApproval}
                    accent="teal"
                    label={t("campaigns.wizard.approval")}
                    onChange={() => setDraft({ ...draft, needsApproval: !draft.needsApproval })}
                  />
                </div>
              )}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-[8px]">
                  <label htmlFor="campaign-terms" className="text-sm text-[#141B2E]">
                    {t("campaigns.wizard.terms")}
                  </label>
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, terms: termsTemplate() })}
                    className="text-xs text-brand-teal-dark hover:underline"
                  >
                    {t("campaigns.wizard.starterTerms")}
                  </button>
                </div>
                <textarea
                  id="campaign-terms"
                  rows={8}
                  value={draft.terms}
                  maxLength={CAMPAIGN_TERMS_MAX}
                  onChange={(e) => setDraft({ ...draft, terms: e.target.value })}
                  className={`${textareaClass("teal")} mt-[6px] text-xs leading-[18px]`}
                />
                <p className="mt-[4px] text-xs text-[#9AA3B2]">{t("campaigns.wizard.termsHint")}</p>
              </div>
            </MoreOptions>
          </div>
        </div>
      )}

      {(error || (checking && problem(current))) && <Notice tone="error">{error ?? problem(current)}</Notice>}

      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <button type="button" onClick={back} disabled={busy !== null} className={secondaryBtn}>
          {index === 0 ? t("superadmin.cancel") : t("campaigns.wizard.back")}
        </button>
        {current !== "review" ? (
          <button type="button" onClick={next} disabled={busy !== null} className={primaryBtn}>
            {busy === "next" ? t("campaigns.saving") : t("campaigns.wizard.next")}
          </button>
        ) : mode === "create" ? (
          <div className="flex flex-wrap gap-[8px]">
            <button type="button" onClick={() => finish(false)} disabled={busy !== null} className={secondaryBtn}>
              {busy === "save" ? t("campaigns.saving") : t("campaigns.wizard.saveDraft")}
            </button>
            <button type="button" onClick={() => finish(true)} disabled={busy !== null} className={primaryBtn}>
              {busy === "live"
                ? t("campaigns.wizard.goingLive")
                : startsLater
                  ? t("campaigns.wizard.schedule", { date: day(draft.startsOn) })
                  : `🚀 ${t("campaigns.wizard.goLive")}`}
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => finish(false)} disabled={busy !== null} className={primaryBtn}>
            {busy === "save" ? t("campaigns.saving") : t("campaigns.wizard.saveChanges")}
          </button>
        )}
      </div>
    </div>
  );
}
