import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon, UploadIcon } from "@/components/landing/icons";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import { client, orpc } from "@/utils/orpc";

// v1's Account Verification (job-seeker/account) on My Profile: the IC
// number, an image or PDF of the IC, and v1's two PDPA consents. Sent for a
// platform admin to review; the number is stored encrypted and only ever
// shown masked. Employers see just an "IC verified" badge once approved.
// Data: jobseeker.verification / jobseeker.submitVerification.

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf";
const TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

const STATUS_CLASS: Record<string, string> = {
  unverified: "bg-[#F1F4F8] text-[#4B5468]",
  pending: "bg-brand-gold-soft text-brand-gold-dark",
  verified: "bg-[#E7F6EC] text-[#2F9E56]",
  rejected: "bg-[#FDECEC] text-[#C0362C]",
};

/** 900101011234 → 900101-01-1234 as they type. */
function formatIc(value: string) {
  const d = value.replace(/\D/g, "").slice(0, 12);
  if (d.length <= 6) return d;
  if (d.length <= 8) return `${d.slice(0, 6)}-${d.slice(6)}`;
  return `${d.slice(0, 6)}-${d.slice(6, 8)}-${d.slice(8)}`;
}

export function IcVerificationCard() {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const query = useQuery({ ...orpc.jobseeker.verification.queryOptions(), meta: { suppressErrorToast: true } });
  const [editing, setEditing] = useState(false);
  const [ic, setIc] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [consent1, setConsent1] = useState(false);
  const [consent2, setConsent2] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const submit = useMutation({
    mutationFn: () =>
      client.jobseeker.submitVerification({
        icNumber: ic,
        document: file!,
        consentIdentityVerification: true,
        consentSecureStorage: true,
      }),
    onSuccess: async () => {
      setEditing(false);
      setIc("");
      setFile(null);
      setConsent1(false);
      setConsent2(false);
      await queryClient.invalidateQueries({ queryKey: orpc.jobseeker.verification.key() });
    },
    onError: (err) => setError(err instanceof Error && err.message ? err.message : t("icVerification.submitError")),
  });

  const data = query.data;
  const status = data?.status ?? "unverified";
  const showForm = status === "unverified" || (editing && (status === "rejected" || status === "pending"));
  const input = inputClass("gold");

  function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (ic.replace(/\D/g, "").length !== 12) return setError(t("icVerification.icInvalid"));
    if (!file) return setError(t("icVerification.fileRequired"));
    if (!consent1 || !consent2) return setError(t("icVerification.consentRequired"));
    submit.mutate();
  }

  return (
    <div id="verification" className={`animate-fade-in-up scroll-mt-[100px] ${gradientFrameClass("gold")}`}>
      <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
        <div className="flex flex-wrap items-start justify-between gap-[10px]">
          <div className="min-w-0">
            <p data-db="icVerification.status" className="text-sm text-[#141B2E]">
              {t("icVerification.title")}
            </p>
            <p className="mt-[2px] text-xs text-[#4B5468]">{t("icVerification.body")}</p>
          </div>
          {data && (
            <span className={`inline-flex items-center gap-[4px] rounded-full px-[10px] py-[3px] text-xs ${STATUS_CLASS[status]}`}>
              {status === "verified" && <CheckIcon className="h-[9px] w-[9px]" />}
              {t(`icVerification.status.${status}`)}
            </span>
          )}
        </div>

        {query.isPending ? (
          <p className="mt-[12px] text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
        ) : query.isError ? (
          <p className="mt-[12px] text-xs text-red-500">{t("icVerification.loadError")}</p>
        ) : (
          <>
            {data?.maskedIc && !showForm && (
              <div className="mt-[12px] flex flex-wrap items-center gap-x-[12px] gap-y-[4px] rounded-[12px] bg-[#F8FAFB] px-[12px] py-[10px] text-xs text-[#4B5468]">
                <span data-db="icVerification.icNumber">
                  {t("icVerification.icLabel")}: <span className="font-mono text-[#141B2E]">{data.maskedIc}</span>
                </span>
                {data.documentUrl && (
                  <a href={data.documentUrl} target="_blank" rel="noreferrer" className="text-brand-gold-dark hover:underline">
                    {t("icVerification.viewDocument")}
                  </a>
                )}
              </div>
            )}
            {status === "pending" && !showForm && (
              <p className="mt-[10px] text-xs text-[#4B5468]">{t("icVerification.pendingMessage")}</p>
            )}
            {status === "verified" && <p className="mt-[10px] text-xs text-[#2F9E56]">{t("icVerification.verifiedMessage")}</p>}
            {status === "rejected" && !showForm && (
              <div className="mt-[10px] rounded-[12px] border border-[#F2C4C4] bg-[#FDF1F1] p-[12px] text-xs text-[#C0362C]">
                <p>{t("icVerification.rejectedMessage")}</p>
                {data?.reason && <p className="mt-[4px] text-[#141B2E]">“{data.reason}”</p>}
              </div>
            )}
            {(status === "rejected" || status === "pending") && !showForm && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="mt-[12px] rounded-full border border-black/[0.1] px-[14px] py-[6px] text-xs text-[#141B2E] hover:bg-black/[0.03]"
              >
                {status === "rejected" ? t("icVerification.resubmit") : t("icVerification.replace")}
              </button>
            )}

            {showForm && (
              <form className="mt-[14px] flex flex-col gap-[12px]" onSubmit={send}>
                <label className="flex flex-col gap-[6px]">
                  <span className="text-xs text-[#4B5468]">{t("icVerification.icLabel")}</span>
                  <input
                    inputMode="numeric"
                    autoComplete="off"
                    value={ic}
                    onChange={(e) => setIc(formatIc(e.target.value))}
                    placeholder="900101-01-1234"
                    className={`${input} font-mono`}
                  />
                </label>
                <div>
                  <span className="text-xs text-[#4B5468]">{t("icVerification.documentLabel")}</span>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = "";
                      if (!f) return;
                      if (!TYPES.includes(f.type)) return setError(t("icVerification.fileType"));
                      if (f.size > MAX_BYTES) return setError(t("icVerification.fileTooLarge"));
                      setError(null);
                      setFile(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="mt-[6px] flex w-full items-center justify-center gap-[8px] rounded-[12px] border border-dashed border-black/[0.15] px-[12px] py-[14px] text-xs text-[#4B5468] hover:bg-black/[0.02]"
                  >
                    <UploadIcon className="h-[14px] w-[14px] text-brand-gold-dark" />
                    {file ? `${file.name} · ${Math.max(1, Math.round(file.size / 1024))} KB` : t("icVerification.documentHint")}
                  </button>
                </div>
                <label className="flex items-start gap-[8px] text-xs leading-[17px] text-[#4B5468]">
                  <input type="checkbox" checked={consent1} onChange={(e) => setConsent1(e.target.checked)} className="mt-[2px]" />
                  {t("icVerification.consent1")}
                </label>
                <label className="flex items-start gap-[8px] text-xs leading-[17px] text-[#4B5468]">
                  <input type="checkbox" checked={consent2} onChange={(e) => setConsent2(e.target.checked)} className="mt-[2px]" />
                  {t("icVerification.consent2")}
                </label>
                {error && <p className="text-xs text-red-500">{error}</p>}
                <div className="flex justify-end gap-[8px]">
                  {status !== "unverified" && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        setError(null);
                      }}
                      className="h-[36px] rounded-full border border-black/[0.1] px-[16px] text-sm text-[#141B2E] hover:bg-black/[0.03]"
                    >
                      {t("icVerification.cancel")}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={submit.isPending}
                    className="h-[36px] rounded-full bg-brand-gold px-[16px] text-sm text-[#141B2E] hover:opacity-90 disabled:opacity-60"
                  >
                    {submit.isPending ? t("icVerification.submitting") : t("icVerification.submit")}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
