import { APPLICATION_FORM_SECTIONS } from "@jobgiga-app/api/shared/application-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { EmployerDashboardShell } from "@/components/dashboard/employer-dashboard-shell";
import { Switch } from "@/components/landing/switch";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

// v1's hr-manager/forms → "Job Application Form", in the redesign's style:
// one switch to send the form to jobseekers invited to interview (v1's "Send
// to jobseeker"), and a switch per section, each folding open to show its
// fields. Owners and Admins only. v1's Interview Evaluation Form and
// Well-being Test aren't here — v3 keeps the redesign's 5-point scorecard.

export function ApplicationFormSettingsView() {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const settingsOptions = orpc.applicationForm.settings.queryOptions();
  const query = useQuery({ ...settingsOptions, meta: { suppressErrorToast: true } });
  const sections = query.data?.sections ?? [];
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const anyOn = sections.some((s) => s.enabled);

  const patch = (fn: (s: { slug: string; enabled: boolean }) => boolean) =>
    queryClient.setQueryData(settingsOptions.queryKey, (old) =>
      old ? { sections: old.sections.map((s) => ({ ...s, enabled: fn(s) })) } : old,
    );
  const refresh = () => queryClient.invalidateQueries({ queryKey: settingsOptions.queryKey });
  const onError = (err: Error) => {
    setError(err.message || t("applicationForm.settings.saveError"));
    refresh();
  };
  const setSection = useMutation({ ...orpc.applicationForm.setSection.mutationOptions(), meta: { suppressErrorToast: true }, onError });
  const setAll = useMutation({ ...orpc.applicationForm.setAll.mutationOptions(), meta: { suppressErrorToast: true }, onError });

  return (
    <EmployerDashboardShell active="forms" heading={t("applicationForm.settings.heading")} subheading={t("applicationForm.settings.subheading")}>
      <div className={`animate-fade-in-up ${gradientFrameClass("teal")}`}>
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
          <div className="flex items-start justify-between gap-[16px]">
            <div>
              <p data-db="applicationForm.settings" className="text-sm text-[#141B2E]">
                {t("applicationForm.title")}
              </p>
              <p className="mt-[2px] text-xs text-[#4B5468]">{t("applicationForm.settings.sendHint")}</p>
            </div>
            {sections.length > 0 && (
              <div className="flex shrink-0 items-center gap-[8px]">
                <span className="text-xs text-[#4B5468]">{t("applicationForm.settings.send")}</span>
                <Switch
                  on={anyOn}
                  accent="teal"
                  label={t("applicationForm.settings.send")}
                  disabled={setAll.isPending}
                  onChange={() => {
                    setError(null);
                    patch(() => !anyOn);
                    setAll.mutate({ enabled: !anyOn });
                  }}
                />
              </div>
            )}
          </div>
          {error && <p className="mt-[10px] text-xs text-red-500">{error}</p>}

          {query.isPending ? (
            <p className="mt-[14px] text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
          ) : query.isError ? (
            <p className="mt-[14px] text-xs text-red-500">{query.error.message || t("applicationForm.settings.loadError")}</p>
          ) : (
            <div className="mt-[16px] flex flex-col gap-[8px]">
              {sections.map((s) => {
                const def = APPLICATION_FORM_SECTIONS.find((d) => d.slug === s.slug);
                if (!def) return null;
                const isOpen = !!open[s.slug];
                const fields =
                  def.kind === "note"
                    ? [t("applicationForm.healthQuestion")]
                    : def.fields.map((f) => t(`applicationForm.fields.${def.key}.${f}`));
                return (
                  <div key={s.slug} data-db="applicationForm.section" className="rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB]">
                    <div className="flex items-center justify-between gap-[12px] px-[14px] py-[12px]">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpen((o) => ({ ...o, [s.slug]: !o[s.slug] }))}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className={`block text-sm ${s.enabled ? "text-[#141B2E]" : "text-[#9AA3B2]"}`}>
                          {t(`applicationForm.sections.${s.slug}.title`)}
                        </span>
                        <span className="block text-xs text-[#9AA3B2]">
                          {t(`applicationForm.sections.${s.slug}.description`)} · {isOpen ? t("applicationForm.settings.hideFields") : t("applicationForm.settings.showFields")}
                        </span>
                      </button>
                      <Switch
                        on={s.enabled}
                        accent="teal"
                        label={t(`applicationForm.sections.${s.slug}.title`)}
                        disabled={setSection.isPending}
                        onChange={() => {
                          setError(null);
                          patch((x) => (x.slug === s.slug ? !x.enabled : x.enabled));
                          setSection.mutate({ slug: s.slug, enabled: !s.enabled });
                        }}
                      />
                    </div>
                    {isOpen && (
                      <div className="flex flex-wrap gap-[6px] border-t border-[#EAEDF2] px-[14px] py-[10px]">
                        {fields.map((f) => (
                          <span key={f} className="rounded-full bg-white px-[9px] py-[3px] text-xs text-[#4B5468]">
                            {f}
                          </span>
                        ))}
                        {def.kind === "rows" && (
                          <span className="px-[4px] py-[3px] text-xs text-[#9AA3B2]">{t("applicationForm.settings.repeatable")}</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              <p className="mt-[6px] text-xs text-[#9AA3B2]">{t("applicationForm.settings.alwaysAsked")}</p>
            </div>
          )}
        </div>
      </div>
    </EmployerDashboardShell>
  );
}
