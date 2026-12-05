import {
  APPLICATION_FORM_DECLARATIONS,
  APPLICATION_FORM_SECTIONS,
  type ApplicationFormData,
} from "@jobgiga-app/api/shared/application-form";
import { useTranslation } from "react-i18next";

// v1's Job Application Form, read-only: what the jobseeker sent
// (application.application_form_data). Shown to the employer on the
// applicant and to the jobseeker after sending. Empty answers are skipped.

type Row = Record<string, string>;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function ApplicationFormAnswers({ data }: { data: ApplicationFormData }) {
  const { t } = useTranslation("common");
  const declarations = APPLICATION_FORM_DECLARATIONS.filter((k) => text(data[k]));

  return (
    <div className="flex flex-col gap-[14px]">
      {APPLICATION_FORM_SECTIONS.map((section) => {
        const value = data[section.key];
        if (value === undefined) return null;
        const title = t(`applicationForm.sections.${section.slug}.title`);
        if (section.kind === "note") {
          if (!text(value)) return null;
          return (
            <div key={section.slug}>
              <p data-db="applicationForm.answers.section" className="text-xs text-[#4B5468]">{title}</p>
              <p className="mt-[4px] text-sm text-[#141B2E]">{text(value)}</p>
            </div>
          );
        }
        if (section.kind === "fields") {
          const rec = (value ?? {}) as Row;
          const filled = section.fields.filter((f) => text(rec[f]));
          if (filled.length === 0) return null;
          return (
            <div key={section.slug}>
              <p data-db="applicationForm.answers.section" className="text-xs text-[#4B5468]">{title}</p>
              <dl className="mt-[6px] grid grid-cols-1 gap-x-[16px] gap-y-[8px] sm:grid-cols-2">
                {filled.map((f) => (
                  <div key={f}>
                    <dt className="text-xs text-[#9AA3B2]">{t(`applicationForm.fields.${section.key}.${f}`)}</dt>
                    <dd className="text-sm text-[#141B2E] [overflow-wrap:anywhere]">{text(rec[f])}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        }
        const rows = (Array.isArray(value) ? value : []) as Row[];
        if (rows.length === 0) return null;
        return (
          <div key={section.slug}>
            <p data-db="applicationForm.answers.section" className="text-xs text-[#4B5468]">{title}</p>
            <div className="mt-[6px] flex flex-col gap-[8px]">
              {rows.map((row, i) => (
                <div key={i} className="rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]">
                  <dl className="grid grid-cols-1 gap-x-[16px] gap-y-[6px] sm:grid-cols-2">
                    {section.fields
                      .filter((f) => text(row[f]))
                      .map((f) => (
                        <div key={f}>
                          <dt className="text-xs text-[#9AA3B2]">{t(`applicationForm.fields.${section.key}.${f}`)}</dt>
                          <dd className="text-sm text-[#141B2E] [overflow-wrap:anywhere]">{text(row[f])}</dd>
                        </div>
                      ))}
                  </dl>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {declarations.length > 0 && (
        <div>
          <p data-db="applicationForm.answers.declarations" className="text-xs text-[#4B5468]">{t("applicationForm.declarationsTitle")}</p>
          <dl className="mt-[6px] flex flex-col gap-[8px]">
            {declarations.map((k) => (
              <div key={k}>
                <dt className="text-xs text-[#9AA3B2]">{t(`applicationForm.declarations.${k}.label`)}</dt>
                <dd className="text-sm text-[#141B2E] [overflow-wrap:anywhere]">{text(data[k])}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
