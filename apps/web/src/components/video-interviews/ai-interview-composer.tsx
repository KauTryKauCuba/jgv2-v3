import {
  AI_INTERVIEW_ANSWER_SECONDS,
  AI_INTERVIEW_DEADLINE_DAYS,
  AI_INTERVIEW_DEFAULT_ANSWER_SECONDS,
  AI_INTERVIEW_DEFAULT_DEADLINE_DAYS,
  AI_INTERVIEW_MAX_ATTEMPTS,
  AI_INTERVIEW_MAX_KEY_POINT_LENGTH,
  AI_INTERVIEW_MAX_KEY_POINTS,
  AI_INTERVIEW_MAX_QUESTION_LENGTH,
  AI_INTERVIEW_QUESTION_COUNT,
  type AiInterviewDraftQuestion,
  type EmployerAiInterview,
} from "@jobgiga-app/api/shared/ai-interview";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { PlusIcon, XIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { inputClass as formInputClass, textareaClass as formTextareaClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

const inputClass = formInputClass("teal");
const textareaClass = formTextareaClass("teal");

function Segmented<T extends number>({
  label,
  value,
  options,
  format,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  format: (v: T) => string;
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <p className="text-xs text-[#4B5468]">{label}</p>
      <div role="group" aria-label={label} className="mt-[4px] flex w-fit items-center rounded-full bg-[#F1F4F8] p-[3px] text-sm">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={`rounded-full px-[14px] py-[5px] transition-colors ${
              value === option ? "bg-white text-brand-teal-dark shadow-sm" : "text-[#4B5468] hover:text-[#141B2E]"
            }`}
          >
            {format(option)}
          </button>
        ))}
      </div>
    </div>
  );
}

