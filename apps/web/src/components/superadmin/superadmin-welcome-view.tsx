import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "@/components/landing/modal";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";

type WelcomeRole = "employer" | "jobseeker";
type Images = Awaited<ReturnType<typeof orpc.admin.welcomeImages.call>>;

// Both cards use the superadmin colour ("teal" here, which the /superadmin
// layout turns blue) — only the images themselves show each side's colours.
const ROLES: { role: WelcomeRole; page: "/employer" | "/jobseeker"; builtIn: string }[] = [
  { role: "employer", page: "/employer", builtIn: "/welcome/employer.svg" },
  { role: "jobseeker", page: "/jobseeker", builtIn: "/welcome/jobseeker.svg" },
];
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * The redesign's SuperadminWelcomeView: the landing pages' welcome popup
 * images, one per page. Upload a new one or go back to the built-in picture
 * (admin.welcomeImages / setWelcomeImage / resetWelcomeImage, kept in v1's
 * app_settings). v3 stores the upload as it is — the popup crops it to a
 * centred square on screen.
 */
export function SuperadminWelcomeView() {
  const { t, i18n } = useTranslation("common");
  const queryClient = useQueryClient();
  const imagesQuery = useQuery({ ...orpc.admin.welcomeImages.queryOptions(), meta: { suppressErrorToast: true } });
  const uploadMutation = useMutation(orpc.admin.setWelcomeImage.mutationOptions({ meta: { suppressErrorToast: true } }));
  const resetMutation = useMutation(orpc.admin.resetWelcomeImage.mutationOptions({ meta: { suppressErrorToast: true } }));
  const [busy, setBusy] = useState<WelcomeRole | null>(null);
  const [errors, setErrors] = useState<Partial<Record<WelcomeRole, string>>>({});
  const [confirmReset, setConfirmReset] = useState<WelcomeRole | null>(null);
  const inputs = useRef<Partial<Record<WelcomeRole, HTMLInputElement | null>>>({});
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-MY";

  function formatUpdated(iso: string) {
    return new Date(iso).toLocaleString(locale, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  }

  async function send(role: WelcomeRole, request: () => Promise<Images>) {
    setBusy(role);
    setErrors((prev) => ({ ...prev, [role]: undefined }));
    try {
      const images = await request();
      queryClient.setQueryData(orpc.admin.welcomeImages.queryKey(), images);
      // The landing pages read the same images.
      void queryClient.invalidateQueries({ queryKey: orpc.site.welcomeImages.key() });
    } catch (err) {
      setErrors((prev) => ({ ...prev, [role]: err instanceof Error ? err.message : t("superadmin.welcome.error") }));
    } finally {
      setBusy(null);
    }
  }

  function upload(role: WelcomeRole, file: File | undefined) {
    const input = inputs.current[role];
    if (input) input.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setErrors((prev) => ({ ...prev, [role]: t("superadmin.welcome.wrongType") }));
      return;
    }
    if (file.size > MAX_BYTES) {
      setErrors((prev) => ({ ...prev, [role]: t("superadmin.welcome.tooLarge") }));
      return;
    }
    void send(role, () => uploadMutation.mutateAsync({ role, image: file }));
  }

  const images = imagesQuery.data;

  return (
    <SuperadminDashboardShell
      active="welcome-popup"
      heading={t("superadmin.nav.welcome-popup")}
      subheading={t("superadmin.welcome.subheading")}
    >
      {imagesQuery.isPending ? (
        <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
      ) : imagesQuery.isError || !images ? (
        <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
      ) : (
        <div className="grid grid-cols-1 gap-[20px] lg:grid-cols-2">
          {ROLES.map(({ role, page, builtIn }) => {
            const image = images[role];
            const isBusy = busy === role;
            const title = t(`superadmin.welcome.title.${role}`);
            return (
              <div key={role} className={gradientFrameClass("teal")}>
                <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
                  <div className="flex items-start justify-between gap-[10px]">
                    <div>
                      <h2 data-db="superadmin.welcomeImage" className="text-lg font-semibold text-[#141B2E]">
                        {title}
                      </h2>
                      <p className="mt-[2px] text-xs text-[#9AA3B2]">
                        {image.custom && image.updatedAt
                          ? t("superadmin.welcome.custom", { date: formatUpdated(image.updatedAt) })
                          : t("superadmin.welcome.default")}
                      </p>
                    </div>
                    <a href={page} target="_blank" rel="noreferrer" className="shrink-0 text-sm text-brand-teal-dark hover:underline">
                      {t("superadmin.welcome.viewPage")}
                    </a>
                  </div>

                  <div className="relative mx-auto mt-[16px] aspect-square w-full max-w-[360px] overflow-hidden rounded-[18px] border border-[#EAEDF2] bg-[#F1F4F8]">
                    <img
                      src={image.url ?? builtIn}
                      alt={t("superadmin.welcome.imageAlt", { title })}
                      className="h-full w-full object-cover"
                    />
                    {isBusy && (
                      <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-sm text-[#4B5468]">
                        {t("superadmin.welcome.saving")}
                      </div>
                    )}
                  </div>

                  <input
                    ref={(el) => {
                      inputs.current[role] = el;
                    }}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => upload(role, e.target.files?.[0])}
                  />
                  <div className="mt-[16px] flex flex-wrap items-center gap-[8px]">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => inputs.current[role]?.click()}
                      className="h-[38px] rounded-full bg-brand-teal-dark px-[18px] text-sm text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {t("superadmin.welcome.upload")}
                    </button>
                    {image.custom && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmReset(role)}
                        className="h-[38px] rounded-full border border-black/[0.1] px-[16px] text-sm text-[#4B5468] hover:bg-black/[0.03] disabled:opacity-50"
                      >
                        {t("superadmin.welcome.reset")}
                      </button>
                    )}
                  </div>
                  <p className={`mt-[10px] text-xs ${errors[role] ? "text-red-500" : "text-[#9AA3B2]"}`}>
                    {errors[role] ?? t("superadmin.welcome.hint")}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirmReset && (
        <Modal ariaLabel={t("superadmin.welcome.resetTitle")} onClose={() => setConfirmReset(null)}>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t("superadmin.welcome.resetTitle")}</h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">{t(`superadmin.welcome.resetBody.${confirmReset}`)}</p>
          <div className="mt-[18px] flex flex-col gap-[8px]">
            <button
              type="button"
              onClick={() => {
                const role = confirmReset;
                setConfirmReset(null);
                void send(role, () => resetMutation.mutateAsync({ role }));
              }}
              className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-red-500 hover:bg-red-50"
            >
              {t("superadmin.welcome.reset")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(null)}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("superadmin.welcome.keep")}
            </button>
          </div>
        </Modal>
      )}
    </SuperadminDashboardShell>
  );
}
