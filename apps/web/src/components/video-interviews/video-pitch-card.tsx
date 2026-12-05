import { MAX_PITCH_INTRO, MAX_PITCH_STRENGTHS, type JobseekerVideoPitch } from "@jobgiga-app/api/shared/video-pitch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon } from "@/components/landing/icons";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { VideoPitchRecorder } from "./video-pitch-recorder";

const BENEFIT_COUNT = 4;

/**
 * The redesign's VideoPitchCard, on My Profile. Without a pitch it's a
 * friendly nudge (what the jobseeker gets out of recording one); with one,
 * it's the jobseeker's own view of it: watch, the one-line intro and
 * strengths employers skim first, show/hide, replace, delete, and how many
 * employers have watched it. Data: videoPitch.mine / upload / update / remove.
 */
export function VideoPitchCard() {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const mineQuery = useQuery({ ...orpc.videoPitch.mine.queryOptions(), meta: { suppressErrorToast: true } });
  if (mineQuery.isPending || mineQuery.isError || !mineQuery.data) {
    return mineQuery.isError ? (
      <div id="video-pitch" className={`scroll-mt-[100px] ${gradientFrameClass("gold")}`}>
        <p className="rounded-[19px] bg-white p-[16px] text-xs text-red-600 sm:p-[22px]">{t("videoPitch.card.loadError")}</p>
      </div>
    ) : null;
  }
  return (
    <VideoPitchCardBody
      initialPitch={mineQuery.data.pitch}
      skills={mineQuery.data.skills}
      onChange={(pitch) =>
        queryClient.setQueryData(orpc.videoPitch.mine.queryKey(), (old) =>
          old ? { ...old, pitch } : old,
        )
      }
    />
  );
}

