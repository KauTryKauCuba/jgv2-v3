import {
  MAX_PITCH_SECONDS,
  MAX_PITCH_UPLOAD_BYTES,
  PITCH_QUESTION_STARTS,
  pitchQuestionIndexAt,
  type JobseekerVideoPitch,
} from "@jobgiga-app/api/shared/video-pitch";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { XIcon } from "@/components/landing/icons";
import { orpc } from "@/utils/orpc";

const SKIP_GUIDE_KEY = "jobgiga.videoPitch.skipGuide";
const GUIDE_TIP_COUNT = 5;

// Best format the browser can record, MP4 first (plays everywhere). v3
// stores the video as recorded — no conversion on the server.
const MIME_PREFERENCE = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"];
// What v3 can store and every browser plays (the Advertisement page's rule).
const UPLOAD_TYPES = /^video\/(mp4|webm)$/;

type GuideLanguage = "en" | "ms";

function pickMimeType() {
  if (typeof MediaRecorder === "undefined") return null;
  return MIME_PREFERENCE.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function readSkipGuide() {
  try {
    return window.localStorage.getItem(SKIP_GUIDE_KEY) === "1";
  } catch {
    return false;
  }
}

function formatSeconds(s: number) {
  const whole = Math.max(0, Math.round(s));
  return `0:${String(whole).padStart(2, "0")}`;
}

function probeDuration(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => resolve(Number.isFinite(probe.duration) ? probe.duration : null);
    probe.onerror = () => resolve(null);
    probe.src = url;
  });
}

type Step = "guide" | "camera" | "recording" | "preview" | "uploading";

/**
 * The redesign's VideoPitchRecorder: full-screen recorder for the 60-second
 * video pitch — an intro guide (the five questions, an example, filming
 * tips, in English or Malay), then the front camera with the current
 * question on screen and a countdown ring. Uploading a clip from the
 * gallery is always offered too — in-app browsers (WhatsApp/Instagram/
 * Facebook) often block the camera.
 *
 * Different in v3: the clip is stored as recorded (no ffmpeg on the
 * server), so a gallery upload must be an MP4 or WebM, and its length is
 * checked here. The upload has no progress percentage (it goes through
 * oRPC, not XHR).
 */
