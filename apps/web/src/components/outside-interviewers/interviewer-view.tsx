// An outside interviewer's page (v1 sent them to the panel pages; v3 gives
// them only what they were invited to): each interview they sit on, the
// candidate's profile, and their own 5-point scorecard — the same one the
// team fills in. Nothing else of the company is shown.
import { EVALUATION_CRITERIA, type EvaluationCriterion } from "@jobgiga-app/api/shared/interview-evaluation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApplicantProfileDetails } from "@/components/applicants/applicant-profile-details";
import { Navbar } from "@/components/landing/navbar";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

const RECOMMENDATIONS = ["strong_hire", "hire", "no_hire", "strong_no_hire"] as const;

type Seat = Awaited<ReturnType<typeof orpc.outsideInterviewers.mine.call>>[number];

function Scorecard({ seat }: { seat: Seat }) {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const mine = seat.myScorecard;
  const [scores, setScores] = useState<Partial<Record<EvaluationCriterion, number>>>(mine?.scores ?? {});
  const [recommendation, setRecommendation] = useState<string | null>(mine?.recommendation ?? null);
  const [notes, setNotes] = useState(mine?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const submit = useMutation({
    ...orpc.outsideInterviewers.submitScorecard.mutationOptions(),
    meta: { suppressErrorToast: true },
    onSuccess: async () => {
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: orpc.outsideInterviewers.mine.queryKey() });
    },
    onError: (err) => setError(err.message || t("outsideInterviewers.page.saveError")),
  });
  const complete = EVALUATION_CRITERIA.every((c) => scores[c]) && !!recommendation;

  if (!seat.canEvaluate) {
    return <p className="rounded-[12px] bg-[#F8FAFB] p-[12px] text-xs text-[#4B5468]">{t("outsideInterviewers.page.afterInterview")}</p>;
  }
  return (
    <form
      data-db="outsideInterviewers.scorecard"
      className="flex flex-col gap-[12px]"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setSaved(false);
        if (!complete || !recommendation) {
          setError(t("outsideInterviewers.page.incomplete"));
          return;
        }
        submit.mutate({ interviewId: seat.interviewId, scores: scores as Record<string, number>, recommendation, notes });
      }}
    >
      <p className="text-sm text-[#141B2E]">{t("applicants.evaluation.yours")}</p>
      {EVALUATION_CRITERIA.map((c) => (
        <div key={c} className="flex flex-wrap items-center justify-between gap-[8px]">
          <span className="text-xs text-[#4B5468]">{t(`applicants.evaluation.criteria.${c}`)}</span>
          <div className="flex gap-[4px]" role="radiogroup" aria-label={t(`applicants.evaluation.criteria.${c}`)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={scores[c] === n}
                onClick={() => setScores((s) => ({ ...s, [c]: n }))}
                className={`h-[30px] w-[30px] rounded-full text-xs ${
                  scores[c] === n ? "bg-brand-teal-dark text-white" : "border border-black/[0.1] text-[#4B5468] hover:bg-black/[0.03]"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div>
        <p className="mb-[6px] text-xs text-[#4B5468]">{t("applicants.evaluation.recommendation")}</p>
        <div className="flex flex-wrap gap-[6px]">
          {RECOMMENDATIONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={recommendation === r}
              onClick={() => setRecommendation(r)}
              className={`rounded-full px-[12px] py-[5px] text-xs ${
                recommendation === r ? "bg-brand-teal-dark text-white" : "border border-black/[0.1] text-[#4B5468] hover:bg-black/[0.03]"
              }`}
            >
              {t(`applicants.evaluation.recommendations.${r}`)}
            </button>
          ))}
        </div>
      </div>
      <label className="flex flex-col gap-[6px]">
        <span className="text-xs text-[#4B5468]">{t("applicants.evaluation.notes")}</span>
        <textarea
          rows={3}
          value={notes}
          maxLength={2000}
          placeholder={t("applicants.evaluation.notesPlaceholder")}
          onChange={(e) => setNotes(e.target.value)}
          className={`${inputClass("teal")} h-auto py-[10px]`}
        />
      </label>
      {error && <p className="text-xs text-red-500">{error}</p>}
      {saved && <p className="text-xs text-[#2F9E56]">✓ {t("outsideInterviewers.page.saved")}</p>}
      <button
        type="submit"
        disabled={submit.isPending}
        className="h-[36px] self-end rounded-full bg-brand-teal-dark px-[16px] text-sm text-white hover:opacity-90 disabled:opacity-60"
      >
        {mine ? t("outsideInterviewers.page.update") : t("applicants.evaluation.submit")}
      </button>
    </form>
  );
}

export function InterviewerView() {
  const { t, i18n } = useTranslation("common");
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-MY";
  const query = useQuery({ ...orpc.outsideInterviewers.mine.queryOptions(), meta: { suppressErrorToast: true } });
  const seats = query.data ?? [];

  return (
    <main className="flex min-h-[100svh] flex-col overflow-x-clip bg-brand-teal-page pb-[92px]">
      <Navbar pageRole="employer" onboarding />
      <div className="mx-auto w-full max-w-[900px] px-[16px] pt-[24px]">
        <h1 className="text-2xl text-[#141B2E]">{t("outsideInterviewers.page.heading")}</h1>
        <p className="mt-[4px] text-sm text-[#4B5468]">{t("outsideInterviewers.page.subheading")}</p>
        <div className="mt-[20px] flex flex-col gap-[16px]">
          {query.isPending ? (
            <p className="text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
          ) : query.isError ? (
            <p className="text-xs text-red-500">{query.error.message || t("outsideInterviewers.page.loadError")}</p>
          ) : seats.length === 0 ? (
            <p className="rounded-[14px] bg-white/70 p-[16px] text-xs text-[#4B5468]">{t("outsideInterviewers.page.empty")}</p>
          ) : (
            seats.map((seat) => (
              <div key={seat.interviewId} className={`animate-fade-in-up ${gradientFrameClass("teal")}`}>
                <div className="flex flex-col gap-[16px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
                  <div>
                    <p className="text-xs text-[#9AA3B2]">
                      {seat.companyName} · {seat.jobTitle}
                    </p>
                    <p className="text-lg font-semibold text-[#141B2E]">{seat.profile.fullName}</p>
                    <p data-db="interview.when" className="mt-[2px] text-xs text-[#4B5468]">
                      {t("myApplications.interview.round", {
                        round: seat.interview.round,
                        mode: t(`dashboard.interviewModes.${seat.interview.mode}`),
                      })}{" "}
                      ·{" "}
                      {new Date(seat.interview.scheduledAt).toLocaleString(locale, {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone: "Asia/Kuala_Lumpur",
                      })}
                    </p>
                    {seat.interview.mode === "online" && seat.interview.meetingLink && (
                      <p className="mt-[2px] truncate text-xs text-brand-teal-dark">🔗 {seat.interview.meetingLink}</p>
                    )}
                    {seat.interview.mode === "onsite" && seat.interview.location && (
                      <p className="mt-[2px] text-xs text-[#4B5468]">📍 {seat.interview.location}</p>
                    )}
                    <p className="mt-[2px] text-xs text-[#9AA3B2]">
                      {t("outsideInterviewers.page.panel", { names: seat.interview.interviewers.filter(Boolean).join(", ") })}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-[20px] lg:grid-cols-[1fr_320px]">
                    <div className="flex min-w-0 flex-col gap-[16px]">
                      <ApplicantProfileDetails profile={seat.profile} />
                    </div>
                    <div className="rounded-[14px] border border-[#EAEDF2] p-[14px]">
                      <Scorecard seat={seat} />
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </main>
  );
}
