import type { TFunction } from "i18next";
import type { JobPosting } from "@/data/landing/sample-job-postings";

const rm = (n: number) => n.toLocaleString("en-US");

/**
 * Compact salary for lists, like the redesign's company page:
 * "RM6,000–9,000/month". Null when there are no figures.
 */
export function formatSalaryCompact(
  posting: Pick<JobPosting, "salaryMin" | "salaryMax" | "salaryPeriod">,
  t: TFunction,
): string | null {
  const { salaryMin: min, salaryMax: max, salaryPeriod } = posting;
  const unit = t(`landing.jobs.salaryPeriod.${salaryPeriod}`);
  if (min && max) return t("companies.profile.salary.range", { min: rm(min), max: rm(max), unit });
  if (min) return t("companies.profile.salary.from", { min: rm(min), unit });
  if (max) return t("companies.profile.salary.upTo", { max: rm(max), unit });
  return null;
}
