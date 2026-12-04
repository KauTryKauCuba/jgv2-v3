import {
  type Campaign,
  type CampaignClaimRow,
  type CampaignClaimStatus,
  REJECT_REASON_MAX,
} from "@jobgiga-app/api/shared/campaigns";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SearchIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { dangerBtn, errorText, formatMytDateTimeT, primaryBtn, sideStyle } from "./campaign-parts";

export type PeopleFilter = "waiting" | "everyone";

const STATUS_PILL: Record<CampaignClaimStatus, string> = {
  pending: "bg-[#FFF3D6] text-[#A67C00]",
  selected: "bg-[#EEF2FF] text-[#4F46E5]",
  approved: "bg-[#E7F6EC] text-[#2F7D4F]",
  won: "bg-[#E7F6EC] text-[#2F7D4F]",
  entered: "bg-[#EEF2FF] text-[#4F46E5]",
  not_selected: "bg-[#F1F4F8] text-[#9AA3B2]",
  rejected: "bg-red-50 text-red-500",
};

/** A quick check about the account, worded: "joined:5" → "Joined 5 days ago". */
function checkText(t: TFunction, label: string) {
  if (label.startsWith("joined:")) {
    const days = Number(label.slice(7));
    return days === 0 ? t("campaigns.people.checks.joinedToday") : t("campaigns.people.checks.joined", { count: days });
  }
  return t(`campaigns.people.checks.${label}`);
}

/**
 * The redesign's CampaignPeople: everyone who got (or is waiting for) a
 * reward. Waiting vouchers have big Approve / Reject buttons and an
 * "Approve all" at the top.
 */
