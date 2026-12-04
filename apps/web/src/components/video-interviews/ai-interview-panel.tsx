import {
  AI_INTERVIEW_DEADLINE_DAYS,
  AI_INTERVIEW_DEFAULT_DEADLINE_DAYS,
  AI_INTERVIEW_QUESTION_COUNT,
  type AiInterviewLevel,
  type EmployerAiInterview,
  type EmployerAiInterviewQuestion,
} from "@jobgiga-app/api/shared/ai-interview";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon, XIcon } from "@/components/landing/icons";
import { orpc } from "@/utils/orpc";
import { AiInterviewComposer } from "./ai-interview-composer";

const LEVEL_STYLE: Record<AiInterviewLevel, string> = {
  strong: "bg-[#E8F7EE] text-[#2F9E56]",
  partial: "bg-brand-gold-soft text-brand-gold-dark",
  weak: "bg-[#FDECEC] text-red-500",
};

function scoreStyle(score: number) {
  if (score >= 4) return "bg-[#E8F7EE] text-[#2F9E56]";
  if (score === 3) return "bg-brand-gold-soft text-brand-gold-dark";
  return "bg-[#FDECEC] text-red-500";
}

const RECOMMENDATION_STYLE: Record<string, string> = {
  interview: "bg-[#E8F7EE] text-[#2F9E56]",
  maybe: "bg-brand-gold-soft text-brand-gold-dark",
  pass: "bg-[#F1F4F8] text-[#4B5468]",
};

// "3 / 5 / 7 days" as the same pill switch used across the app.
function DaysPicker({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  const { t } = useTranslation("common");
  return (
    <div
      role="group"
      aria-label={t("aiInterview.panel.newDeadline")}
      className="flex items-center rounded-full bg-white p-[3px] text-xs ring-1 ring-black/[0.08]"
    >
      {AI_INTERVIEW_DEADLINE_DAYS.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={value === d}
          onClick={() => onChange(d)}
          className={`rounded-full px-[10px] py-[4px] whitespace-nowrap transition-colors ${
            value === d ? "bg-brand-teal-soft text-brand-teal-dark" : "text-[#4B5468] hover:text-[#141B2E]"
          }`}
        >
          {t("aiInterview.composer.days", { count: d })}
        </button>
      ))}
    </div>
  );
}

