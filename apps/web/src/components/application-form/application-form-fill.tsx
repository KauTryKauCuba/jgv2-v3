import {
  APPLICATION_FORM_DECLARATIONS,
  APPLICATION_FORM_MAX_LENGTH,
  APPLICATION_FORM_MAX_ROWS,
  APPLICATION_FORM_SECTIONS,
  type FormSectionDef,
} from "@jobgiga-app/api/shared/application-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "@/components/landing/modal";
import { inputClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { ApplicationFormAnswers } from "./application-form-answers";

// v1's Job Application Form for the jobseeker (components/application-form.tsx),
// in the redesign's style: the sections the company asks for, each one
// folding open, rows they can add more of, then v1's closing questions and
// declaration. Sent once (applicationForm.submit); afterwards it shows what
// they sent. Starts from what their profile already says, as v1 did.

type Row = Record<string, string>;
type FormState = Record<string, unknown>;

const DATE_FIELDS = new Set(["dateOfBirth", "earliestAvailableDate", "confirmDate"]);

function emptyRow(fields: readonly string[]): Row {
  return Object.fromEntries(fields.map((f) => [f, ""]));
}

function initialState(sections: readonly FormSectionDef[], prefill: Record<string, string>): FormState {
  const state: FormState = {};
  for (const s of sections) {
    if (s.kind === "note") state[s.key] = "";
    else if (s.kind === "fields") state[s.key] = { ...emptyRow(s.fields), ...pick(prefill, s.fields) };
    else state[s.key] = [emptyRow(s.fields)];
  }
  for (const k of APPLICATION_FORM_DECLARATIONS) state[k] = "";
  state.confirmName = prefill.fullName ?? "";
  state.confirmDate = new Date().toISOString().slice(0, 10);
  return state;
}

function pick(src: Record<string, string>, fields: readonly string[]): Row {
  return Object.fromEntries(fields.filter((f) => src[f]).map((f) => [f, src[f]!]));
}

export function ApplicationFormFill({ applicationId, onClose }: { applicationId: string; onClose: () => void }) {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const query = useQuery({
    ...orpc.applicationForm.mine.queryOptions({ input: { applicationId } }),
    meta: { suppressErrorToast: true },
  });
  const sections = APPLICATION_FORM_SECTIONS.filter((s) => query.data?.sections.includes(s.slug));
  const [state, setState] = useState<FormState | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({ "personal-information": true });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (query.data && !query.data.submitted && !state) setState(initialState(sections, query.data.prefill));
  }, [query.data, state, sections]);

  const submit = useMutation({
    ...orpc.applicationForm.submit.mutationOptions(),
    meta: { suppressErrorToast: true },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.application.myApplications.queryKey() });
      await queryClient.invalidateQueries({ queryKey: orpc.applicationForm.mine.queryKey({ input: { applicationId } }) });
    },
    onError: (err) => setError(err.message || t("applicationForm.fill.sendError")),
  });

  const input = inputClass("gold");
  const set = (key: string, value: unknown) => setState((s) => (s ? { ...s, [key]: value } : s));

  function field(label: string, value: string, onChange: (v: string) => void, name: string, placeholder?: string) {
    return (
      <label className="flex flex-col gap-[6px]">
        <span className="text-xs text-[#4B5468]">{label}</span>
        <input
          type={DATE_FIELDS.has(name) ? "date" : "text"}
          value={value}
          maxLength={APPLICATION_FORM_MAX_LENGTH}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={input}
        />
      </label>
    );
  }

  function renderSection(s: FormSectionDef) {
    if (!state) return null;
    if (s.kind === "note") {
      return field(t("applicationForm.healthQuestion"), (state[s.key] as string) ?? "", (v) => set(s.key, v), s.key, t("applicationForm.healthPlaceholder"));
    }
    if (s.kind === "fields") {
      const rec = state[s.key] as Row;
      return (
        <div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2">
          {s.fields.map((f) => (
            <div key={f}>
              {field(t(`applicationForm.fields.${s.key}.${f}`), rec[f] ?? "", (v) => set(s.key, { ...rec, [f]: v }), f)}
            </div>
          ))}
        </div>
      );
    }
    const rows = state[s.key] as Row[];
    return (
      <div className="flex flex-col gap-[10px]">
        {rows.map((row, i) => (
          <div key={i} className="rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]">
            <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-2">
              {s.fields.map((f) => (
                <div key={f}>
                  {field(
                    t(`applicationForm.fields.${s.key}.${f}`),
                    row[f] ?? "",
                    (v) => set(s.key, rows.map((r, j) => (j === i ? { ...r, [f]: v } : r))),
                    f,
                  )}
                </div>
              ))}
            </div>
            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => set(s.key, rows.filter((_, j) => j !== i))}
                className="mt-[8px] text-xs text-red-500 hover:underline"
              >
                {t("applicationForm.fill.removeRow")}
              </button>
            )}
          </div>
        ))}
        {rows.length < APPLICATION_FORM_MAX_ROWS && (
          <button
            type="button"
            onClick={() => set(s.key, [...rows, emptyRow(s.fields)])}
            className="self-start rounded-full border border-black/[0.1] px-[12px] py-[5px] text-xs text-brand-gold-dark hover:bg-black/[0.03]"
          >
            + {t("applicationForm.fill.addRow")}
          </button>
        )}
      </div>
    );
  }

  return (
    <Modal onClose={onClose} ariaLabel={t("applicationForm.title")} large>
      <div className="flex items-start justify-between gap-[12px]">
        <div>
          <p className="text-lg font-semibold text-[#141B2E]">{t("applicationForm.title")}</p>
          {query.data && (
            <p className="text-xs text-[#4B5468]">
              {query.data.jobTitle} · {query.data.companyName}
            </p>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label={t("common.close")} className="text-lg text-[#9AA3B2] hover:text-[#4B5468]">
          ×
        </button>
      </div>

      {query.isPending ? (
        <p className="mt-[14px] text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
      ) : query.isError || !query.data ? (
        <p className="mt-[14px] text-xs text-red-500">{query.error?.message || t("applicationForm.fill.loadError")}</p>
      ) : query.data.submitted && query.data.data ? (
        <div className="mt-[14px]">
          <p className="mb-[12px] rounded-[12px] bg-[#E7F6EC] px-[12px] py-[8px] text-xs text-[#2F9E56]">✓ {t("applicationForm.fill.sent")}</p>
          <ApplicationFormAnswers data={query.data.data} />
        </div>
      ) : state ? (
        <form
          className="mt-[14px] flex flex-col gap-[10px]"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            if (!String(state.confirmName ?? "").trim() || !String(state.confirmDate ?? "").trim()) {
              setError(t("applicationForm.fill.confirmRequired"));
              return;
            }
            submit.mutate({ applicationId, data: state });
          }}
        >
          <p className="text-xs text-[#4B5468]">{t("applicationForm.fill.intro")}</p>
          {sections.map((s) => {
            const isOpen = !!open[s.slug];
            return (
              <section key={s.slug} data-db="applicationForm.fill.section" className="rounded-[14px] border border-[#EAEDF2]">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen((o) => ({ ...o, [s.slug]: !o[s.slug] }))}
                  className="flex w-full items-center justify-between px-[14px] py-[12px] text-left"
                >
                  <span className="text-sm text-[#141B2E]">{t(`applicationForm.sections.${s.slug}.title`)}</span>
                  <span className="text-xs text-[#9AA3B2]">{isOpen ? "−" : "+"}</span>
                </button>
                {isOpen && <div className="border-t border-[#EAEDF2] p-[14px]">{renderSection(s)}</div>}
              </section>
            );
          })}

          <section data-db="applicationForm.fill.declarations" className="flex flex-col gap-[12px] rounded-[14px] bg-[#FFF8E6] p-[14px]">
            {(["criminalOffence", "prolongedIllness", "mentalHealthIssue", "ngoInvolvement"] as const).map((k) => (
              <div key={k}>
                {field(
                  t(`applicationForm.declarations.${k}.label`),
                  String(state[k] ?? ""),
                  (v) => set(k, v),
                  k,
                  t(`applicationForm.declarations.${k}.placeholder`),
                )}
              </div>
            ))}
            <div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2">
              {field(
                t("applicationForm.declarations.remunerationExpected.label"),
                String(state.remunerationExpected ?? ""),
                (v) => set("remunerationExpected", v),
                "remunerationExpected",
                "MYR",
              )}
              {field(
                t("applicationForm.declarations.earliestAvailableDate.label"),
                String(state.earliestAvailableDate ?? ""),
                (v) => set("earliestAvailableDate", v),
                "earliestAvailableDate",
              )}
            </div>
            <p className="text-xs leading-relaxed text-[#4B5468]">
              {t("applicationForm.consent", { company: query.data.companyName })}
            </p>
            <div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2">
              {field(
                t("applicationForm.declarations.confirmName.label"),
                String(state.confirmName ?? ""),
                (v) => set("confirmName", v),
                "confirmName",
              )}
              {field(
                t("applicationForm.declarations.confirmDate.label"),
                String(state.confirmDate ?? ""),
                (v) => set("confirmDate", v),
                "confirmDate",
              )}
            </div>
          </section>

          {error && <p className="text-xs text-red-500">{error}</p>}
          <div className="flex justify-end gap-[8px]">
            <button
              type="button"
              onClick={onClose}
              className="h-[36px] rounded-full border border-black/[0.1] px-[16px] text-sm text-[#141B2E] hover:bg-black/[0.03]"
            >
              {t("applicationForm.fill.later")}
            </button>
            <button
              data-db="applicationForm.fill.send"
              type="submit"
              disabled={submit.isPending}
              className="h-[36px] rounded-full bg-brand-gold-dark px-[16px] text-sm text-[#141B2E] hover:opacity-90 disabled:opacity-60"
            >
              {submit.isPending ? t("applicationForm.fill.sending") : t("applicationForm.fill.send")}
            </button>
          </div>
        </form>
      ) : null}
    </Modal>
  );
}
