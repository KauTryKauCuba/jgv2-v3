import type { ApplicantVideoPitch } from "@jobgiga-app/api/shared/video-pitch";
import { useTranslation } from "react-i18next";

/**
 * The redesign's VideoPitchBadge: "🎥 Video pitch" on applicant cards — or
 * "Watched" once someone at this company has seen it. Only says a video
 * exists: no thumbnail or face in lists, so employers judge on skills first
 * and choose to watch.
 */
export function VideoPitchBadge({ pitch }: { pitch: ApplicantVideoPitch | null | undefined }) {
  const { t } = useTranslation("common");
  if (!pitch) return null;
  return (
    <span
      data-testid="video-pitch-badge"
      className={`inline-flex shrink-0 items-center gap-[4px] rounded-full px-[8px] py-[1px] align-middle text-xs ${
        pitch.watchedByMyCompany ? "bg-[#F1F4F8] text-[#4B5468]" : "bg-brand-gold-soft text-brand-gold-dark"
      }`}
      title={t(pitch.watchedByMyCompany ? "videoPitch.badge.watchedTitle" : "videoPitch.badge.recordedTitle")}
    >
      🎥 {t(pitch.watchedByMyCompany ? "videoPitch.badge.watched" : "videoPitch.badge.videoPitch")}
    </span>
  );
}