function QuestionResult({ question, open, onToggle }: { question: EmployerAiInterviewQuestion; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation("common");
  const evaluation = question.evaluation;
  const [showTranscript, setShowTranscript] = useState(false);
  return (
    <div className="rounded-[12px] border border-[#EAEDF2] bg-white" data-testid="ai-question-result">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-[10px] p-[12px] text-left">
        <span
          className={`flex h-[26px] min-w-[34px] shrink-0 items-center justify-center rounded-full px-[8px] text-xs ${
            question.score !== null ? scoreStyle(question.score) : "bg-[#F1F4F8] text-[#9AA3B2]"
          }`}
        >
          {question.score !== null ? `${question.score}/5` : "–"}
        </span>
        <span className="min-w-0 flex-1 text-xs text-[#141B2E]">
          <span className="text-[#9AA3B2]">Q{question.position}</span> {question.question}
        </span>
        <span className="shrink-0 text-xs text-[#9AA3B2]">{open ? t("aiInterview.panel.hide") : t("aiInterview.panel.details")}</span>
      </button>

      {open && (
        <div className="flex flex-col gap-[12px] border-t border-[#EAEDF2] p-[12px]">
          {evaluation && <p className="text-xs leading-[18px] text-[#4B5468]">{evaluation.summary}</p>}

          <div className="grid gap-[12px] sm:grid-cols-2">
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("aiInterview.panel.covered")}</p>
              <ul className="mt-[4px] flex flex-col gap-[4px]">
                {(evaluation?.covered ?? []).length === 0 && (
                  <li className="text-xs text-[#9AA3B2]">{t("aiInterview.panel.nothingCovered")}</li>
                )}
                {(evaluation?.covered ?? []).map((point) => (
                  <li key={point} className="flex items-start gap-[6px] text-xs text-[#141B2E]">
                    <CheckIcon className="mt-[3px] h-[9px] w-[9px] shrink-0 text-[#2F9E56]" />
                    {point}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("aiInterview.panel.notMentioned")}</p>
              <ul className="mt-[4px] flex flex-col gap-[4px]">
                {(evaluation?.missed ?? []).length === 0 && <li className="text-xs text-[#9AA3B2]">{t("aiInterview.panel.nothingMissed")}</li>}
                {(evaluation?.missed ?? []).map((point) => (
                  <li key={point} className="flex items-start gap-[6px] text-xs text-[#4B5468]">
                    <XIcon className="mt-[3px] h-[9px] w-[9px] shrink-0 text-[#9AA3B2]" />
                    {point}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {evaluation?.quote && (
            <p className="border-l-2 border-brand-teal-dark pl-[10px] text-xs leading-[18px] text-[#4B5468] italic">
              &ldquo;{evaluation.quote}&rdquo;
            </p>
          )}

          {question.hasRecording && question.mediaUrl ? (
            question.mediaKind === "video" ? (
              <video
                src={question.mediaUrl}
                controls
                preload="none"
                playsInline
                data-testid="ai-answer-media"
                className="aspect-video w-full max-w-[360px] rounded-[12px] bg-black"
              />
            ) : (
              <audio src={question.mediaUrl} controls preload="none" data-testid="ai-answer-media" className="w-full max-w-[360px]" />
            )
          ) : (
            question.answered && <p className="text-xs text-[#9AA3B2]">{t("aiInterview.panel.recordingDeleted")}</p>
          )}

          {question.transcript !== null && (
            <div>
              <button type="button" onClick={() => setShowTranscript((v) => !v)} className="text-xs text-brand-teal-dark hover:underline">
                {showTranscript ? t("aiInterview.panel.hideTranscript") : t("aiInterview.panel.showTranscript")}
              </button>
              {showTranscript && (
                <p className="mt-[6px] rounded-[10px] bg-[#F8FAFB] p-[10px] text-xs leading-[18px] text-[#4B5468]">
                  {question.transcript.trim() ? question.transcript : t("aiInterview.panel.noSpeech")}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The redesign's AiInterviewPanel, on an applicant's detail screen. For a
 * shortlisted applicant with none sent it offers "Send AI interview"; once
 * sent it tracks progress, and when the answers are scored it shows the
 * report — advice for the employer, never a decision.
 * Data: aiInterview.forApplication / update; the composer drafts and sends.
 */
export function AiInterviewPanel({
  applicationId,
  applicantName,
  jobTitle,
  applicationStatus,
  canManage: canManageProp,
}: {
  applicationId: string;
  applicantName: string;
  jobTitle: string;
  applicationStatus: string;
  canManage: boolean;
}) {
  const { t, i18n } = useTranslation("common");
  const queryClient = useQueryClient();
  const [composerOpen, setComposerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const [extendDays, setExtendDays] = useState<number>(AI_INTERVIEW_DEFAULT_DEADLINE_DAYS);
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";
  // Their first name for the sentences below ("" when there's no name).
  const firstName = applicantName.split(" ")[0] ?? "";
  const nameOr = (fallbackKey: string) => firstName || t(fallbackKey);
  const shortDate = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" });

  const queryOptions = orpc.aiInterview.forApplication.queryOptions({ input: { applicationId } });
  const interviewQuery = useQuery({
    ...queryOptions,
    staleTime: 0,
    meta: { suppressErrorToast: true },
    // While the answers are being analysed, check back until the report is ready.
    refetchInterval: (query) => (query.state.data?.interview?.status === "processing" ? 4000 : false),
  });
  const updateMutation = useMutation({ ...orpc.aiInterview.update.mutationOptions(), meta: { suppressErrorToast: true } });
  const busy = updateMutation.isPending;

  function setInterview(interview: EmployerAiInterview | null) {
    queryClient.setQueryData(queryOptions.queryKey, (old) => (old ? { ...old, interview } : old));
  }

  async function act(action: "cancel" | "extend" | "retry") {
    const interview = interviewQuery.data?.interview;
    if (!interview) return;
    if (action === "cancel" && !window.confirm(t("aiInterview.panel.confirmCancel", { name: nameOr("aiInterview.panel.theApplicant") }))) return;
    setError(null);
    try {
      const result = await updateMutation.mutateAsync({
        id: interview.id,
        action,
        ...(action === "extend" ? { deadlineDays: extendDays } : {}),
      });
      setInterview(result.interview);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("aiInterview.panel.updateError"));
    }
  }

  if (interviewQuery.isPending) return null;
  // A failed first load shows an error with "Try again" — never the empty
  // "Send AI interview" state, which could offer a second interview to
  // someone who already has one.
  if (interviewQuery.isError && !interviewQuery.data) {
    return (
      <div className="rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
        <p className="text-xs text-red-500">{t("aiInterview.panel.loadError")}</p>
        <button type="button" onClick={() => void interviewQuery.refetch()} className="mt-[8px] text-xs text-brand-teal-dark hover:underline">
          {t("aiInterview.panel.tryAgain")}
        </button>
      </div>
    );
  }

  const interview = interviewQuery.data?.interview ?? null;
  const canManage = interviewQuery.data?.canManage ?? canManageProp;
  const status = interviewQuery.data?.applicationStatus ?? applicationStatus;

  const composer = composerOpen && (
    <AiInterviewComposer
      applicationId={applicationId}
      applicantName={applicantName}
      jobTitle={jobTitle}
      onClose={() => setComposerOpen(false)}
      onSent={(sent) => {
        setInterview(sent);
        setComposerOpen(false);
      }}
    />
  );

  const canSend = canManage && status === "shortlisted";

  // Nothing sent yet.
  if (!interview) {
    if (!canSend) return null;
    return (
      <div className="rounded-[14px] border border-[#BFEAEC] bg-[#F2FCFC] p-[14px]" data-testid="ai-interview-panel">
        <p data-db="employer.aiInterview" className="text-xs text-[#141B2E]">{t("aiInterview.panel.title")}</p>
        <p className="mt-[4px] text-xs leading-[18px] text-[#4B5468]">
          {t("aiInterview.panel.pitch", { name: nameOr("aiInterview.panel.thisApplicant") })}
        </p>
        <button
          type="button"
          onClick={() => setComposerOpen(true)}
          className="mt-[10px] flex h-[36px] items-center justify-center rounded-full bg-brand-teal-dark px-[18px] text-xs text-white transition-opacity hover:opacity-90"
        >
          {t("aiInterview.panel.send")}
        </button>
        {composer}
      </div>
    );
  }

  const answeredCount = interview.questions.filter((q) => q.answered).length;
  const report = interview.report;
  const open = interview.status === "invited" || interview.status === "in_progress";
  const statusTone =
    interview.status === "completed"
      ? "bg-[#E8F7EE] text-[#2F9E56]"
      : interview.status === "failed" || interview.status === "expired" || interview.status === "cancelled"
        ? "bg-[#F1F4F8] text-[#4B5468]"
        : "bg-brand-teal-soft text-brand-teal-dark";
  const they = nameOr("aiInterview.panel.they");

  return (
    <div className="rounded-[14px] border border-[#BFEAEC] bg-[#F2FCFC] p-[14px]" data-testid="ai-interview-panel">
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <p data-db="employer.aiInterview" className="text-xs text-[#141B2E]">{t("aiInterview.panel.title")}</p>
        <span className={`rounded-full px-[10px] py-[2px] text-xs ${statusTone}`} data-testid="ai-interview-status">
          {t(`aiInterview.status.${interview.status}`)}
        </span>
      </div>

      {open && (
        <>
          <p className="mt-[6px] text-xs leading-[18px] text-[#4B5468]">
            {t("aiInterview.panel.sentUntil", { sent: shortDate(interview.inviteSentAt), name: they, deadline: shortDate(interview.deadlineAt) })}
            {interview.status === "in_progress"
              ? ` — ${t("aiInterview.panel.answeredSoFar", { answered: answeredCount, total: AI_INTERVIEW_QUESTION_COUNT })}`
              : `. ${t("aiInterview.panel.notStarted")}`}
          </p>
          {canManage && (
            <div className="mt-[10px] flex flex-wrap items-center gap-[8px]">
              <DaysPicker value={extendDays} onChange={setExtendDays} />
              <button
                type="button"
                disabled={busy}
                onClick={() => void act("extend")}
                className="h-[32px] rounded-full border border-black/[0.1] bg-white px-[14px] text-xs text-[#141B2E] hover:bg-black/[0.03] disabled:opacity-40"
              >
                {t("aiInterview.panel.extendBy", { count: extendDays })}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void act("cancel")}
                className="h-[32px] rounded-full px-[10px] text-xs text-red-500 hover:bg-red-50 disabled:opacity-40"
              >
                {t("aiInterview.panel.cancelInterview")}
              </button>
            </div>
          )}
        </>
      )}

      {interview.status === "processing" && (
        <p className="mt-[8px] flex items-center gap-[8px] text-xs text-[#4B5468]">
          <span className="h-[12px] w-[12px] animate-spin rounded-full border-2 border-brand-teal-dark border-t-transparent" />
          {t("aiInterview.panel.processing", { name: they })}
        </p>
      )}

      {interview.status === "failed" && (
        <>
          <p className="mt-[8px] text-xs leading-[18px] text-[#4B5468]" title={interview.failureReason ?? undefined}>
            {interview.failureReason?.includes("transcribe") ? t("aiInterview.panel.failedSpeech") : t("aiInterview.panel.failedAi")}{" "}
            {firstName ? t("aiInterview.panel.answersSafeNamed", { name: firstName }) : t("aiInterview.panel.answersSafe")}
          </p>
          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act("retry")}
              className="mt-[10px] h-[34px] rounded-full bg-brand-teal-dark px-[18px] text-xs text-white hover:opacity-90 disabled:opacity-40"
            >
              {busy ? t("aiInterview.panel.starting") : t("aiInterview.panel.tryAgain")}
            </button>
          )}
        </>
      )}

      {(interview.status === "expired" || interview.status === "cancelled") && (
        <>
          <p className="mt-[8px] text-xs leading-[18px] text-[#4B5468]">
            {interview.status === "expired"
              ? answeredCount > 0
                ? t("aiInterview.panel.expiredAfter", {
                    date: shortDate(interview.deadlineAt),
                    answered: answeredCount,
                    total: AI_INTERVIEW_QUESTION_COUNT,
                  })
                : t("aiInterview.panel.expiredNone", { date: shortDate(interview.deadlineAt) })
              : t("aiInterview.panel.youCancelled")}
          </p>
          {canManage && (
            <div className="mt-[10px] flex flex-wrap items-center gap-[8px]">
              {interview.status === "expired" && (
                <>
                  <DaysPicker value={extendDays} onChange={setExtendDays} />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act("extend")}
                    className="h-[32px] rounded-full bg-brand-teal-dark px-[14px] text-xs text-white hover:opacity-90 disabled:opacity-40"
                  >
                    {t("aiInterview.panel.giveMoreDays", { count: extendDays })}
                  </button>
                </>
              )}
              {canSend && (
                <button
                  type="button"
                  onClick={() => setComposerOpen(true)}
                  className="h-[32px] rounded-full border border-black/[0.1] bg-white px-[14px] text-xs text-[#141B2E] hover:bg-black/[0.03]"
                >
                  {t("aiInterview.panel.sendNew")}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {interview.status === "completed" && report && (
        <div className="mt-[10px] flex flex-col gap-[12px]" data-testid="ai-interview-report">
          <div className="flex flex-wrap items-center gap-[8px]">
            <span className={`rounded-full px-[12px] py-[4px] text-xs ${LEVEL_STYLE[report.level]}`}>{t(`aiInterview.level.${report.level}`)}</span>
            <span className="rounded-full bg-white px-[12px] py-[4px] text-xs text-[#141B2E]">
              {t("aiInterview.panel.average", { score: report.averageScore.toFixed(1) })}
            </span>
            <span className={`rounded-full px-[12px] py-[4px] text-xs ${RECOMMENDATION_STYLE[report.recommendation]}`}>
              {t("aiInterview.panel.aiSuggests", { recommendation: t(`aiInterview.recommendation.${report.recommendation}`) })}
            </span>
          </div>
          <p className="text-xs leading-[18px] text-[#4B5468]">{report.summary}</p>

          {report.gaps.length > 0 && (
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("aiInterview.panel.biggestGaps")}</p>
              <div className="mt-[4px] flex flex-wrap gap-[6px]">
                {report.gaps.map((gap) => (
                  <span key={gap} className="rounded-full bg-white px-[10px] py-[3px] text-xs text-[#4B5468]">
                    {gap}
                  </span>
                ))}
              </div>
            </div>
          )}

          {report.followUps.length > 0 && (
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("aiInterview.panel.worthAsking")}</p>
              <ul className="mt-[4px] flex flex-col gap-[4px]">
                {report.followUps.map((q) => (
                  <li key={q} className="text-xs leading-[18px] text-[#141B2E]">
                    • {q}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col gap-[6px]">
            <p className="text-xs text-[#9AA3B2]">{t("aiInterview.panel.answerByAnswer")}</p>
            {interview.questions.map((q) => (
              <QuestionResult
                key={q.id}
                question={q}
                open={openIds.has(q.id)}
                onToggle={() =>
                  setOpenIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(q.id)) next.delete(q.id);
                    else next.add(q.id);
                    return next;
                  })
                }
              />
            ))}
          </div>

          <p className="text-xs leading-[18px] text-[#9AA3B2]">
            {t("aiInterview.panel.advice", { name: they, model: report.model ?? "AI" })}{" "}
            {interview.recordingsDeleted
              ? t("aiInterview.panel.recordingsDeleted")
              : interview.recordingsExpireAt
                ? t("aiInterview.panel.recordingsDeletedOn", { date: shortDate(interview.recordingsExpireAt) })
                : ""}
          </p>
        </div>
      )}

      {error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
      {composer}
    </div>
  );
}