export function VideoPitchRecorder({
  onClose,
  onSaved,
  startWithGuide = true,
}: {
  onClose: () => void;
  onSaved: (pitch: JobseekerVideoPitch | null) => void;
  // "View guide" opens straight to the guide even for people who skipped it.
  startWithGuide?: boolean;
}) {
  const { t, i18n } = useTranslation("common");
  const [step, setStep] = useState<Step>(() => (startWithGuide || !readSkipGuide() ? "guide" : "camera"));
  const [language, setLanguage] = useState<GuideLanguage>(() => (i18n.resolvedLanguage === "ms" ? "ms" : "en"));
  // The guide's own EN/BM switch, whatever language the site is in.
  const tg = i18n.getFixedT(language, "common");
  const [skipGuideNextTime, setSkipGuideNextTime] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [manualQuestion, setManualQuestion] = useState(0);
  const [recorded, setRecorded] = useState<{ blob: Blob; url: string; name: string; seconds: number | null } | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const uploadMutation = useMutation({ ...orpc.videoPitch.upload.mutationOptions(), meta: { suppressErrorToast: true } });

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraReady(false);
  }

  function clearTimer() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }

  // Release the camera and timer if the recorder is closed mid-way.
  const closedRef = useRef(false);
  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // Opening straight to the camera (the guide was skipped before).
  const autoOpened = useRef(false);
  useEffect(() => {
    if (step === "camera" && !autoOpened.current && !streamRef.current) {
      autoOpened.current = true;
      void openCamera();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Attaches the live camera to whichever <video> preview is on screen.
  function attachLivePreview(el: HTMLVideoElement | null) {
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
    }
  }

  function rememberGuideChoice() {
    if (!skipGuideNextTime) return;
    try {
      window.localStorage.setItem(SKIP_GUIDE_KEY, "1");
    } catch {
      // Storage unavailable (private mode) — just show the guide next time.
    }
  }

  async function openCamera() {
    autoOpened.current = true;
    rememberGuideChoice();
    setError(null);
    setStep("camera");
    if (!navigator.mediaDevices?.getUserMedia || pickMimeType() === null) {
      setError(t("videoPitch.recorder.errors.cantRecord"));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 854 }, height: { ideal: 480 } },
        audio: true,
      });
      // Closed while the permission prompt was up — don't leave the camera on.
      if (closedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraReady(true);
    } catch (err) {
      const denied = err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError");
      setError(t(denied ? "videoPitch.recorder.errors.cameraBlocked" : "videoPitch.recorder.errors.cameraFailed"));
    }
  }

  function startRecording() {
    const stream = streamRef.current;
    if (!stream) return;
    const mimeType = pickMimeType() ?? "";
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 1_000_000,
        audioBitsPerSecond: 96_000,
      });
    } catch {
      setError(t("videoPitch.recorder.errors.recordingUnsupported"));
      return;
    }
    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      clearTimer();
      const type = recorder.mimeType || mimeType || "video/webm";
      const blob = new Blob(chunksRef.current, { type });
      const ext = type.includes("mp4") ? "mp4" : "webm";
      const seconds = Math.min(MAX_PITCH_SECONDS, (Date.now() - startedAtRef.current) / 1000);
      stopCamera();
      setRecorded({ blob, url: URL.createObjectURL(blob), name: `pitch.${ext}`, seconds });
      setStep("preview");
    };
    recorderRef.current = recorder;
    recorder.start(1000);

    const startedAt = Date.now();
    startedAtRef.current = startedAt;
    setElapsed(0);
    setManualQuestion(0);
    setStep("recording");
    timerRef.current = setInterval(() => {
      const seconds = (Date.now() - startedAt) / 1000;
      setElapsed(seconds);
      if (seconds >= MAX_PITCH_SECONDS) stopRecording();
    }, 200);
  }

  function stopRecording() {
    clearTimer();
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  }

  function discardRecording() {
    if (recorded) URL.revokeObjectURL(recorded.url);
    setRecorded(null);
  }

  function reRecord() {
    discardRecording();
    void openCamera();
  }

  function chooseUpload() {
    rememberGuideChoice();
    fileInputRef.current?.click();
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith("video/")) {
      setError(t("videoPitch.recorder.errors.notVideo"));
      return;
    }
    if (!UPLOAD_TYPES.test(file.type)) {
      setError(t("videoPitch.recorder.errors.videoFormat"));
      return;
    }
    if (file.size > MAX_PITCH_UPLOAD_BYTES) {
      setError(t("videoPitch.errors.tooLarge"));
      return;
    }
    const url = URL.createObjectURL(file);
    // Check the length up front so nobody waits for an upload that'll be rejected.
    const duration = await probeDuration(url);
    if (duration !== null && duration > MAX_PITCH_SECONDS + 2) {
      URL.revokeObjectURL(url);
      setError(t("videoPitch.recorder.errors.tooLong", { seconds: Math.round(duration) }));
      return;
    }
    stopCamera();
    discardRecording();
    setRecorded({ blob: file, url, name: file.name || "pitch.mp4", seconds: duration });
    setStep("preview");
  }

  async function submit() {
    if (!recorded) return;
    setStep("uploading");
    setError(null);
    const type = recorded.blob.type.split(";")[0] || "video/webm";
    const file = new File([recorded.blob], recorded.name, { type });
    try {
      const result = await uploadMutation.mutateAsync({
        video: file,
        durationSeconds: recorded.seconds === null ? null : Math.round(recorded.seconds),
      });
      discardRecording();
      onSaved(result.pitch);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("videoPitch.recorder.errors.uploadFailed"));
      setStep("preview");
    }
  }

  function close() {
    stopRecording();
    stopCamera();
    discardRecording();
    onClose();
  }

  const questionIndex = Math.max(pitchQuestionIndexAt(elapsed), manualQuestion);
  const remaining = MAX_PITCH_SECONDS - elapsed;
  const ringCircumference = 2 * Math.PI * 22;
  const questionCount = PITCH_QUESTION_STARTS.length;

  // Portaled to <body>: the card that opens this has a fade-in animation,
  // and an animated/transformed ancestor would otherwise trap this "fixed"
  // overlay inside the card instead of covering the whole screen.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/60 sm:items-center sm:p-[16px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("videoPitch.recorder.title")}
        className="relative flex w-full max-w-[560px] flex-col overflow-y-auto bg-white sm:max-h-[92svh] sm:rounded-[20px]"
      >
        <div className="flex items-center justify-between border-b border-black/[0.06] px-[16px] py-[12px]">
          <p data-db="jobseeker.videoPitch" className="text-sm text-[#141B2E]">{t("videoPitch.recorder.title")}</p>
          <div className="flex items-center gap-[8px]">
            <div className="flex rounded-full border border-black/[0.1] p-[2px] text-xs">
              {(["en", "ms"] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  // The other language's text may not be loaded yet.
                  onClick={() => void i18n.loadLanguages(lang).then(() => setLanguage(lang))}
                  className={`rounded-full px-[10px] py-[3px] ${language === lang ? "bg-brand-gold text-[#141B2E]" : "text-[#4B5468]"}`}
                >
                  {lang === "en" ? "EN" : "BM"}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={close}
              aria-label={t("common.close")}
              className="flex h-[32px] w-[32px] items-center justify-center rounded-full text-[#4B5468] hover:bg-black/[0.04]"
            >
              <XIcon className="h-[12px] w-[12px]" />
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/webm"
          className="hidden"
          data-testid="pitch-file-input"
          onChange={(e) => {
            void handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />

        <div className="flex flex-1 flex-col gap-[14px] p-[16px]">
          {step === "guide" && (
            <>
              <div>
                <p className="text-lg font-semibold text-[#141B2E]">{tg("videoPitch.guide.heading")}</p>
                <p className="mt-[4px] text-sm text-[#4B5468]">{tg("videoPitch.guide.intro")}</p>
              </div>
              <ol className="flex flex-col gap-[8px]">
                {PITCH_QUESTION_STARTS.map((startsAt, i) => (
                  <li key={startsAt} className="flex gap-[10px] rounded-[12px] bg-[#F8FAFB] p-[10px]">
                    <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-brand-gold text-xs text-[#141B2E]">
                      {i + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm text-[#141B2E]">{tg(`videoPitch.guide.questions.${i}.question`)}</p>
                      <p className="text-xs text-[#9AA3B2]">
                        {formatSeconds(startsAt)} · {tg(`videoPitch.guide.questions.${i}.hint`)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="rounded-[12px] border border-[#EAEDF2] p-[12px]">
                <p className="text-xs text-[#9AA3B2]">{tg("videoPitch.guide.exampleLabel")}</p>
                <p className="mt-[4px] text-sm leading-[20px] text-[#4B5468]">{tg("videoPitch.guide.example")}</p>
              </div>
              <ul className="flex flex-col gap-[4px]">
                {Array.from({ length: GUIDE_TIP_COUNT }, (_, i) => (
                  <li key={i} className="text-xs text-[#4B5468]">
                    {tg(`videoPitch.guide.tips.${i}`)}
                  </li>
                ))}
              </ul>
              <label data-db="videoPitch.skipGuide" className="flex items-center gap-[8px] text-xs text-[#4B5468]">
                <input
                  type="checkbox"
                  checked={skipGuideNextTime}
                  onChange={(e) => setSkipGuideNextTime(e.target.checked)}
                  className="accent-brand-gold-dark"
                />
                {tg("videoPitch.guide.skipNextTime")}
              </label>
              <div className="mt-auto flex flex-col gap-[8px]">
                <button
                  type="button"
                  onClick={() => void openCamera()}
                  className="flex h-[42px] items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] hover:opacity-90"
                >
                  {tg("videoPitch.guide.startRecording")}
                </button>
                <button
                  type="button"
                  onClick={chooseUpload}
                  className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03]"
                >
                  {tg("videoPitch.guide.uploadInstead")}
                </button>
              </div>
            </>
          )}

          {(step === "camera" || step === "recording") && (
            <>
              <div className="relative overflow-hidden rounded-[16px] bg-black">
                <video
                  ref={attachLivePreview}
                  autoPlay
                  muted
                  playsInline
                  className="aspect-[3/4] w-full -scale-x-100 object-cover sm:aspect-video"
                />
                {step === "recording" && (
                  <>
                    <div className="absolute inset-x-[10px] top-[10px] rounded-[12px] bg-black/55 p-[10px] text-white">
                      <p className="text-xs opacity-75">
                        {questionIndex + 1}/{questionCount}
                      </p>
                      <p className="text-base">{tg(`videoPitch.guide.questions.${questionIndex}.question`)}</p>
                      <p className="text-xs opacity-75">{tg(`videoPitch.guide.questions.${questionIndex}.hint`)}</p>
                    </div>
                    <div className="absolute right-[12px] bottom-[12px] flex h-[52px] w-[52px] items-center justify-center">
                      <svg viewBox="0 0 52 52" className="absolute inset-0 -rotate-90" aria-hidden>
                        <circle cx="26" cy="26" r="22" fill="rgba(0,0,0,0.45)" stroke="rgba(255,255,255,0.25)" strokeWidth="4" />
                        <circle
                          cx="26"
                          cy="26"
                          r="22"
                          fill="none"
                          stroke="#FFE9A6"
                          strokeWidth="4"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringCircumference * (1 - Math.min(1, elapsed / MAX_PITCH_SECONDS))}
                        />
                      </svg>
                      <span className="relative text-xs text-white">{Math.ceil(Math.max(0, remaining))}</span>
                    </div>
                  </>
                )}
                {!cameraReady && !error && (
                  <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">
                    {t("videoPitch.recorder.startingCamera")}
                  </p>
                )}
              </div>

              {error && <p className="text-sm text-red-600">{error}</p>}

              {step === "camera" ? (
                <div className="flex flex-col gap-[8px]">
                  <button
                    type="button"
                    disabled={!cameraReady}
                    onClick={startRecording}
                    className="flex h-[42px] items-center justify-center gap-[8px] rounded-full bg-red-500 text-sm text-white hover:opacity-90 disabled:opacity-40"
                  >
                    <span className="h-[10px] w-[10px] rounded-full bg-white" />
                    {t("videoPitch.recorder.record")}
                  </button>
                  <button
                    type="button"
                    onClick={chooseUpload}
                    className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03]"
                  >
                    {t("videoPitch.recorder.uploadInstead")}
                  </button>
                </div>
              ) : (
                <div className="flex gap-[8px]">
                  <button
                    type="button"
                    disabled={questionIndex >= questionCount - 1}
                    onClick={() => setManualQuestion(questionIndex + 1)}
                    className="flex h-[42px] flex-1 items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03] disabled:opacity-40"
                  >
                    {t("videoPitch.recorder.nextQuestion")}
                  </button>
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="flex h-[42px] flex-1 items-center justify-center gap-[8px] rounded-full bg-[#141B2E] text-sm text-white hover:opacity-90"
                  >
                    <span className="h-[10px] w-[10px] rounded-[2px] bg-white" />
                    {t("videoPitch.recorder.stop", { time: formatSeconds(elapsed) })}
                  </button>
                </div>
              )}
            </>
          )}

          {(step === "preview" || step === "uploading") && recorded && (
            <>
              <video
                data-db="videoPitch.file"
                src={recorded.url}
                controls
                playsInline
                className="aspect-[3/4] w-full rounded-[16px] bg-black object-contain sm:aspect-video"
              />
              {error && <p className="text-sm text-red-600">{error}</p>}
              {step === "uploading" ? (
                <div className="flex flex-col gap-[6px]">
                  <div className="h-[6px] overflow-hidden rounded-full bg-[#F1F4F8]">
                    <div className="h-full w-full animate-pulse bg-brand-gold-dark" />
                  </div>
                  <p className="text-xs text-[#4B5468]">{t("videoPitch.recorder.uploading")}</p>
                </div>
              ) : (
                <div className="flex flex-col gap-[8px]">
                  <button
                    type="button"
                    onClick={() => void submit()}
                    data-db="videoPitch.upload"
                    className="flex h-[42px] items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] hover:opacity-90"
                  >
                    {t("videoPitch.recorder.useVideo")}
                  </button>
                  <button
                    type="button"
                    onClick={reRecord}
                    className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03]"
                  >
                    {t("videoPitch.recorder.recordAgain")}
                  </button>
                  <button
                    type="button"
                    onClick={chooseUpload}
                    className="flex h-[34px] items-center justify-center text-sm text-[#4B5468] hover:text-[#141B2E]"
                  >
                    {t("videoPitch.recorder.uploadDifferent")}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
