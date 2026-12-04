import {
  AI_INTERVIEW_MAX_ATTEMPTS,
  AI_INTERVIEW_QUESTION_COUNT,
  AI_INTERVIEW_RETENTION_DAYS,
  type JobseekerAiInterview,
} from "@jobgiga-app/api/shared/ai-interview";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { JobseekerDashboardShell } from "@/components/dashboard/jobseeker-dashboard-shell";
import { CheckIcon } from "@/components/landing/icons";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { recordingToSpeechWav } from "@/lib/speech-wav";
import { orpc } from "@/utils/orpc";
import { AiAnswerRecorder } from "./ai-answer-recorder";

type Step = "intro" | "practice" | "question" | "review";

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className={`animate-fade-in-up ${gradientFrameClass("gold")}`}>
      <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">{children}</div>
    </div>
  );
}

const primaryButton =
  "flex h-[42px] items-center justify-center rounded-full bg-brand-gold px-[22px] text-sm text-[#141B2E] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] px-[18px] text-sm text-[#141B2E] hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-40";

function errorText(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * The redesign's /jobseeker/ai-interview/[id] (AiInterviewRoom): the
 * applicant's side of an AI interview — an intro with consent, a practice
 * question, the five recorded answers, then a review before submitting.
 * Only the person it was sent to can open it (aiInterview.get).
 * v3: each answer also goes up as a 16 kHz WAV made here in the browser,
 * for speech-to-text (no ffmpeg on the server).
 */
export function AiInterviewRoomPage({ interviewId }: { interviewId: string }) {
  const { t } = useTranslation("common");
  const resumeQuery = useQuery(orpc.jobseeker.myResume.queryOptions());
  const interviewQuery = useQuery({
    ...orpc.aiInterview.get.queryOptions({ input: { id: interviewId } }),
    staleTime: 0,
    retry: false,
    meta: { suppressErrorToast: true },
  });
  const data = interviewQuery.data;
  const heading = t("aiInterview.room.heading");
  const subheading = data
    ? `${data.jobTitle || t("aiInterview.room.thisRole")} · ${data.companyName || t("aiInterview.room.theCompany")}`
    : "";
  return (
    <JobseekerDashboardShell active="applications" heading={heading} subheading={subheading} resume={resumeQuery.data ?? null}>
      {interviewQuery.isPending ? (
        <p className="rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
      ) : !data ? (
        <Card>
          <p className="text-sm text-[#141B2E]">{t("aiInterview.room.notFound")}</p>
          <Link to="/jobseeker/applications" className={`${secondaryButton} mt-[14px] w-fit`}>
            {t("aiInterview.room.backToApplications")}
          </Link>
        </Card>
      ) : (
        <AiInterviewRoom initialInterview={data} />
      )}
    </JobseekerDashboardShell>
  );
}

function AiInterviewRoom({ initialInterview }: { initialInterview: JobseekerAiInterview }) {
  const { t, i18n } = useTranslation("common");
  const queryClient = useQueryClient();
  const [interview, setInterviewState] = useState(initialInterview);
  const total = AI_INTERVIEW_QUESTION_COUNT;
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-MY";
  const companyName = interview.companyName || t("aiInterview.room.theCompany");
  const jobTitle = interview.jobTitle || t("aiInterview.room.thisRole");

  const firstUnanswered = initialInterview.questions.findIndex((q) => !q.answered);
  const [step, setStep] = useState<Step>(() => {
    if (!initialInterview.consented) return "intro";
    return firstUnanswered === -1 ? "review" : "question";
  });
  const [index, setIndex] = useState(() => (firstUnanswered === -1 ? 0 : firstUnanswered));
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startMutation = useMutation({ ...orpc.aiInterview.start.mutationOptions(), meta: { suppressErrorToast: true } });
  const answerMutation = useMutation({ ...orpc.aiInterview.saveAnswer.mutationOptions(), meta: { suppressErrorToast: true } });
  const submitMutation = useMutation({ ...orpc.aiInterview.submit.mutationOptions(), meta: { suppressErrorToast: true } });

  function setInterview(next: JobseekerAiInterview) {
    setInterviewState(next);
    queryClient.setQueryData(orpc.aiInterview.get.queryKey({ input: { id: next.id } }), next);
    void queryClient.invalidateQueries({ queryKey: orpc.aiInterview.mySummaries.queryKey() });
  }

  function formatDeadline(iso: string) {
    return new Date(iso).toLocaleDateString(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  // A take counts when an answer is saved — the same rule the server
  // enforces — so a recording that's thrown away (or left behind by moving
  // to another question) never uses one up.
  const takesUsed = (q: JobseekerAiInterview["questions"][number]) => AI_INTERVIEW_MAX_ATTEMPTS - q.attemptsLeft;
  const answeredCount = interview.questions.filter((q) => q.answered).length;
  const question = interview.questions[index];

  async function call(run: () => Promise<JobseekerAiInterview | null>): Promise<JobseekerAiInterview | null> {
    setBusy(true);
    setError(null);
    try {
      const next = await run();
      if (next) setInterview(next);
      return next;
    } catch (err) {
      setError(errorText(err, t("aiInterview.room.genericError")));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function begin() {
    const result = await call(() => startMutation.mutateAsync({ id: interview.id, consent: true }));
    if (result) setStep("practice");
  }

  async function saveAnswer(blob: Blob, isVideo: boolean) {
    if (!question) return;
    const result = await call(async () => {
      const speech = await recordingToSpeechWav(blob);
      if (!speech) throw new Error(t("aiInterview.room.noSound"));
      const type = blob.type.split(";")[0] || (isVideo ? "video/webm" : "audio/webm");
      return answerMutation.mutateAsync({
        id: interview.id,
        questionId: question.id,
        // Named by type: the server (Bun) reads a file's type from its extension.
        media: new File([blob], `answer.${type.endsWith("mp4") ? (isVideo ? "mp4" : "m4a") : type.endsWith("ogg") ? "ogg" : "webm"}`, { type }),
        video: isVideo,
        speech: new File([speech], "answer.wav", { type: "audio/wav" }),
      });
    });
    if (!result) return;
    const next = result.questions.findIndex((q, i) => i > index && !q.answered);
    const anyLeft = result.questions.findIndex((q) => !q.answered);
    if (next !== -1) {
      setIndex(next);
    } else if (anyLeft !== -1) {
      setIndex(anyLeft);
    } else {
      setStep("review");
    }
  }

  async function submit() {
    await call(() => submitMutation.mutateAsync({ id: interview.id }));
  }

  function goToFirstOpen() {
    setError(null);
    const firstOpen = interview.questions.findIndex((q) => !q.answered);
    setIndex(firstOpen === -1 ? 0 : firstOpen);
    setStep(firstOpen === -1 ? "review" : "question");
  }

  // ── Not open (anymore) ──
  if (interview.status === "expired") {
    return (
      <Card>
        <p className="text-sm text-[#141B2E]">{t("aiInterview.room.expired.title")}</p>
        <p className="mt-[6px] text-xs leading-[18px] text-[#4B5468]">
          {t("aiInterview.room.expired.body", { date: formatDeadline(interview.deadlineAt), company: companyName })}
        </p>
        <Link to="/jobseeker/applications" className={`${secondaryButton} mt-[14px] w-fit`}>
          {t("aiInterview.room.backToApplications")}
        </Link>
      </Card>
    );
  }
  if (interview.status === "cancelled") {
    return (
      <Card>
        <p className="text-sm text-[#141B2E]">{t("aiInterview.room.cancelled.title")}</p>
        <p className="mt-[6px] text-xs leading-[18px] text-[#4B5468]">{t("aiInterview.room.cancelled.body", { company: companyName })}</p>
        <Link to="/jobseeker/applications" className={`${secondaryButton} mt-[14px] w-fit`}>
          {t("aiInterview.room.backToApplications")}
        </Link>
      </Card>
    );
  }
  if (interview.status === "processing" || interview.status === "completed" || interview.status === "failed") {
    return (
      <Card>
        <div className="flex items-start gap-[12px]" data-testid="ai-interview-done">
          <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full bg-brand-gold-soft text-brand-gold-dark">
            <CheckIcon className="h-[14px] w-[14px]" />
          </span>
          <div>
            <p className="text-sm text-[#141B2E]">{t("aiInterview.room.done.title")}</p>
            <p className="mt-[6px] text-xs leading-[18px] text-[#4B5468]">{t("aiInterview.room.done.body", { company: companyName })}</p>
            <Link to="/jobseeker/applications" className={`${primaryButton} mt-[14px] w-fit`}>
              {t("aiInterview.room.backToApplications")}
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  // ── Intro and consent ──
  if (step === "intro") {
    return (
      <Card>
        <p className="text-base text-[#141B2E]">{t("aiInterview.room.intro.title", { company: companyName, job: jobTitle })}</p>
        <p className="mt-[4px] text-xs text-[#4B5468]">{t("aiInterview.room.intro.finishBy", { date: formatDeadline(interview.deadlineAt) })}</p>
        <div className="mt-[14px] grid grid-cols-3 gap-[8px]">
          {[
            { value: String(total), label: t("aiInterview.room.intro.tileQuestions") },
            { value: `${interview.answerSeconds}s`, label: t("aiInterview.room.intro.tilePerAnswer") },
            { value: t("aiInterview.room.intro.tileTotalValue"), label: t("aiInterview.room.intro.tileTotal") },
          ].map((tile) => (
            <div key={tile.label} className="rounded-[14px] bg-brand-gold-soft p-[12px]">
              <p className="text-lg text-brand-gold-dark">{tile.value}</p>
              <p className="mt-[2px] text-xs leading-[16px] text-[#4B5468]">{tile.label}</p>
            </div>
          ))}
        </div>
        <ul className="mt-[12px] flex flex-col gap-[6px] text-xs leading-[18px] text-[#4B5468]">
          {[
            t("aiInterview.room.intro.point1"),
            t("aiInterview.room.intro.point2", { max: AI_INTERVIEW_MAX_ATTEMPTS }),
            t("aiInterview.room.intro.point3"),
          ].map((point) => (
            <li key={point} className="flex gap-[8px]">
              <CheckIcon className="mt-[4px] h-[9px] w-[9px] shrink-0 text-brand-gold-dark" />
              {point}
            </li>
          ))}
        </ul>
        <div className="mt-[14px] rounded-[14px] bg-[#FFFBF0] p-[14px] text-xs leading-[18px] text-[#4B5468]">
          <p className="text-[#141B2E]">{t("aiInterview.room.intro.howUsed")}</p>
          <ul className="mt-[6px] flex flex-col gap-[4px]">
            <li>• {t("aiInterview.room.intro.use1", { company: companyName })}</li>
            <li>• {t("aiInterview.room.intro.use2")}</li>
            <li>• {t("aiInterview.room.intro.use3", { company: companyName })}</li>
            <li>• {t("aiInterview.room.intro.use4", { days: AI_INTERVIEW_RETENTION_DAYS })}</li>
            <li>• {t("aiInterview.room.intro.use5")}</li>
          </ul>
        </div>
        <label className="mt-[14px] flex items-start gap-[8px] text-sm text-[#141B2E]">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-[2px] h-[15px] w-[15px] shrink-0 accent-brand-gold-dark"
          />
          {t("aiInterview.room.intro.consent")}
        </label>
        {error && <p className="mt-[10px] text-xs text-red-500">{error}</p>}
        <div className="mt-[14px] flex flex-col gap-[8px] sm:flex-row">
          <button type="button" disabled={!consent || busy} onClick={() => void begin()} className={primaryButton}>
            {busy ? t("aiInterview.room.intro.starting") : t("aiInterview.room.intro.agree")}
          </button>
          <Link to="/jobseeker/applications" className={secondaryButton}>
            {t("aiInterview.room.intro.notNow")}
          </Link>
        </div>
      </Card>
    );
  }

  // ── Practice ──
  if (step === "practice") {
    return (
      <Card>
        <p className="text-xs text-[#9AA3B2]">{t("aiInterview.room.practice.label")}</p>
        <p className="mt-[6px] text-base text-[#141B2E]">{t("aiInterview.room.practice.question")}</p>
        <div className="mt-[14px]">
          <AiAnswerRecorder
            seconds={interview.answerSeconds}
            takesLeft="unlimited"
            onUse={goToFirstOpen}
            useLabel={t("aiInterview.room.practice.looksGood")}
            busy={false}
            error={null}
          />
        </div>
        <button type="button" onClick={goToFirstOpen} className="mt-[12px] text-xs text-brand-gold-dark hover:underline">
          {t("aiInterview.room.practice.skip")}
        </button>
      </Card>
    );
  }

  // ── Review and submit ──
  if (step === "review" || !question) {
    const allAnswered = answeredCount === total;
    return (
      <Card>
        <p data-db="jobseeker.aiInterview" className="text-sm text-[#141B2E]">{t("aiInterview.room.review.title")}</p>
        <p className="mt-[4px] text-xs text-[#4B5468]">
          {allAnswered ? t("aiInterview.room.review.allRecorded") : t("aiInterview.room.review.answerEvery")}
        </p>
        <div className="mt-[12px] flex flex-col gap-[8px]">
          {interview.questions.map((q, i) => {
            const canRerecord = takesUsed(q) < AI_INTERVIEW_MAX_ATTEMPTS;
            return (
              <div key={q.id} className="flex items-center gap-[10px] rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]">
                <span
                  className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-xs ${
                    q.answered ? "bg-brand-gold-dark text-white" : "bg-[#E4E7EC] text-[#4B5468]"
                  }`}
                >
                  {q.answered ? <CheckIcon className="h-[10px] w-[10px]" /> : i + 1}
                </span>
                <p className="min-w-0 flex-1 text-xs text-[#141B2E]">{q.question}</p>
                <button
                  type="button"
                  disabled={busy || (q.answered && !canRerecord)}
                  onClick={() => {
                    setIndex(i);
                    setStep("question");
                  }}
                  className="shrink-0 text-xs text-brand-gold-dark hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline"
                >
                  {q.answered ? t("aiInterview.room.review.recordAgain") : t("aiInterview.room.review.answer")}
                </button>
              </div>
            );
          })}
        </div>
        {error && <p className="mt-[10px] text-xs text-red-500">{error}</p>}
        <div className="mt-[14px] flex flex-col gap-[8px] sm:flex-row">
          <button type="button" disabled={!allAnswered || busy} onClick={() => void submit()} className={primaryButton}>
            {busy ? t("aiInterview.room.review.submitting") : t("aiInterview.room.review.submit")}
          </button>
        </div>
      </Card>
    );
  }

  // ── A question ──
  const left = Math.max(0, AI_INTERVIEW_MAX_ATTEMPTS - takesUsed(question));
  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex items-center gap-[6px]" aria-label={t("aiInterview.room.question.progress", { n: index + 1, total })}>
        {interview.questions.map((q, i) => (
          <span
            key={q.id}
            className={`h-[6px] flex-1 rounded-full ${i === index ? "bg-brand-gold-dark" : q.answered ? "bg-brand-gold" : "bg-[#E4E7EC]"}`}
          />
        ))}
      </div>
      <Card>
        <p className="text-xs text-[#9AA3B2]">{t("aiInterview.room.question.progress", { n: index + 1, total })}</p>
        <p className="mt-[6px] text-base leading-[24px] text-[#141B2E]">{question.question}</p>
        {question.answered && (
          <p className="mt-[8px] rounded-[10px] bg-brand-gold-soft px-[10px] py-[6px] text-xs text-brand-gold-dark">
            {t("aiInterview.room.question.alreadyAnswered")}
          </p>
        )}
        <div className="mt-[14px]">
          <AiAnswerRecorder
            key={`${question.id}-${question.attemptsLeft}`}
            seconds={interview.answerSeconds}
            takesLeft={left}
            onUse={(blob, isVideo) => void saveAnswer(blob, isVideo)}
            useLabel={index === total - 1 ? t("aiInterview.room.question.useAnswer") : t("aiInterview.room.question.useAnswerNext")}
            busy={busy}
            error={error}
          />
        </div>
        <div className="mt-[14px] flex items-center justify-between gap-[10px] border-t border-black/[0.06] pt-[12px]">
          <button
            type="button"
            disabled={busy || index === 0}
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            className="text-xs text-[#4B5468] hover:text-[#141B2E] disabled:cursor-not-allowed disabled:opacity-40"
          >
            ← {t("aiInterview.room.question.previous")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setStep("review")}
            className="text-xs text-brand-gold-dark hover:underline disabled:opacity-40"
          >
            {t("aiInterview.room.question.reviewAll")}
          </button>
        </div>
      </Card>
    </div>
  );
}
