import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { gradientFrameClass, inputClass, textareaClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { AuthModal } from "../auth-modal";
import { DraftIcon, FileIcon, PencilIcon, UploadIcon, XIcon } from "../icons";
import { SiriOrb } from "../siri-orb";

const ACCEPT = ".pdf,.doc,.docx";
const ACCEPTED_EXTENSIONS = ["pdf", "doc", "docx"];
const MAX_BYTES = 10 * 1024 * 1024;

// From the redesign: the picked file is handed to the onboarding form through
// sessionStorage (as a base64 data URL, which inflates size ~33% — so capped
// well under browser storage quotas), then parsed there after sign-up.
const HANDOFF_MAX_BYTES = 4 * 1024 * 1024;
export const PENDING_RESUME_KEY = "jobgiga:pendingResume";

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The jobseeker hero's resume upload: pick or drop a file, then Continue.
 * The file is checked here (type and size). Continue hands it to the
 * onboarding form (see PENDING_RESUME_KEY) and opens "Get started"; after
 * sign-up the visitor lands on onboarding, where it's parsed — the
 * redesign's flow.
 *
 * `existingResume`: a signed-in jobseeker who already has one on file sees
 * it as an "attached" chip instead, with the redesign's shortcuts — "Write
 * my cover letter" (an inline form, coverLetters.create, then Cover Letters),
 * "Redesign my resume" (Resume Designer) and the "glow-up" that's still
 * coming soon in the redesign too.
 */
export function ResumeUpload({
  existingResume = null,
}: {
  existingResume?: { fileName: string; fileSize: number | null } | null;
}) {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  const createLetter = useMutation({ ...orpc.coverLetters.create.mutationOptions(), meta: { suppressErrorToast: true } });
  const [showCoverLetterForm, setShowCoverLetterForm] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [jobPostingText, setJobPostingText] = useState("");
  const [generateError, setGenerateError] = useState<string | null>(null);
  const generating = createLetter.isPending;

  async function handleGenerate() {
    if (!companyName.trim() || !jobTitle.trim() || !jobPostingText.trim()) {
      setGenerateError(t("coverLetters.fillAll"));
      return;
    }
    setGenerateError(null);
    try {
      await createLetter.mutateAsync({ companyName, jobTitle, jobPostingText });
      navigate({ to: "/jobseeker/cover-letters" });
    } catch (err) {
      setGenerateError(err instanceof Error && err.message ? err.message : t("coverLetters.couldntGenerate"));
    }
  }
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [showSignup, setShowSignup] = useState(false);

  function handleFiles(files: FileList | null) {
    const picked = files?.[0];
    if (!picked) return;

    // Drag and drop skips the input's `accept` filter, so check the type here too.
    const extension = picked.name.split(".").pop()?.toLowerCase() ?? "";
    if (!ACCEPTED_EXTENSIONS.includes(extension)) {
      setError(t("landing.jobseeker.upload.wrongType"));
      setFile(null);
      return;
    }
    if (picked.size > MAX_BYTES) {
      setError(t("landing.jobseeker.upload.tooLarge"));
      setFile(null);
      return;
    }

    setError(null);
    setFile(picked);
  }

  function handleContinue() {
    if (!file) return;
    if (file.size > HANDOFF_MAX_BYTES) {
      setShowSignup(true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        sessionStorage.setItem(
          PENDING_RESUME_KEY,
          JSON.stringify({ name: file.name, type: file.type, dataUrl: reader.result }),
        );
      } catch {
        // Storage full/unavailable — the onboarding page just starts blank.
      }
      setShowSignup(true);
    };
    reader.onerror = () => setShowSignup(true);
    reader.readAsDataURL(file);
  }

  function clear() {
    setFile(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div className={`mx-auto mt-[24px] w-full max-w-[440px] ${gradientFrameClass("gold")}`}>
      <div className="rounded-[19px] bg-white p-[16px] text-left sm:p-[22px]">
        <div>
          <h2 className="text-sm text-[#141B2E]">{t("landing.jobseeker.upload.title")}</h2>
          <p className="mt-[3px] text-xs leading-[19px] text-[#4B5468]">{t("landing.jobseeker.upload.subtitle")}</p>
        </div>

        {existingResume ? (
          <>
            <div className="mt-[16px] flex items-center gap-[10px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[10px]">
              <span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-white text-brand-gold-dark shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                <FileIcon className="h-[17px] w-[17px]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-[#141B2E]">{existingResume.fileName}</p>
                {existingResume.fileSize != null && (
                  <p className="text-xs text-[#9AA3B2]">{formatSize(existingResume.fileSize)}</p>
                )}
              </div>
            </div>

            <div
              className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
                showCoverLetterForm ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
              }`}
            >
              <div className="overflow-hidden">
                <div className="mt-[16px] flex flex-col gap-[12px] border-t border-[#EAEDF2] pt-[16px]">
                  <div>
                    <label className="mb-[6px] block text-xs text-[#4B5468]">{t("coverLetters.companyName")}</label>
                    <input
                      className={inputClass("gold")}
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder={t("coverLetters.companyPlaceholder")}
                    />
                  </div>
                  <div>
                    <label className="mb-[6px] block text-xs text-[#4B5468]">{t("coverLetters.jobTitle")}</label>
                    <input
                      className={inputClass("gold")}
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder={t("coverLetters.jobTitlePlaceholder")}
                    />
                  </div>
                  <div>
                    <label className="mb-[6px] block text-xs text-[#4B5468]">{t("coverLetters.postingText")}</label>
                    <textarea
                      className={`${textareaClass("gold")} min-h-[120px]`}
                      value={jobPostingText}
                      onChange={(e) => setJobPostingText(e.target.value)}
                      placeholder={t("coverLetters.postingPlaceholder")}
                    />
                  </div>
                  {generateError && <p className="text-xs text-red-500">{generateError}</p>}
                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={generating}
                    className="flex h-[38px] items-center justify-center rounded-full bg-brand-gold-dark text-sm text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    {generating ? t("coverLetters.generating") : t("coverLetters.generate")}
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-[10px] flex flex-col gap-[8px]">
              <button
                type="button"
                onClick={() => setShowCoverLetterForm((v) => !v)}
                className="flex h-[42px] items-center justify-center gap-[7px] rounded-[12px] bg-brand-gold text-sm text-[#141B2E] transition-opacity hover:opacity-90"
              >
                <PencilIcon className="h-[14px] w-[14px]" />
                {t("landing.jobseeker.upload.writeCoverLetter")}
              </button>
              <Link
                to="/jobseeker/resume-designer"
                className="flex h-[42px] items-center justify-center gap-[7px] rounded-[12px] border border-black/[0.1] bg-white text-sm text-[#141B2E] transition-colors hover:bg-black/[0.03]"
              >
                <DraftIcon className="h-[14px] w-[14px]" />
                {t("landing.jobseeker.upload.redesignResume")}
              </Link>
              {/* The AI glow-up isn't built yet (not in the redesign either) — shown so jobseekers know it's coming. */}
              <button
                type="button"
                disabled
                aria-disabled
                className="flex h-[42px] cursor-not-allowed items-center justify-center gap-[7px] rounded-[12px] bg-[linear-gradient(45deg,var(--color-brand-teal-dark),var(--color-brand-gold))] text-sm text-white opacity-60"
              >
                <SiriOrb className="h-[14px] w-[14px]" active />
                {t("landing.jobseeker.upload.glowUp")}
                <span className="rounded-full bg-white/90 px-[8px] py-[1px] text-[11px] text-brand-teal-dark">
                  {t("landing.jobseeker.upload.comingSoon")}
                </span>
              </button>
            </div>
          </>
        ) : (
          <>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />

        {file ? (
          <div className="mt-[16px] flex items-center gap-[10px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[10px]">
            <span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-white text-brand-gold-dark shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
              <FileIcon className="h-[17px] w-[17px]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-[#141B2E]">{file.name}</p>
              <p className="text-xs text-[#9AA3B2]">{formatSize(file.size)}</p>
            </div>
            <button
              type="button"
              onClick={clear}
              aria-label={t("landing.jobseeker.upload.remove")}
              className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full text-[#9AA3B2] hover:bg-black/[0.05] hover:text-[#141B2E]"
            >
              <XIcon className="h-[12px] w-[12px]" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-db="action.uploadResume"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleFiles(e.dataTransfer.files);
            }}
            className={`mt-[16px] flex w-full flex-col items-center justify-center gap-[6px] rounded-[14px] border border-dashed px-[16px] py-[22px] text-center transition-colors ${
              dragActive
                ? "border-brand-gold-dark bg-brand-gold-soft"
                : "border-[#D7DCE4] hover:border-brand-gold-dark hover:bg-[#F8FAFB]"
            }`}
          >
            <UploadIcon className="h-[18px] w-[18px] text-brand-gold-dark" />
            <span className="text-xs text-[#141B2E]">{t("landing.jobseeker.upload.dropzone")}</span>
            <span className="text-xs text-[#9AA3B2]">{t("landing.jobseeker.upload.formats")}</span>
          </button>
        )}

        {error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}

        <button
          type="button"
          data-db="action.signUp"
          disabled={!file}
          onClick={handleContinue}
          className="mt-[16px] flex h-[38px] w-full items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t("landing.jobseeker.upload.continue")}
        </button>
          </>
        )}

        {showSignup && (
          <AuthModal
            mode="get-started"
            role="jobseeker"
            onClose={() => setShowSignup(false)}
            onAuthenticated={() => setShowSignup(false)}
          />
        )}
      </div>
    </div>
  );
}
