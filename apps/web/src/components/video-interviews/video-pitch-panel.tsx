import type { ApplicantVideoPitch } from "@jobgiga-app/api/shared/video-pitch";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { orpc } from "@/utils/orpc";

function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The redesign's VideoPitchPanel, at the top of the employer's applicant
 * view: the jobseeker's own one-line intro and strengths first
 * (skimmable), then the video behind a deliberate "Watch" tap. The first
 * play records a watch for this company (videoPitch.recordView), which
 * marks it "Watched".
 */
export function VideoPitchPanel({ pitch, onWatched }: { pitch: ApplicantVideoPitch; onWatched?: () => void }) {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState(false);
  const [watched, setWatched] = useState(pitch.watchedByMyCompany);
  const reported = useRef(pitch.watchedByMyCompany);
  const viewMutation = useMutation({ ...orpc.videoPitch.recordView.mutationOptions(), meta: { suppressErrorToast: true } });

  function handlePlay() {
    if (reported.current) return;
    reported.current = true;
    setWatched(true);
    onWatched?.();
    // Best-effort — failing to log a watch must never interrupt playback.
    viewMutation.mutate({ pitchId: pitch.id });
  }

  return (
    <div data-testid="video-pitch-panel" data-db="jobseeker.videoPitch" className="rounded-[14px] border border-[#FBE7B5] bg-[#FFFBF0] p-[14px]">
      <div className="flex items-center justify-between gap-[8px]">
        <p className="text-xs text-[#141B2E]">🎥 {t("videoPitch.panel.title")}</p>
        {watched && <span className="text-xs text-[#9AA3B2]">{t("videoPitch.panel.watchedByTeam")}</span>}
      </div>
      {pitch.intro && <p className="mt-[8px] text-sm leading-[20px] text-[#141B2E]">&ldquo;{pitch.intro}&rdquo;</p>}
      {pitch.strengths.length > 0 && (
        <div className="mt-[8px] flex flex-wrap gap-[6px]">
          {pitch.strengths.map((s) => (
            <span key={s} className="rounded-full bg-brand-gold px-[10px] py-[3px] text-xs text-[#141B2E]">
              {s}
            </span>
          ))}
        </div>
      )}
      {open ? (
        <video
          src={pitch.videoUrl}
          controls
          autoPlay
          playsInline
          onPlay={handlePlay}
          className="mt-[10px] max-h-[360px] w-full rounded-[12px] bg-black object-contain"
        />
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-[10px] flex h-[34px] items-center gap-[8px] rounded-full bg-brand-teal-dark px-[16px] text-sm text-white hover:opacity-90"
        >
          ▶ {t("videoPitch.panel.watch", { duration: formatDuration(pitch.durationSeconds) })}
        </button>
      )}
    </div>
  );
}
