import { useTranslation } from "react-i18next";
import { type EmployerResponsiveness, responsivenessBadge } from "@/lib/companies/responsiveness";
import { type ApplicationEvent, relativeTimeAgo, statusLabel } from "@/lib/dashboard/pipeline";
import { ApplicationSteps } from "./application-steps";

const HOUR = 60 * 60 * 1000;

/**
 * The redesign's ApplicationTracker: the jobseeker's "where does this
 * stand" view of one application — the four milestones with the date each
 * was reached, then a line that answers the real worry: how long they've
 * been waiting, and whether that's normal for this employer. Past moves
 * open under "View full history".
 */
export function ApplicationTracker({
  status,
  appliedAt,
  events,
  companyName,
  responsiveness,
  now,
}: {
  status: string;
  appliedAt: string;
  events: ApplicationEvent[];
  companyName: string;
  responsiveness: EmployerResponsiveness | null;
  // Passed in (captured once by the page) so render stays pure.
  now: number;
}) {
  const { t, i18n } = useTranslation("common");
  const isClosed = status === "hired" || status === "rejected" || status === "withdrawn";
  const lastUpdate = events.length > 0 ? events[events.length - 1]!.createdAt : appliedAt;

  const badge = responsivenessBadge(responsiveness);
  const waitedHours = (now - new Date(appliedAt).getTime()) / HOUR;
  // "Longer than usual" = over twice their typical reply time, and never
  // before 3 days — a 1-hour median shouldn't flag a 3-hour wait.
  const overdue = status === "applied" && waitedHours > Math.max(72, (responsiveness?.medianHours ?? 72) * 2);
  const wait =
    waitedHours < 24
      ? t("myApplications.tracker.hours", { count: Math.max(1, Math.round(waitedHours)) })
      : t("myApplications.tracker.days", { count: Math.round(waitedHours / 24) });
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";

  return (
    <div className="flex flex-col gap-[10px]">
      <ApplicationSteps status={status} appliedAt={appliedAt} events={events} />

      {!isClosed && (
        <p
          className={`rounded-[10px] px-[10px] py-[7px] text-xs ${
            overdue ? "bg-brand-gold-soft text-brand-gold-dark" : "bg-white text-[#4B5468]"
          }`}
        >
          {status === "applied" ? (
            <>
              {t("myApplications.tracker.waiting", { company: companyName, wait })}
              {badge && ` ${t(`myApplications.tracker.usually.${badge.labelKey}`)}`}
              {overdue && ` ${t("myApplications.tracker.overdue")}`}
            </>
          ) : (
            t("myApplications.tracker.lastUpdate", { when: relativeTimeAgo(t, lastUpdate), status: statusLabel(t, status) })
          )}
        </p>
      )}

      {events.length > 1 && (
        <details className="group">
          <summary className="w-fit cursor-pointer list-none text-xs text-brand-gold-dark hover:underline">
            <span className="group-open:hidden">{t("myApplications.tracker.viewHistory")}</span>
            <span className="hidden group-open:inline">{t("myApplications.tracker.hideHistory")}</span>
          </summary>
          <ol className="mt-[6px] flex flex-col gap-[4px] border-l-2 border-[#EAEDF2] pl-[10px]">
            {events.map((event, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed history list, as in the redesign.
              <li key={i} className="text-xs text-[#4B5468]">
                <span className="text-[#141B2E]">{statusLabel(t, event.toStatus)}</span>
                {" · "}
                {new Date(event.createdAt).toLocaleString(locale, {
                  day: "numeric",
                  month: "short",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