function VideoPitchCardBody({
  initialPitch,
  skills,
  onChange,
}: {
  initialPitch: JobseekerVideoPitch | null;
  // The jobseeker's own profile skills — strengths are picked from these.
  skills: string[];
  onChange: (pitch: JobseekerVideoPitch | null) => void;
}) {
  const { t } = useTranslation("common");
  const [pitch, setPitch] = useState(initialPitch);
  const [recorder, setRecorder] = useState<null | { guide: boolean }>(null);
  const [intro, setIntro] = useState(initialPitch?.intro ?? "");
  const [strengths, setStrengths] = useState<string[]>(initialPitch?.strengths ?? []);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pickingStrengths, setPickingStrengths] = useState(false);
  const updateMutation = useMutation({ ...orpc.videoPitch.update.mutationOptions(), meta: { suppressErrorToast: true } });
  const removeMutation = useMutation({ ...orpc.videoPitch.remove.mutationOptions(), meta: { suppressErrorToast: true } });
  const saving = updateMutation.isPending || removeMutation.isPending;

  const detailsDirty =
    !!pitch &&
    (intro.trim() !== (pitch.intro ?? "") ||
      strengths.length !== pitch.strengths.length ||
      strengths.some((s) => !pitch.strengths.includes(s)));

  function applyPitch(next: JobseekerVideoPitch | null) {
    setPitch(next);
    setIntro(next?.intro ?? "");
    setStrengths(next?.strengths ?? []);
  }

  async function patch(body: { intro?: string | null; strengths?: string[]; visible?: boolean }, okMessage: string) {
    setStatus(null);
    try {
      const result = await updateMutation.mutateAsync(body);
      applyPitch(result.pitch);
      setStatus({ kind: "ok", message: okMessage });
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error && err.message ? err.message : t("videoPitch.card.saveError") });
    }
  }

  async function handleDelete() {
    setStatus(null);
    try {
      await removeMutation.mutateAsync({});
      applyPitch(null);
      setConfirmDelete(false);
      onChange(null);
    } catch {
      setStatus({ kind: "error", message: t("videoPitch.card.deleteError") });
    }
  }

  function toggleStrength(skill: string) {
    setStrengths((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : prev.length < MAX_PITCH_STRENGTHS ? [...prev, skill] : prev,
    );
  }

  return (
    <div id="video-pitch" data-testid="video-pitch-card" data-db="jobseeker.videoPitch" className={`scroll-mt-[100px] animate-fade-in-up ${gradientFrameClass("gold")}`}>
      <div className="flex flex-col gap-[14px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
        {!pitch ? (
          <>
            <div>
              <p className="text-lg font-semibold text-[#141B2E]">🎥 {t("videoPitch.card.addTitle")}</p>
              <p className="mt-[4px] text-sm text-[#4B5468]">{t("videoPitch.card.addSubtitle")}</p>
            </div>
            <ul className="grid grid-cols-1 gap-[10px] sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: BENEFIT_COUNT }, (_, i) => (
                <li
                  key={i}
                  className="flex items-start gap-[10px] rounded-[14px] border border-[#FBE7B5] bg-[#FFFBF0] p-[12px] text-sm leading-[20px] text-[#141B2E]"
                >
                  <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-brand-gold">
                    <CheckIcon className="h-[11px] w-[11px] text-brand-gold-dark" />
                  </span>
                  {t(`videoPitch.card.benefits.${i}`)}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-[10px]">
              <button
                type="button"
                onClick={() => setRecorder({ guide: false })}
                className="flex h-[40px] items-center rounded-full bg-brand-gold px-[20px] text-sm text-[#141B2E] hover:opacity-90"
              >
                {t("videoPitch.card.record")}
              </button>
              <button
                type="button"
                onClick={() => setRecorder({ guide: true })}
                className="text-sm text-brand-gold-dark hover:underline"
              >
                {t("videoPitch.card.viewGuide")}
              </button>
            </div>
            <p className="text-xs text-[#9AA3B2]">{t("videoPitch.card.optionalNote")}</p>
            {status && (
              <p className={`text-xs ${status.kind === "error" ? "text-red-600" : "text-brand-gold-dark"}`}>{status.message}</p>
            )}
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-[8px]">
              <div>
                <p className="text-lg font-semibold text-[#141B2E]">🎥 {t("videoPitch.card.yourPitch")}</p>
                <p className="mt-[2px] text-xs text-[#9AA3B2]" data-testid="pitch-watched-count" data-db="videoPitch.views">
                  {pitch.watchedByCount > 0
                    ? t("videoPitch.card.watchedBy", { count: pitch.watchedByCount })
                    : t("videoPitch.card.notWatched")}
                </p>
              </div>
              <label className="flex items-center gap-[8px] text-xs text-[#4B5468]">
                {t("videoPitch.card.showToEmployers")}
                <button
                  type="button"
                  role="switch"
                  data-db="videoPitch.visible"
                  aria-checked={pitch.visible}
                  aria-label={t("videoPitch.card.showToEmployers")}
                  disabled={saving}
                  onClick={() =>
                    void patch(
                      { visible: !pitch.visible },
                      t(pitch.visible ? "videoPitch.card.hidden" : "videoPitch.card.visible"),
                    )
                  }
                  className={`relative h-[22px] w-[38px] rounded-full transition-colors disabled:opacity-60 ${
                    pitch.visible ? "bg-brand-gold-dark" : "bg-[#D7DCE4]"
                  }`}
                >
                  <span
                    className={`absolute top-[3px] h-[16px] w-[16px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-[left] ${
                      pitch.visible ? "left-[19px]" : "left-[3px]"
                    }`}
                  />
                </button>
              </label>
            </div>

            {/* Compact: a small player beside the details, so the card stays
                about the size of the "Add a pitch" nudge it replaces. */}
            <div className="flex flex-col gap-[14px] md:flex-row md:items-start">
              <video
                // Cache-busted by updatedAt so a replaced video never shows the old one.
                key={pitch.updatedAt}
                data-db="videoPitch.file"
                src={pitch.videoUrl}
                controls
                playsInline
                preload="metadata"
                className="aspect-video w-full shrink-0 rounded-[14px] bg-black object-contain md:w-[300px]"
              />

              <div className="flex min-w-0 flex-1 flex-col gap-[12px]">
                <div>
                  <div className="mb-[6px] flex items-baseline justify-between gap-[8px]">
                    <label htmlFor="pitchIntro" className="text-xs text-[#4B5468]">
                      {t("videoPitch.card.introLabel")}
                    </label>
                    <span className="text-xs text-[#9AA3B2]">
                      {intro.length}/{MAX_PITCH_INTRO}
                    </span>
                  </div>
                  <input
                    id="pitchIntro"
                    data-db="videoPitch.intro"
                    value={intro}
                    maxLength={MAX_PITCH_INTRO}
                    onChange={(e) => setIntro(e.target.value)}
                    placeholder={t("videoPitch.card.introPlaceholder")}
                    className={inputClass("gold")}
                  />
                </div>

                <div>
                  <div className="mb-[6px] flex items-baseline justify-between gap-[8px]">
                    <p data-db="videoPitch.strengths" className="text-xs text-[#4B5468]">{t("videoPitch.card.strengthsLabel", { max: MAX_PITCH_STRENGTHS })}</p>
                    {skills.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPickingStrengths((v) => !v)}
                        className="text-xs text-brand-gold-dark hover:underline"
                      >
                        {pickingStrengths
                          ? t("videoPitch.card.done")
                          : strengths.length > 0
                            ? t("videoPitch.card.change")
                            : t("videoPitch.card.choose")}
                      </button>
                    )}
                  </div>
                  {skills.length === 0 ? (
                    <p className="text-xs text-[#9AA3B2]">{t("videoPitch.card.noSkills")}</p>
                  ) : !pickingStrengths ? (
                    strengths.length > 0 ? (
                      <div className="flex flex-wrap gap-[6px]">
                        {strengths.map((s) => (
                          <span key={s} className="rounded-full bg-brand-gold px-[10px] py-[4px] text-xs text-[#141B2E]">
                            {s}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#9AA3B2]">{t("videoPitch.card.nonePicked")}</p>
                    )
                  ) : (
                    <div className="flex max-h-[150px] flex-wrap gap-[6px] overflow-y-auto">
                      {skills.map((skill) => {
                        const picked = strengths.includes(skill);
                        return (
                          <button
                            key={skill}
                            type="button"
                            onClick={() => toggleStrength(skill)}
                            disabled={!picked && strengths.length >= MAX_PITCH_STRENGTHS}
                            className={`rounded-full px-[10px] py-[4px] text-xs transition-colors disabled:opacity-40 ${
                              picked ? "bg-brand-gold text-[#141B2E]" : "bg-[#F1F4F8] text-[#4B5468] hover:bg-black/[0.06]"
                            }`}
                          >
                            {picked ? "✓ " : ""}
                            {skill}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-[8px]">
                  <button
                    type="button"
                    disabled={saving || !detailsDirty}
                    onClick={() => void patch({ intro: intro.trim() || null, strengths }, t("videoPitch.card.saved"))}
                    className="flex h-[36px] items-center rounded-full bg-brand-gold px-[16px] text-sm text-[#141B2E] hover:opacity-90 disabled:opacity-40"
                  >
                    {updateMutation.isPending ? t("videoPitch.card.saving") : t("videoPitch.card.saveChanges")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecorder({ guide: false })}
                    className="flex h-[36px] items-center rounded-full border border-black/[0.1] px-[16px] text-sm text-[#141B2E] hover:bg-black/[0.03]"
                  >
                    {t("videoPitch.card.replace")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecorder({ guide: true })}
                    className="text-sm text-brand-gold-dark hover:underline"
                  >
                    {t("videoPitch.card.viewGuide")}
                  </button>
                  <div className="ml-auto">
                    {confirmDelete ? (
                      <span className="flex items-center gap-[6px]">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleDelete()}
                          className="rounded-full bg-red-500 px-[12px] py-[6px] text-xs text-white hover:opacity-90"
                        >
                          {t("videoPitch.card.deleteVideo")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="px-[6px] py-[6px] text-xs text-[#4B5468]"
                        >
                          {t("videoPitch.card.cancel")}
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="text-sm text-[#9AA3B2] hover:text-red-500"
                      >
                        {t("videoPitch.card.delete")}
                      </button>
                    )}
                  </div>
                </div>
                {status && (
                  <p className={`text-xs ${status.kind === "error" ? "text-red-600" : "text-brand-gold-dark"}`}>
                    {status.message}
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {recorder && (
        <VideoPitchRecorder
          startWithGuide={recorder.guide}
          onClose={() => setRecorder(null)}
          onSaved={(saved) => {
            applyPitch(saved);
            setRecorder(null);
            setStatus({ kind: "ok", message: t("videoPitch.card.pitchSaved") });
            onChange(saved);
          }}
        />
      )}
    </div>
  );
}
