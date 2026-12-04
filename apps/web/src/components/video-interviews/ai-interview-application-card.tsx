import type { JobseekerAiInterviewSummary } from "@jobgiga-app/api/shared/ai-interview";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/**
 * The redesign's AI interview card on My Applications
 * (JobseekerApplicationsView): what the employer sent, by when, and the way
 * into the interview room while it's open. Nothing once it was cancelled.
 */
export function AiInterviewApplicationCard({
  summary,
  companyName,
}: {
  summary: JobseekerAiInterviewSummary | null | undefined;
  companyName: string;
}) {
  const { t, i18n } = useTranslation("common");
  if (!summary || summary.status === "cancelled") return null;
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";
  const open = summary.status === "invited" || summary.status === "in_progress";
  return (
    <div
      data-testid="ai-interview-card"
      data-db="jobseeker.aiInterview"
      className="flex flex-col gap-[8px] rounded-[12px] bg-brand-gold-soft p-[12px] sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0">
        <p className="text-xs text-brand-gold-dark">{t("aiInterview.applicationCard.title")}</p>
        <p className="mt-[2px] text-xs text-[#4B5468]">
          {open
            ? t("aiInterview.applicationCard.open", {
                company: companyName,
                date: new Date(summary.deadlineAt).toLocaleDateString(locale, { day: "numeric", month: "short" }),
              })
            : summary.status === "expired"
              ? t("aiInterview.applicationCard.expired")
              : t("aiInterview.applicationCard.finished", { company: companyName })}
        </p>
      </div>
      {open && (
        <Link
          to="/jobseeker/ai-interview/$id"
          params={{ id: summary.id }}
          className="flex h-[34px] shrink-0 items-center justify-center rounded-full bg-brand-gold px-[18px] text-xs text-[#141B2E] hover:opacity-90"
        >
          {summary.status === "in_progress" ? t("aiInterview.applicationCard.continue") : t("aiInterview.applicationCard.start")}
        </Link>
      )}
    </div>
  );
}