function errorText(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * The redesign's AiInterviewComposer — the employer's "Send AI interview"
 * flow: AI drafts five job-knowledge questions with the key points a good
 * answer covers (aiInterview.draft), the employer edits anything, picks the
 * answer length and deadline, and sends (aiInterview.send). Nothing goes
 * to the applicant until they press Send.
 */
export function AiInterviewComposer({
  applicationId,
  applicantName,
  jobTitle,
  onClose,
  onSent,
}: {
  applicationId: string;
  applicantName: string;
  jobTitle: string;
  onClose: () => void;
  onSent: (interview: EmployerAiInterview | null) => void;
}) {
  const { t } = useTranslation("common");
  const [drafting, setDrafting] = useState(true);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<AiInterviewDraftQuestion[]>([]);
  const [answerSeconds, setAnswerSeconds] = useState<number>(AI_INTERVIEW_DEFAULT_ANSWER_SECONDS);
  const [deadlineDays, setDeadlineDays] = useState<number>(AI_INTERVIEW_DEFAULT_DEADLINE_DAYS);
  const [sendError, setSendError] = useState<string | null>(null);
  const [edited, setEdited] = useState(false);
  const draftMutation = useMutation({ ...orpc.aiInterview.draft.mutationOptions(), meta: { suppressErrorToast: true } });
  const sendMutation = useMutation({ ...orpc.aiInterview.send.mutationOptions(), meta: { suppressErrorToast: true } });
  const sending = sendMutation.isPending;
  const { mutateAsync: draftAsync } = draftMutation;
  const firstName = applicantName.split(" ")[0] || "";

  const draft = useCallback(async () => {
    setDrafting(true);
    setDraftError(null);
    try {
      const result = await draftAsync({ applicationId });
      setQuestions(result.questions);
      setEdited(false);
    } catch (err) {
      setDraftError(errorText(err, t("aiInterview.composer.draftError")));
    } finally {
      setDrafting(false);
    }
  }, [applicationId, draftAsync, t]);

  useEffect(() => {
    // Kick off the first draft as soon as the dialog opens.
    void draft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function update(index: number, patch: Partial<AiInterviewDraftQuestion>) {
    setEdited(true);
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  }

  const problems = questions.map((q) => {
    if (!q.question.trim()) return t("aiInterview.composer.problems.writeQuestion");
    if (q.question.trim().length > AI_INTERVIEW_MAX_QUESTION_LENGTH) {
      return t("aiInterview.composer.problems.tooLong", { max: AI_INTERVIEW_MAX_QUESTION_LENGTH });
    }
    if (q.keyPoints.filter((p) => p.trim()).length === 0) return t("aiInterview.composer.problems.addKeyPoint");
    return null;
  });
  const valid = questions.length === AI_INTERVIEW_QUESTION_COUNT && problems.every((p) => p === null);

  async function send() {
    setSendError(null);
    try {
      const result = await sendMutation.mutateAsync({
        applicationId,
        answerSeconds,
        deadlineDays,
        questions: questions.map((q) => ({
          question: q.question.trim(),
          keyPoints: q.keyPoints.map((p) => p.trim()).filter(Boolean),
        })),
      });
      onSent(result.interview);
    } catch (err) {
      setSendError(errorText(err, t("aiInterview.composer.sendError")));
    }
  }

  return (
    <Modal large ariaLabel={t("aiInterview.composer.ariaLabel")} onClose={sending ? undefined : onClose}>
      <h2 className="text-lg font-semibold text-[#141B2E]">{t("aiInterview.composer.title", { name: applicantName })}</h2>
      <p className="mt-[6px] text-xs leading-[18px] text-[#4B5468]">
        <Trans
          t={t}
          i18nKey="aiInterview.composer.intro"
          values={{ job: jobTitle }}
          components={{ strong: <strong className="font-medium text-[#141B2E]" /> }}
        />
      </p>

      {drafting && (
        <div className="mt-[18px] flex items-center gap-[10px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-sm text-[#4B5468]">
          <span className="h-[14px] w-[14px] animate-spin rounded-full border-2 border-brand-teal-dark border-t-transparent" />
          {t("aiInterview.composer.writing", { job: jobTitle })}
        </div>
      )}

      {!drafting && draftError && (
        <div className="mt-[18px] rounded-[14px] bg-[#FDECEC] p-[14px]">
          <p className="text-xs text-red-500">
            {draftError}
            {questions.length > 0 && ` ${t("aiInterview.composer.questionsKept")}`}
          </p>
          <button
            type="button"
            onClick={() => void draft()}
            className="mt-[10px] flex h-[34px] items-center justify-center rounded-full bg-brand-teal-dark px-[18px] text-xs text-white hover:opacity-90"
          >
            {t("aiInterview.composer.tryAgain")}
          </button>
        </div>
      )}

      {/* A failed redraft keeps the questions (and any edits) on screen. */}
      {!drafting && questions.length > 0 && (
        <>
          <div className="mt-[16px] flex flex-col gap-[14px]">
            {questions.map((q, i) => (
              <div key={i} className="rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
                <label htmlFor={`aiq-${i}`} className="text-xs text-[#4B5468]">
                  {t("aiInterview.composer.questionLabel", { n: i + 1 })}
                </label>
                <textarea
                  data-db="aiInterview.question"
                  id={`aiq-${i}`}
                  value={q.question}
                  onChange={(e) => update(i, { question: e.target.value })}
                  rows={2}
                  maxLength={AI_INTERVIEW_MAX_QUESTION_LENGTH + 40}
                  className={`${textareaClass} mt-[4px] bg-white`}
                />
                <p className="mt-[10px] text-xs text-[#4B5468]">{t("aiInterview.composer.goodAnswerCovers")}</p>
                <div className="mt-[4px] flex flex-col gap-[6px]">
                  {q.keyPoints.map((point, p) => (
                    <div key={p} className="flex items-center gap-[6px]">
                      <input
                        data-db="aiInterview.keyPoints"
                        type="text"
                        value={point}
                        aria-label={t("aiInterview.composer.keyPointLabel", { n: i + 1, p: p + 1 })}
                        maxLength={AI_INTERVIEW_MAX_KEY_POINT_LENGTH}
                        onChange={(e) => update(i, { keyPoints: q.keyPoints.map((k, ki) => (ki === p ? e.target.value : k)) })}
                        className={`${inputClass} bg-white`}
                      />
                      <button
                        type="button"
                        aria-label={t("aiInterview.composer.removeKeyPoint", { n: i + 1, p: p + 1 })}
                        onClick={() => update(i, { keyPoints: q.keyPoints.filter((_, ki) => ki !== p) })}
                        className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full text-[#9AA3B2] hover:bg-black/[0.06] hover:text-[#141B2E]"
                      >
                        <XIcon className="h-[10px] w-[10px]" />
                      </button>
                    </div>
                  ))}
                  {q.keyPoints.length < AI_INTERVIEW_MAX_KEY_POINTS && (
                    <button
                      type="button"
                      onClick={() => update(i, { keyPoints: [...q.keyPoints, ""] })}
                      className="flex w-fit items-center gap-[4px] rounded-full border border-dashed border-black/[0.15] py-[5px] pr-[10px] pl-[12px] text-xs text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark"
                    >
                      {t("aiInterview.composer.addKeyPoint")}
                      <PlusIcon className="h-[8px] w-[8px]" />
                    </button>
                  )}
                </div>
                {problems[i] && <p className="mt-[8px] text-xs text-red-500">{problems[i]}</p>}
              </div>
            ))}
          </div>

          <button
            type="button"
            data-db="aiInterview.draft"
            onClick={() => {
              if (!edited || window.confirm(t("aiInterview.composer.confirmRedraft"))) void draft();
            }}
            className="mt-[10px] text-xs text-brand-teal-dark hover:underline"
          >
            {t("aiInterview.composer.redraft")}
          </button>

          <div data-db="aiInterview.settings" className="mt-[16px] flex flex-wrap gap-x-[28px] gap-y-[12px] border-t border-black/[0.06] pt-[14px]">
            <Segmented
              label={t("aiInterview.composer.timePerAnswer")}
              value={answerSeconds}
              options={AI_INTERVIEW_ANSWER_SECONDS}
              format={(v) => t("aiInterview.composer.seconds", { count: v })}
              onChange={setAnswerSeconds}
            />
            <Segmented
              label={t("aiInterview.composer.finishWithin")}
              value={deadlineDays}
              options={AI_INTERVIEW_DEADLINE_DAYS}
              format={(v) => t("aiInterview.composer.days", { count: v })}
              onChange={setDeadlineDays}
            />
          </div>
          <p className="mt-[10px] text-xs leading-[18px] text-[#9AA3B2]">
            {t("aiInterview.composer.fineprint", { name: applicantName, max: AI_INTERVIEW_MAX_ATTEMPTS })}
          </p>

          {sendError && <p className="mt-[10px] text-xs text-red-500">{sendError}</p>}
          <div className="mt-[14px] flex flex-col gap-[8px] sm:flex-row">
            <button
              type="button"
              disabled={!valid || sending}
              onClick={() => void send()}
              data-db="aiInterview.send"
              className="flex h-[42px] items-center justify-center rounded-full bg-brand-teal-dark px-[22px] text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {sending
                ? t("aiInterview.composer.sending")
                : firstName
                  ? t("aiInterview.composer.sendTo", { name: firstName })
                  : t("aiInterview.composer.sendToApplicant")}
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={onClose}
              className="flex h-[42px] items-center justify-center rounded-full border border-black/[0.1] px-[22px] text-sm text-[#141B2E] hover:bg-black/[0.03] disabled:opacity-40"
            >
              {t("aiInterview.composer.cancel")}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
