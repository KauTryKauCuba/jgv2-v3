import {
  type Campaign,
  type CampaignAudience,
  CODES_PER_UPLOAD_MAX,
  parseVoucherCodes,
  todayInMalaysia,
} from "@jobgiga-app/api/shared/campaigns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DatePicker } from "@/components/form/date-picker";
import { SearchIcon, TrashIcon } from "@/components/landing/icons";
import { inputClass, textareaClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { btnFor, dangerBtn, errorText, formatDayT, Notice, secondaryBtn } from "./campaign-parts";

// The redesign's CampaignCodes: voucher codes for one side of a campaign —
// adding them (the setup's "Voucher codes" step, and "Add codes") and the
// full list ("Manage codes").

/** Paste or upload codes. Reports the updated campaign back. */
export function CodeUploader({
  campaign,
  audience,
  onCampaign,
  onAdded,
}: {
  campaign: Campaign;
  audience: CampaignAudience;
  onCampaign: (next: Campaign) => void;
  onAdded?: () => void;
}) {
  const { t } = useTranslation("common");
  const accent = audience === "jobseeker" ? "gold" : "teal";
  const addMutation = useMutation(orpc.campaigns.addCodes.mutationOptions({ meta: { suppressErrorToast: true } }));
  const [text, setText] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [showExpiry, setShowExpiry] = useState(false);
  const [result, setResult] = useState<{ tone: "success" | "error" | "warn"; message: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const parsed = text.trim() ? parseVoucherCodes(text) : null;
  const adding = addMutation.isPending;

  async function readFile(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setResult({ tone: "error", message: t("campaigns.codes.fileTooLarge") });
      return;
    }
    const content = await file.text();
    setText((current) => (current.trim() ? `${current.trimEnd()}\n${content}` : content));
    setResult(null);
  }

  async function add() {
    setResult(null);
    try {
      const data = await addMutation.mutateAsync({ id: campaign.id, audience, text, expiresOn: expiresOn || null });
      onCampaign(data.campaign);
      const extras = [
        data.skipped ? t("campaigns.codes.skipped", { count: data.skipped }) : "",
        data.invalid ? t("campaigns.codes.invalidLines", { count: data.invalid }) : "",
      ].filter(Boolean);
      setResult({
        tone: data.added ? (extras.length ? "warn" : "success") : "warn",
        message: `${t("campaigns.codes.added", { count: data.added })}${extras.length ? ` ${extras.join("; ")}.` : ""}`,
      });
      setText("");
      setExpiresOn("");
      onAdded?.();
    } catch (err) {
      setResult({ tone: "error", message: errorText(t, err) });
    }
  }

  return (
    <div>
      <textarea
        rows={5}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setResult(null);
        }}
        placeholder={t("campaigns.codes.placeholder")}
        aria-label={t("campaigns.codes.label")}
        className={`${textareaClass(accent)} font-mono text-xs`}
      />
      <div className="mt-[8px] flex flex-wrap items-center gap-x-[14px] gap-y-[6px] text-xs">
        <input
          ref={fileInput}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          className="hidden"
          onChange={(e) => readFile(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className={accent === "gold" ? "text-brand-gold-dark hover:underline" : "text-brand-teal-dark hover:underline"}
        >
          {t("campaigns.codes.uploadCsv")}
        </button>
        {!showExpiry && (
          <button type="button" onClick={() => setShowExpiry(true)} className="text-[#4B5468] hover:underline">
            {t("campaigns.codes.addExpiry")}
          </button>
        )}
        {parsed && (
          <span className="text-[#4B5468]">
            {t("campaigns.codes.found", { count: parsed.codes.length })}
            {parsed.duplicates ? ` · ${t("campaigns.codes.repeated", { count: parsed.duplicates })}` : ""}
            {parsed.invalid ? ` · ${t("campaigns.codes.linesSkipped", { count: parsed.invalid })}` : ""}
          </span>
        )}
      </div>
      {showExpiry && (
        <div className="mt-[10px] max-w-[220px]">
          <label htmlFor={`codes-expiry-${audience}`} className="block text-xs text-[#4B5468]">
            {t("campaigns.codes.expireOn")}
          </label>
          <div className="mt-[4px]">
            <DatePicker id={`codes-expiry-${audience}`} value={expiresOn} onChange={setExpiresOn} min={todayInMalaysia()} accent={accent} />
          </div>
          <p className="mt-[4px] text-xs text-[#9AA3B2]">{t("campaigns.codes.expiryHint")}</p>
        </div>
      )}
      {result && (
        <div className="mt-[10px]">
          <Notice tone={result.tone}>{result.message}</Notice>
        </div>
      )}
      <button type="button" onClick={add} disabled={adding || !parsed?.codes.length} className={`${btnFor(audience)} mt-[12px]`}>
        {adding
          ? t("campaigns.codes.adding")
          : parsed?.codes.length
            ? t("campaigns.codes.addN", { count: parsed.codes.length })
            : t("campaigns.codes.add")}
      </button>
      <p className="mt-[8px] text-xs text-[#9AA3B2]">{t("campaigns.codes.uploadNote", { max: CODES_PER_UPLOAD_MAX.toLocaleString() })}</p>
    </div>
  );
}

type CodeState = "available" | "expired" | "reserved" | "given";
const STATE_PILL: Record<CodeState, string> = {
  available: "bg-[#E7F6EC] text-[#2F7D4F]",
  reserved: "bg-[#FFF3D6] text-[#A67C00]",
  given: "bg-[#F1F4F8] text-[#4B5468]",
  expired: "bg-red-50 text-red-500",
};
const PAGE = 100;

/** Every code for one side, who got it, and removing ones nobody holds. */
export function CodeList({
  campaign,
  audience,
  onCampaign,
  reloadKey,
}: {
  campaign: Campaign;
  audience: CampaignAudience;
  onCampaign: (next: Campaign) => void;
  reloadKey: number;
}) {
  const { t, i18n } = useTranslation("common");
  const queryClient = useQueryClient();
  const accent = audience === "jobseeker" ? "gold" : "teal";
  const stats = campaign.stats[audience];
  const codesQuery = useQuery({
    ...orpc.campaigns.codes.queryOptions({ input: { id: campaign.id, audience } }),
    staleTime: 0,
    meta: { suppressErrorToast: true },
  });
  const removeMutation = useMutation(orpc.campaigns.removeCodes.mutationOptions({ meta: { suppressErrorToast: true } }));
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const codes = codesQuery.data ?? null;

  // New codes were added elsewhere on the page.
  useEffect(() => {
    if (reloadKey > 0) void codesQuery.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  async function remove(codeId: string) {
    setBusyId(codeId);
    setError(null);
    try {
      onCampaign(await removeMutation.mutateAsync({ id: campaign.id, audience, codeId }));
      setConfirmClear(false);
      await queryClient.invalidateQueries({ queryKey: orpc.campaigns.codes.key() });
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusyId(null);
    }
  }

  const term = search.trim().toLowerCase();
  const visible = (codes ?? []).filter((c) => !term || c.code.toLowerCase().includes(term) || c.givenTo?.toLowerCase().includes(term));
  const unused = stats.codesAvailable + stats.codesExpired;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <p className="text-sm text-[#141B2E]">
          {t("campaigns.codes.allCodes")} {codes ? `(${codes.length})` : ""}
        </p>
        <div className="flex flex-wrap items-center gap-[8px]">
          {codes && codes.length > 10 && (
            <div className="flex items-center gap-[6px] rounded-[12px] border border-black/[0.1] px-[10px]">
              <SearchIcon className="h-[12px] w-[12px] text-[#9AA3B2]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("campaigns.codes.find")}
                aria-label={t("campaigns.codes.find")}
                className={`${inputClass(accent).replace("w-full ", "")} h-[32px] w-[160px] border-0 px-0`}
              />
            </div>
          )}
          {unused > 0 && !confirmClear && (
            <button type="button" onClick={() => setConfirmClear(true)} className={`${dangerBtn} h-[32px]`}>
              {t("campaigns.codes.removeUnused")}
            </button>
          )}
        </div>
      </div>
      {confirmClear && (
        <div className="mt-[10px] flex flex-wrap items-center justify-between gap-[10px] rounded-[12px] border border-red-200 bg-red-50 p-[10px]">
          <p className="text-sm text-red-600">{t("campaigns.codes.removeConfirm", { count: unused })}</p>
          <div className="flex gap-[6px]">
            <button type="button" onClick={() => setConfirmClear(false)} className={`${secondaryBtn} h-[32px]`}>
              {t("campaigns.codes.keep")}
            </button>
            <button type="button" disabled={busyId !== null} onClick={() => remove("unused")} className={`${dangerBtn} h-[32px]`}>
              {busyId === "unused" ? t("campaigns.codes.removing") : t("campaigns.codes.remove")}
            </button>
          </div>
        </div>
      )}
      {(error || codesQuery.isError) && <p className="mt-[8px] text-sm text-red-500">{error ?? t("campaigns.codes.loadError")}</p>}
      {!codes ? (
        <p className="mt-[10px] text-sm text-[#9AA3B2]">{t("nav.loading")}</p>
      ) : codes.length === 0 ? (
        <p className="mt-[10px] rounded-[12px] bg-[#F8FAFB] p-[14px] text-sm text-[#9AA3B2]">{t("campaigns.codes.none")}</p>
      ) : visible.length === 0 ? (
        <p className="mt-[10px] text-sm text-[#9AA3B2]">{t("campaigns.codes.noMatch")}</p>
      ) : (
        <ul className="mt-[10px] max-h-[360px] divide-y divide-[#EAEDF2] overflow-y-auto rounded-[12px] border border-[#EAEDF2]">
          {visible.slice(0, shown).map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-[10px] px-[12px] py-[8px]">
              <span className="min-w-0 flex-1 break-all font-mono text-xs text-[#141B2E]">{c.code}</span>
              {c.expiresOn && (
                <span className="text-xs text-[#9AA3B2]">{t("campaigns.codes.expires", { date: formatDayT(t, c.expiresOn, i18n.resolvedLanguage) })}</span>
              )}
              {c.givenTo && <span className="max-w-[180px] truncate text-xs text-[#4B5468]">{c.givenTo}</span>}
              <span className={`rounded-full px-[9px] py-[2px] text-xs ${STATE_PILL[c.state]}`}>{t(`campaigns.codes.state.${c.state}`)}</span>
              {(c.state === "available" || c.state === "expired") && (
                <button
                  type="button"
                  onClick={() => remove(c.id)}
                  disabled={busyId === c.id}
                  aria-label={t("campaigns.codes.removeOne", { code: c.code })}
                  className="flex h-[28px] w-[28px] items-center justify-center rounded-full text-[#9AA3B2] hover:bg-red-50 hover:text-red-500 disabled:opacity-50"
                >
                  <TrashIcon className="h-[13px] w-[13px]" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {visible.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + PAGE)} className={`${secondaryBtn} mt-[10px]`}>
          {t("campaigns.codes.showMore", { count: visible.length - shown })}
        </button>
      )}
    </div>
  );
}