export function CampaignPeople({
  campaign,
  claims,
  filter,
  onFilter,
  onUpdate,
}: {
  campaign: Campaign;
  claims: CampaignClaimRow[];
  filter: PeopleFilter;
  onFilter: (f: PeopleFilter) => void;
  onUpdate: (campaign: Campaign, claims: CampaignClaimRow[]) => void;
}) {
  const { t, i18n } = useTranslation("common");
  const queryClient = useQueryClient();
  const reviewMutation = useMutation(orpc.campaigns.review.mutationOptions({ meta: { suppressErrorToast: true } }));
  const [search, setSearch] = useState("");
  const [rejecting, setRejecting] = useState<CampaignClaimRow | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const waiting = claims.filter((c) => c.status === "pending");
  const term = search.trim().toLowerCase();
  const visible = (filter === "waiting" ? waiting : claims).filter(
    (c) => !term || [c.userName, c.userEmail, c.phone, c.companyName, c.code].some((v) => v?.toLowerCase().includes(term)),
  );

  async function review(ids: string[], decision: "approve" | "reject") {
    setBusy(ids.length > 1 ? "all" : (ids[0] ?? null));
    setError(null);
    setNote(null);
    try {
      const data = await reviewMutation.mutateAsync({ id: campaign.id, claimIds: ids, decision, reason: decision === "reject" ? reason : null });
      const fresh = await queryClient.fetchQuery({ ...orpc.campaigns.claims.queryOptions({ input: { id: campaign.id } }), staleTime: 0 });
      onUpdate(data.campaign, fresh);
      setRejecting(null);
      setConfirmAll(false);
      setReason("");
      setNote(decision === "approve" ? t("campaigns.people.approvedNote", { count: data.updated }) : t("campaigns.people.rejectedNote"));
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={gradientFrameClass("teal")}>
      <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
        <div className="flex flex-wrap items-center justify-between gap-[10px]">
          <h2 className="text-base font-semibold text-[#141B2E]">{t("campaigns.people.title")}</h2>
          <div className="flex gap-[6px]">
            {(
              [
                ["waiting", t("campaigns.people.waitingTab", { count: waiting.length })],
                ["everyone", t("campaigns.people.everyoneTab", { count: claims.length })],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onFilter(key)}
                aria-pressed={filter === key}
                className={`rounded-full border px-[12px] py-[6px] text-xs transition-colors ${
                  filter === key
                    ? "border-brand-teal-dark bg-brand-teal-soft text-brand-teal-dark"
                    : "border-black/[0.1] text-[#4B5468] hover:bg-black/[0.03]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {claims.length > 5 && (
          <div className="mt-[12px] flex items-center gap-[8px] rounded-[12px] border border-black/[0.1] px-[12px] focus-within:border-brand-teal-dark">
            <SearchIcon className="h-[13px] w-[13px] shrink-0 text-[#9AA3B2]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("campaigns.people.searchPlaceholder")}
              aria-label={t("campaigns.people.searchLabel")}
              className="h-[38px] w-full bg-transparent text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2]"
            />
          </div>
        )}

        {note && <p className="mt-[12px] rounded-[12px] border border-[#CDEBD7] bg-[#E7F6EC] p-[10px] text-sm text-[#2F7D4F]">{note}</p>}
        {error && !rejecting && !confirmAll && <p className="mt-[12px] text-sm text-red-500">{error}</p>}

        {filter === "waiting" && waiting.length > 1 && !term && (
          <div className="mt-[12px] flex flex-wrap items-center justify-between gap-[10px] rounded-[12px] bg-[#F8FAFB] px-[12px] py-[8px]">
            <p className="text-sm text-[#4B5468]">{t("campaigns.people.peopleWaiting", { count: waiting.length })}</p>
            <button type="button" onClick={() => setConfirmAll(true)} disabled={busy !== null} className={`${primaryBtn} h-[34px]`}>
              {t("campaigns.people.approveAll", { count: waiting.length })}
            </button>
          </div>
        )}

        {claims.length === 0 ? (
          <p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-sm text-[#9AA3B2]">{t("campaigns.people.nobodyYet")}</p>
        ) : visible.length === 0 ? (
          <p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-sm text-[#9AA3B2]">
            {filter === "waiting" && !term ? t("campaigns.people.allCaughtUp") : t("campaigns.people.noMatch")}
          </p>
        ) : (
          <ul className="mt-[12px] flex flex-col gap-[8px]">
            {visible.map((c) => (
              <li
                key={c.id}
                className="flex flex-col gap-[10px] rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px] lg:flex-row lg:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-[6px]">
                    <p className="truncate text-sm text-[#141B2E]">{c.userName || c.userEmail}</p>
                    <span
                      style={sideStyle(c.audience)}
                      className={`rounded-full px-[8px] py-[1px] text-xs ${
                        c.audience === "jobseeker" ? "bg-brand-gold-soft text-brand-gold-dark" : "bg-brand-teal-soft text-brand-teal-dark"
                      }`}
                    >
                      {t(`campaigns.sideOne.${c.audience}`)}
                    </span>
                    <span className={`rounded-full px-[8px] py-[1px] text-xs ${STATUS_PILL[c.status]}`}>
                      {c.status === "selected" ? t("campaigns.people.pickedNotAnnounced") : t(`campaigns.claimStatus.${c.status}`)}
                    </span>
                  </div>
                  <p className="mt-[2px] truncate text-xs text-[#4B5468]">
                    {c.userEmail} · {c.phone}
                    {c.companyName ? ` · ${c.companyName}` : ""}
                  </p>
                  <div className="mt-[6px] flex flex-wrap gap-[6px]">
                    {c.checks.map((check) => (
                      <span
                        key={check.label}
                        className={`rounded-full px-[8px] py-[1px] text-xs ${check.ok ? "bg-[#E7F6EC] text-[#2F7D4F]" : "bg-[#F1F4F8] text-[#9AA3B2]"}`}
                      >
                        {check.ok ? "✓" : "•"} {checkText(t, check.label)}
                      </span>
                    ))}
                  </div>
                  <p className="mt-[6px] text-xs text-[#9AA3B2]">
                    {formatMytDateTimeT(c.createdAt, i18n.resolvedLanguage)}
                    {c.code && c.status === "approved" ? ` · ${t("campaigns.people.code", { code: c.code })}` : ""}
                    {c.reviewedAt && c.status !== "won"
                      ? ` · ${c.status === "rejected" ? t("campaigns.people.rejectedBy", { email: c.reviewedByEmail }) : t("campaigns.people.approvedBy", { email: c.reviewedByEmail })}`
                      : ""}
                    {c.rejectReason ? ` · “${c.rejectReason}”` : ""}
                  </p>
                </div>
                {c.status === "pending" && (
                  <div className="flex shrink-0 gap-[8px]">
                    <button type="button" onClick={() => setRejecting(c)} disabled={busy !== null} className={dangerBtn}>
                      {t("campaigns.people.reject")}
                    </button>
                    <button type="button" onClick={() => review([c.id], "approve")} disabled={busy !== null} className={primaryBtn}>
                      {busy === c.id ? t("campaigns.people.approving") : t("campaigns.people.approve")}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {rejecting && (
        <Modal ariaLabel={t("campaigns.people.rejectLabel")} onClose={() => busy === null && setRejecting(null)}>
          <h2 className="text-lg font-semibold text-[#141B2E]">
            {t("campaigns.people.rejectTitle", { name: rejecting.userName || t("campaigns.people.thisPerson") })}
          </h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">{t("campaigns.people.rejectBody")}</p>
          <label htmlFor="reject-reason" className="mt-[12px] block text-sm text-[#141B2E]">
            {t("campaigns.people.reason")} <span className="text-[#9AA3B2]">{t("campaigns.people.reasonHint")}</span>
          </label>
          <input
            id="reject-reason"
            value={reason}
            maxLength={REJECT_REASON_MAX}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("campaigns.people.reasonPlaceholder")}
            className={`${inputClass("teal")} mt-[6px]`}
          />
          {error && <p className="mt-[10px] text-sm text-red-500">{error}</p>}
          <div className="mt-[18px] flex flex-col gap-[8px]">
            <button type="button" disabled={busy !== null} onClick={() => review([rejecting.id], "reject")} className={dangerBtn}>
              {busy ? t("campaigns.people.rejecting") : t("campaigns.people.reject")}
            </button>
            <button
              type="button"
              onClick={() => setRejecting(null)}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("superadmin.cancel")}
            </button>
          </div>
        </Modal>
      )}

      {confirmAll && (
        <Modal ariaLabel={t("campaigns.people.approveAllLabel")} onClose={() => busy === null && setConfirmAll(false)}>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t("campaigns.people.approveAllTitle", { count: waiting.length })}</h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">{t("campaigns.people.approveAllBody")}</p>
          {error && <p className="mt-[10px] text-sm text-red-500">{error}</p>}
          <div className="mt-[18px] flex flex-col gap-[8px]">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                review(
                  waiting.slice(0, 1000).map((c) => c.id),
                  "approve",
                )
              }
              className={primaryBtn}
            >
              {busy ? t("campaigns.people.approving") : t("campaigns.people.approveAll", { count: waiting.length })}
            </button>
            <button
              type="button"
              onClick={() => setConfirmAll(false)}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("superadmin.cancel")}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
