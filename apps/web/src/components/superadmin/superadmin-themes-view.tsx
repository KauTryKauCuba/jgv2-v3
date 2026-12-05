import {
  BANNER_LINK_LABEL_MAX,
  BANNER_TEXT_MAX,
  colorWarnings,
  DEFAULT_THEME_COLORS,
  effectPalette,
  findPreset,
  isHexColor,
  type SiteTheme,
  THEME_EFFECTS,
  THEME_NAME_MAX,
  THEME_PRESETS,
  type ThemeAudience,
  type ThemeColors,
  themeCssVars,
} from "@jobgiga-app/api/shared/site-themes";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PlusIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { Switch } from "@/components/landing/switch";
import { ThemeBannerStrip } from "@/components/site-theme/site-theme-banner";
import { SiteThemeEffects } from "@/components/site-theme/site-theme-effects";
import { THEME_PREVIEW_KEY } from "@/components/site-theme/site-theme-layer";
import { gradientFrameClass, inputClass, textareaClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";

// The page's own controls (buttons, tabs, frames, inputs) always use the
// superadmin colour — "teal" here, which the /superadmin layout turns blue —
// on both sides. Only the swatches and ThemePreview show a side's own
// colours, since they're previews of that side.
const SIDE_PAGE: Record<ThemeAudience, "/employer" | "/jobseeker"> = { employer: "/employer", jobseeker: "/jobseeker" };
const COLOR_KEYS = ["main", "accent", "soft", "page"] as const;

// inputClass without its w-full, for the fixed-width boxes (hex code, emoji).
const fixedInputClass = (accent: "teal" | "gold") => inputClass(accent).replace("w-full ", "");

type Draft = Pick<SiteTheme, "name" | "colors" | "banner" | "effect" | "effectScope">;
const toDraft = (t: SiteTheme): Draft => ({
  name: t.name,
  colors: { ...t.colors, gradient: [...t.colors.gradient] as ThemeColors["gradient"] },
  banner: { ...t.banner },
  effect: t.effect,
  effectScope: t.effectScope,
});

function Swatches({ colors, size = 18 }: { colors: ThemeColors; size?: number }) {
  return (
    <span className="flex items-center">
      {[colors.main, colors.accent, colors.soft, colors.page].map((c, i) => (
        <span
          key={i}
          className="rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.08)]"
          style={{ background: c, width: size, height: size, marginLeft: i ? -5 : 0 }}
        />
      ))}
    </span>
  );
}

const gradientCss = (g: ThemeColors["gradient"]) => `linear-gradient(90deg, ${g[0]} 0%, ${g[1]} 35%, ${g[2]} 60%, ${g[3]} 100%)`;

function ColorField({
  value,
  label,
  hint,
  accent,
  onChange,
}: {
  value: string;
  label: string;
  hint?: string;
  accent: "teal" | "gold";
  onChange: (hex: string) => void;
}) {
  const { t } = useTranslation("common");
  // The typed text, kept apart from the colour so a half-typed code isn't lost.
  const [text, setText] = useState(value);
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setText(value);
  }
  const valid = isHexColor(text);
  return (
    <label className="flex items-center gap-[10px]">
      <input
        type="color"
        value={value.toLowerCase()}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        aria-label={t("superadmin.themes.editor.picker", { label })}
        className="h-[38px] w-[44px] shrink-0 cursor-pointer rounded-[10px] border border-black/[0.1] bg-white p-[3px]"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-[#141B2E]">{label}</span>
        {hint && <span className="block text-xs text-[#9AA3B2]">{hint}</span>}
      </span>
      <input
        value={text}
        onChange={(e) => {
          const next = e.target.value.trim();
          setText(next);
          const withHash = next.startsWith("#") ? next : `#${next}`;
          if (isHexColor(withHash)) onChange(withHash.toUpperCase());
        }}
        onBlur={() => setText(value)}
        aria-label={t("superadmin.themes.editor.hexCode", { label })}
        aria-invalid={!valid}
        maxLength={7}
        className={`${fixedInputClass(accent)} w-[96px] shrink-0 font-mono uppercase ${valid ? "" : "border-red-400"}`}
      />
    </label>
  );
}

/** A small, faithful mock of the side's landing page in the draft's colours. */
function ThemePreview({ audience, draft }: { audience: ThemeAudience; draft: Draft }) {
  const { t } = useTranslation("common");
  const vars = themeCssVars(audience, draft.colors) as React.CSSProperties;
  const gold = audience === "jobseeker";
  const showBanner = draft.banner.enabled && !!draft.banner.text;
  const p = (key: string) => t(`superadmin.themes.preview.${gold ? "jobseeker" : "employer"}.${key}`);
  return (
    <div
      className={`relative overflow-hidden rounded-[18px] border border-black/[0.06] ${gold ? "bg-brand-gold-page" : "bg-brand-teal-page"}`}
      style={vars}
    >
      {showBanner && <ThemeBannerStrip banner={draft.banner} compact />}
      <div className="flex items-center justify-between px-[16px] pt-[12px]">
        <span className="text-sm font-semibold text-[#141B2E]">JobGiga</span>
        <span className={`rounded-full px-[12px] py-[5px] text-xs ${gold ? "bg-brand-gold text-[#141B2E]" : "bg-brand-teal-dark text-white"}`}>
          {p("navButton")}
        </span>
      </div>
      <div className="px-[16px] pt-[22px] pb-[20px] text-center">
        <span
          className={`inline-flex rounded-full px-[10px] py-[4px] text-xs ${
            gold ? "bg-brand-gold-soft text-brand-gold-dark" : "bg-brand-teal-soft text-brand-teal-dark"
          }`}
        >
          {p("pill")}
        </span>
        <div>
          <h3
            className="mt-[10px] inline-block text-2xl font-semibold"
            style={{
              backgroundImage: `var(${gold ? "--brand-gradient-jobseeker" : "--brand-gradient-employer"})`,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              color: "transparent",
              lineHeight: 1.15,
              letterSpacing: "-0.02em",
              paddingBottom: "0.08em",
            }}
          >
            {p("heading")}
          </h3>
        </div>
        <p className="mt-[6px] text-xs text-[#4B5468]">{p("caption")}</p>
        <div className="mt-[14px] flex justify-center gap-[8px]">
          <span className={`rounded-[12px] px-[14px] py-[8px] text-xs ${gold ? "bg-brand-gold text-[#141B2E]" : "bg-brand-teal-dark text-white"}`}>
            {p("primary")}
          </span>
          <span
            className={`rounded-[12px] border bg-white px-[14px] py-[8px] text-xs ${
              gold ? "border-brand-gold-dark text-brand-gold-dark" : "border-brand-teal-dark text-brand-teal-dark"
            }`}
          >
            {t("superadmin.themes.preview.learnMore")}
          </span>
        </div>
        <div className={`mx-auto mt-[16px] max-w-[260px] ${gradientFrameClass(gold ? "gold" : "teal")}`}>
          <div className="flex items-center gap-[10px] rounded-[19px] bg-white p-[12px] text-left">
            <span
              className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] text-sm ${
                gold ? "bg-brand-gold-soft text-brand-gold-dark" : "bg-brand-teal-soft text-brand-teal-dark"
              }`}
            >
              J
            </span>
            <span className="min-w-0">
              <span className="block text-xs text-[#141B2E]">{t("superadmin.themes.preview.cardTitle")}</span>
              <span className={`block text-xs ${gold ? "text-brand-gold-dark" : "text-brand-teal-dark"}`}>
                {t("superadmin.themes.preview.cardRoles")}
              </span>
            </span>
          </div>
        </div>
      </div>
      <SiteThemeEffects
        effect={draft.effect}
        scope="everywhere"
        audience={audience}
        palette={effectPalette(draft.colors)}
        main={draft.colors.main}
        contained
      />
    </div>
  );
}

/**
 * The redesign's SuperadminThemesView: give the employer or jobseeker side a
 * festive look — colours, a banner and an effect (admin.themes and its
 * create / update / delete / setActive / banner-image calls, on the
 * site_themes table). Each side runs its own theme.
 */
export function SuperadminThemesView() {
  const { t } = useTranslation("common");
  const themesQuery = useQuery({ ...orpc.admin.themes.queryOptions(), meta: { suppressErrorToast: true } });
  if (themesQuery.isPending || themesQuery.isError || !themesQuery.data) {
    return (
      <SuperadminDashboardShell active="themes" heading={t("superadmin.nav.themes")} subheading={t("superadmin.themes.subheading")}>
        {themesQuery.isPending ? (
          <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
        ) : (
          <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
        )}
      </SuperadminDashboardShell>
    );
  }
  return <ThemesContent themes={themesQuery.data} />;
}

function ThemesContent({ themes }: { themes: SiteTheme[] }) {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const opts = { meta: { suppressErrorToast: true } };
  const createMutation = useMutation(orpc.admin.createTheme.mutationOptions(opts));
  const updateMutation = useMutation(orpc.admin.updateTheme.mutationOptions(opts));
  const deleteMutation = useMutation(orpc.admin.deleteTheme.mutationOptions(opts));
  const activeMutation = useMutation(orpc.admin.setThemeActive.mutationOptions(opts));
  const imageMutation = useMutation(orpc.admin.setThemeBannerImage.mutationOptions(opts));
  const removeImageMutation = useMutation(orpc.admin.removeThemeBannerImage.mutationOptions(opts));

  const [side, setSide] = useState<ThemeAudience>("employer");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmOn, setConfirmOn] = useState<SiteTheme | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SiteTheme | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);

  const setThemes = (next: SiteTheme[]) => {
    queryClient.setQueryData(orpc.admin.themes.queryKey(), next);
    // The site reads the live theme too.
    void queryClient.invalidateQueries({ queryKey: orpc.site.theme.key() });
  };
  const sideThemes = themes.filter((th) => th.audience === side);
  const live = sideThemes.find((th) => th.isActive) ?? null;
  const editing = editingId ? (themes.find((th) => th.id === editingId) ?? null) : null;
  const dirty = !!(editing && draft && JSON.stringify(toDraft(editing)) !== JSON.stringify(draft));
  const sideLabel = (a: ThemeAudience) => t(`superadmin.themes.sides.${a}`);
  const message = (err: unknown) => (err instanceof Error ? err.message : t("superadmin.themes.error"));

  async function run(key: string, fn: () => Promise<{ themes?: SiteTheme[] } | void>) {
    setBusy(key);
    setError(null);
    try {
      const data = await fn();
      if (data?.themes) setThemes(data.themes);
      return true;
    } catch (err) {
      setError(message(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  function openEditor(theme: SiteTheme) {
    setEditingId(theme.id);
    setDraft(toDraft(theme));
    setEditorError(null);
    setSavedNote(false);
    window.scrollTo({ top: 0 });
  }

  function closeEditor() {
    setEditingId(null);
    setDraft(null);
    setConfirmDiscard(false);
  }

  async function create(presetKey: string | null) {
    setAdding(false);
    let created: SiteTheme | null = null;
    await run("create", async () => {
      const data = await createMutation.mutateAsync({ audience: side, presetKey });
      created = data.theme;
      return data;
    });
    if (created) openEditor(created);
  }

  function setActive(theme: SiteTheme, active: boolean) {
    setConfirmOn(null);
    void run(`active-${theme.id}`, () => activeMutation.mutateAsync({ id: theme.id, active }));
  }

  function remove(theme: SiteTheme) {
    setConfirmDelete(null);
    if (editingId === theme.id) closeEditor();
    void run(`delete-${theme.id}`, () => deleteMutation.mutateAsync({ id: theme.id }));
  }

  async function save(): Promise<boolean> {
    if (!editing || !draft) return false;
    setBusy("save");
    setEditorError(null);
    setSavedNote(false);
    try {
      const data = await updateMutation.mutateAsync({ id: editing.id, theme: draft });
      setThemes(data.themes);
      setDraft(toDraft(data.theme));
      setSavedNote(true);
      return true;
    } catch (err) {
      setEditorError(message(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function previewOnSite(theme: SiteTheme) {
    // Opened right away (inside the click) so the browser doesn't block the tab.
    const tab = window.open("", "_blank");
    const ok = await run(`preview-${theme.id}`, async () => {
      if (editingId === theme.id && dirty && !(await save())) throw new Error(t("superadmin.themes.editor.fixFirst"));
      // Remembered in this browser; the site shows it to admins only.
      try {
        localStorage.setItem(THEME_PREVIEW_KEY, theme.id);
      } catch {
        throw new Error(t("superadmin.themes.previewBlocked"));
      }
      const page = SIDE_PAGE[theme.audience];
      if (tab) tab.location.href = page;
      else window.location.href = page;
    });
    if (!ok) tab?.close();
  }

  async function uploadImage(file: File | undefined) {
    if (imageInput.current) imageInput.current.value = "";
    if (!file || !editing) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setEditorError(t("superadmin.themes.editor.wrongType"));
    if (file.size > 5 * 1024 * 1024) return setEditorError(t("superadmin.themes.editor.tooLarge"));
    setBusy("image");
    setEditorError(null);
    try {
      const data = await imageMutation.mutateAsync({ id: editing.id, image: file });
      setThemes(data.themes);
      // Only the picture changed on the server — keep the rest of the draft.
      setDraft((d) => (d ? { ...d, banner: { ...d.banner, imageUrl: data.theme.banner.imageUrl } } : d));
    } catch (err) {
      setEditorError(message(err));
    } finally {
      setBusy(null);
    }
  }

  async function removeImage() {
    if (!editing) return;
    setBusy("image");
    setEditorError(null);
    try {
      const data = await removeImageMutation.mutateAsync({ id: editing.id });
      setThemes(data.themes);
      setDraft((d) => (d ? { ...d, banner: { ...d.banner, imageUrl: null } } : d));
    } catch (err) {
      setEditorError(message(err));
    } finally {
      setBusy(null);
    }
  }

  const primaryBtn =
    "flex h-[38px] items-center justify-center gap-[6px] rounded-full bg-brand-teal-dark px-[18px] text-sm text-white hover:opacity-90 disabled:opacity-50";
  const secondaryBtn =
    "flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] bg-white px-[16px] text-sm text-[#4B5468] hover:bg-black/[0.03] disabled:opacity-50";
  const accentText = "text-brand-teal-dark";
  const presetName = (key: string) => t(`superadmin.themes.presets.${key}.name`);

  // ---- Editor -------------------------------------------------------------
  if (editing && draft) {
    const audience = editing.audience;
    const preset = findPreset(editing.presetKey);
    const warnings = colorWarnings(audience, draft.colors);
    const setColors = (patch: Partial<ThemeColors>) => setDraft({ ...draft, colors: { ...draft.colors, ...patch } });
    const setBanner = (patch: Partial<Draft["banner"]>) => setDraft({ ...draft, banner: { ...draft.banner, ...patch } });

    return (
      <SuperadminDashboardShell
        active="themes"
        heading={t("superadmin.themes.editor.heading")}
        headerAction={
          <button type="button" onClick={() => (dirty ? setConfirmDiscard(true) : closeEditor())} className={secondaryBtn}>
            {t("superadmin.themes.editor.allThemes")}
          </button>
        }
        subheading={t(editing.isActive ? "superadmin.themes.editor.subheadingLive" : "superadmin.themes.editor.subheading", {
          side: t(`superadmin.themes.withArticle.${audience}`),
        })}
      >
        <div className="grid grid-cols-1 items-start gap-[20px] lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className={gradientFrameClass("teal")} data-db="superadmin.themes">
            <div className="flex flex-col gap-[26px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
              <section>
                <label className="text-sm font-semibold text-[#141B2E]" htmlFor="theme-name">
                  {t("superadmin.themes.editor.name")}
                </label>
                <input
                  id="theme-name"
                  value={draft.name}
                  maxLength={THEME_NAME_MAX}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className={`${inputClass("teal")} mt-[8px]`}
                  placeholder={t("superadmin.themes.editor.namePlaceholder")}
                />
                <p className="mt-[6px] text-xs text-[#9AA3B2]">{t("superadmin.themes.editor.nameHint")}</p>
              </section>

              <section>
                <div className="flex flex-wrap items-center justify-between gap-[8px]">
                  <h2 className="text-sm font-semibold text-[#141B2E]">{t("superadmin.themes.editor.colours")}</h2>
                  <div className="flex flex-wrap gap-[12px] text-xs">
                    {preset && (
                      <button type="button" onClick={() => setColors(structuredClone(preset.colors[audience]))} className={`hover:underline ${accentText}`}>
                        {t("superadmin.themes.editor.resetToPreset", { name: presetName(preset.key) })}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setColors(structuredClone(DEFAULT_THEME_COLORS[audience]))}
                      className={`hover:underline ${accentText}`}
                    >
                      {t("superadmin.themes.editor.useCurrent")}
                    </button>
                  </div>
                </div>
                <div className="mt-[12px] flex flex-col gap-[12px]">
                  {COLOR_KEYS.map((key) => (
                    <ColorField
                      key={key}
                      label={t(`superadmin.themes.colors.${audience}.${key}.label`)}
                      hint={t(`superadmin.themes.colors.${audience}.${key}.hint`)}
                      accent="teal"
                      value={draft.colors[key]}
                      onChange={(hex) => setColors({ [key]: hex })}
                    />
                  ))}
                </div>
                <div className="mt-[18px]">
                  <span className="block text-sm text-[#141B2E]">{t("superadmin.themes.editor.gradient")}</span>
                  <span className="block text-xs text-[#9AA3B2]">{t("superadmin.themes.editor.gradientHint")}</span>
                  <div className="mt-[8px] h-[10px] rounded-full" style={{ backgroundImage: gradientCss(draft.colors.gradient) }} />
                  <div className="mt-[10px] grid grid-cols-2 gap-[10px] sm:grid-cols-4">
                    {draft.colors.gradient.map((c, i) => (
                      <input
                        key={i}
                        type="color"
                        value={c.toLowerCase()}
                        aria-label={t("superadmin.themes.editor.gradientColour", { n: i + 1 })}
                        onChange={(e) => {
                          const gradient = [...draft.colors.gradient] as ThemeColors["gradient"];
                          gradient[i] = e.target.value.toUpperCase();
                          setColors({ gradient });
                        }}
                        className="h-[38px] w-full cursor-pointer rounded-[10px] border border-black/[0.1] bg-white p-[3px]"
                      />
                    ))}
                  </div>
                </div>
                {warnings.length > 0 && (
                  <ul className="mt-[14px] flex flex-col gap-[4px] rounded-[12px] border border-[#FBE7B3] bg-[#FFF3D6] p-[12px] text-xs leading-[18px] text-[#141B2E]">
                    {warnings.map((w) => (
                      <li key={w}>• {t(`superadmin.themes.warnings.${w}`)}</li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <div className="flex items-center justify-between gap-[12px]">
                  <div>
                    <h2 className="text-sm font-semibold text-[#141B2E]">{t("superadmin.themes.editor.banner")}</h2>
                    <p className="text-xs text-[#9AA3B2]">{t(`superadmin.themes.editor.bannerHint.${audience}`)}</p>
                  </div>
                  <Switch
                    on={draft.banner.enabled}
                    label={t("superadmin.themes.editor.showBanner")}
                    accent="teal"
                    onChange={() => setBanner({ enabled: !draft.banner.enabled })}
                  />
                </div>
                {draft.banner.enabled && (
                  <div className="mt-[12px] flex flex-col gap-[12px]">
                    <div className="flex gap-[10px]">
                      <input
                        value={draft.banner.emoji}
                        onChange={(e) => setBanner({ emoji: e.target.value })}
                        aria-label={t("superadmin.themes.editor.bannerEmoji")}
                        placeholder="🌙"
                        maxLength={16}
                        disabled={!!draft.banner.imageUrl}
                        title={draft.banner.imageUrl ? t("superadmin.themes.editor.pictureInstead") : undefined}
                        className={`${fixedInputClass("teal")} w-[64px] shrink-0 text-center disabled:bg-[#F1F4F8]`}
                      />
                      <div className="min-w-0 flex-1">
                        <textarea
                          value={draft.banner.text}
                          onChange={(e) => setBanner({ text: e.target.value })}
                          aria-label={t("superadmin.themes.editor.bannerMessage")}
                          rows={2}
                          maxLength={BANNER_TEXT_MAX}
                          placeholder={t("superadmin.themes.editor.bannerPlaceholder")}
                          className={textareaClass("teal")}
                        />
                        <p className="text-right text-xs text-[#9AA3B2]">
                          {draft.banner.text.length}/{BANNER_TEXT_MAX}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-[160px_minmax(0,1fr)]">
                      <input
                        value={draft.banner.linkLabel}
                        onChange={(e) => setBanner({ linkLabel: e.target.value })}
                        aria-label={t("superadmin.themes.editor.buttonLabel")}
                        maxLength={BANNER_LINK_LABEL_MAX}
                        placeholder={t("superadmin.themes.editor.buttonPlaceholder")}
                        className={inputClass("teal")}
                      />
                      <input
                        value={draft.banner.linkUrl}
                        onChange={(e) => setBanner({ linkUrl: e.target.value })}
                        aria-label={t("superadmin.themes.editor.buttonLink")}
                        placeholder={audience === "employer" ? "/employer/jobs or https://…" : "/jobseeker/jobs or https://…"}
                        className={inputClass("teal")}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-[10px]">
                      {draft.banner.imageUrl && (
                        <img
                          src={draft.banner.imageUrl}
                          alt={t("superadmin.themes.editor.bannerPicture")}
                          className="h-[40px] w-[40px] rounded-[10px] border border-black/[0.06] bg-[#F1F4F8] object-contain"
                        />
                      )}
                      <input
                        ref={imageInput}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => uploadImage(e.target.files?.[0])}
                      />
                      <button type="button" disabled={busy === "image"} onClick={() => imageInput.current?.click()} className={secondaryBtn}>
                        {busy === "image"
                          ? t("superadmin.themes.editor.uploading")
                          : draft.banner.imageUrl
                            ? t("superadmin.themes.editor.replacePicture")
                            : t("superadmin.themes.editor.addPicture")}
                      </button>
                      {draft.banner.imageUrl && (
                        <button
                          type="button"
                          disabled={busy === "image"}
                          onClick={removeImage}
                          className="text-sm text-red-500 hover:underline disabled:opacity-50"
                        >
                          {t("superadmin.themes.editor.removePicture")}
                        </button>
                      )}
                      <span className="text-xs text-[#9AA3B2]">{t("superadmin.themes.editor.pictureHint")}</span>
                    </div>
                  </div>
                )}
              </section>

              <section>
                <h2 className="text-sm font-semibold text-[#141B2E]">{t("superadmin.themes.editor.effect")}</h2>
                <p className="text-xs text-[#9AA3B2]">{t("superadmin.themes.editor.effectHint")}</p>
                <div className="mt-[10px] flex flex-wrap gap-[8px]">
                  {THEME_EFFECTS.map((e) => {
                    const on = draft.effect === e;
                    return (
                      <button
                        key={e}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setDraft({ ...draft, effect: e })}
                        className={`rounded-full border px-[14px] py-[7px] text-sm transition-colors ${
                          on
                            ? "border-brand-teal-dark bg-brand-teal-soft text-brand-teal-dark"
                            : "border-black/[0.1] bg-white text-[#4B5468] hover:bg-black/[0.03]"
                        }`}
                      >
                        {t(`superadmin.themes.effects.${e}`)}
                      </button>
                    );
                  })}
                </div>
                {draft.effect !== "none" && (
                  <div className="mt-[12px] flex flex-col gap-[8px] text-sm text-[#141B2E] sm:flex-row sm:gap-[20px]">
                    {(
                      [
                        ["landing", t("superadmin.themes.editor.landingOnly", { page: SIDE_PAGE[audience] })],
                        ["everywhere", t(`superadmin.themes.editor.everywhere.${audience}`)],
                      ] as const
                    ).map(([value, label]) => (
                      <label key={value} className="flex cursor-pointer items-center gap-[8px]">
                        <input
                          type="radio"
                          name="effect-scope"
                          checked={draft.effectScope === value}
                          onChange={() => setDraft({ ...draft, effectScope: value })}
                          className="accent-brand-teal-dark"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                )}
              </section>

              <div className="flex flex-col gap-[10px] border-t border-black/[0.06] pt-[18px]">
                {editorError && <p className="text-sm text-red-500">{editorError}</p>}
                {savedNote && !dirty && !editorError && (
                  <p className="text-sm text-brand-teal-dark">
                    {editing.isActive ? t("superadmin.themes.editor.savedLive") : t("superadmin.themes.editor.saved")}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-[8px]">
                  <button type="button" disabled={!dirty || busy === "save"} onClick={() => void save()} className={primaryBtn}>
                    {busy === "save" ? t("superadmin.themes.saving") : t("superadmin.themes.editor.save")}
                  </button>
                  <button type="button" disabled={busy !== null} onClick={() => previewOnSite(editing)} className={secondaryBtn}>
                    {dirty ? t("superadmin.themes.editor.saveAndPreview") : t("superadmin.themes.previewOnSite")}
                  </button>
                  {dirty && (
                    <button type="button" onClick={() => setDraft(toDraft(editing))} className="px-[8px] text-sm text-[#9AA3B2] hover:text-[#141B2E]">
                      {t("superadmin.themes.editor.undo")}
                    </button>
                  )}
                </div>
                {error && <p className="text-sm text-red-500">{error}</p>}
              </div>
            </div>
          </div>

          <div className="lg:sticky lg:top-[85px]">
            <p className="mb-[8px] text-xs text-[#9AA3B2]">{t("superadmin.themes.editor.livePreview")}</p>
            <ThemePreview audience={audience} draft={draft} />
          </div>
        </div>

        {confirmDiscard && (
          <Modal ariaLabel={t("superadmin.themes.discardTitle")} onClose={() => setConfirmDiscard(false)}>
            <h2 className="text-lg font-semibold text-[#141B2E]">{t("superadmin.themes.discardTitle")}</h2>
            <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">{t("superadmin.themes.discardBody", { name: editing.name })}</p>
            <div className="mt-[18px] flex flex-col gap-[8px]">
              <button
                type="button"
                onClick={closeEditor}
                className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-red-500 hover:bg-red-50"
              >
                {t("superadmin.themes.discard")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
              >
                {t("superadmin.themes.keepEditing")}
              </button>
            </div>
          </Modal>
        )}
      </SuperadminDashboardShell>
    );
  }

  // ---- List ---------------------------------------------------------------
  return (
    <SuperadminDashboardShell
      active="themes"
      heading={t("superadmin.nav.themes")}
      subheading={t("superadmin.themes.subheading")}
      headerAction={
        <button type="button" onClick={() => setAdding(true)} disabled={busy === "create"} className={primaryBtn}>
          <PlusIcon className="h-[12px] w-[12px]" />
          {busy === "create" ? t("superadmin.themes.adding") : t("superadmin.themes.add")}
        </button>
      }
    >
      <div role="tablist" aria-label={t("superadmin.themes.sideLabel")} className="inline-flex rounded-full bg-[#F1F4F8] p-[4px]">
        {(["employer", "jobseeker"] as const).map((a) => (
          <button
            key={a}
            type="button"
            role="tab"
            aria-selected={side === a}
            onClick={() => {
              setSide(a);
              setError(null);
            }}
            className={`rounded-full px-[16px] py-[8px] text-sm transition-colors ${
              side === a ? "bg-white text-brand-teal-dark shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-[#4B5468] hover:text-[#141B2E]"
            }`}
          >
            {sideLabel(a)}
          </button>
        ))}
      </div>

      <div className={`mt-[16px] ${gradientFrameClass("teal")}`} data-db="superadmin.themes">
        <div className="flex flex-wrap items-center gap-[14px] rounded-[19px] bg-white p-[16px] sm:p-[20px]">
          <Swatches colors={live?.colors ?? DEFAULT_THEME_COLORS[side]} size={24} />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-[#9AA3B2]">{t(`superadmin.themes.liveNow.${side}`)}</p>
            <p className="text-lg font-semibold text-[#141B2E]">{live ? live.name : t("superadmin.themes.currentDesign")}</p>
          </div>
          <a href={SIDE_PAGE[side]} target="_blank" rel="noreferrer" className={`text-sm hover:underline ${accentText}`}>
            {t("superadmin.themes.viewPage")}
          </a>
          {live && (
            <button type="button" disabled={busy !== null} onClick={() => setActive(live, false)} className={secondaryBtn}>
              {t("superadmin.themes.turnOff")}
            </button>
          )}
        </div>
      </div>

      {error && <p className="mt-[12px] text-sm text-red-500">{error}</p>}

      {sideThemes.length === 0 ? (
        <div className="mt-[20px] rounded-[18px] border border-dashed border-[#D7DCE4] bg-white/60 p-[28px] text-center">
          <p className="text-sm text-[#141B2E]">{t(`superadmin.themes.none.${side}`)}</p>
          <p className="mt-[4px] text-xs text-[#9AA3B2]">{t("superadmin.themes.noneHint")}</p>
          <button type="button" onClick={() => setAdding(true)} className={`${primaryBtn} mx-auto mt-[14px]`}>
            <PlusIcon className="h-[12px] w-[12px]" />
            {t("superadmin.themes.add")}
          </button>
        </div>
      ) : (
        <div className="mt-[20px] grid grid-cols-1 gap-[16px] lg:grid-cols-2">
          {sideThemes.map((th) => {
            const preset = findPreset(th.presetKey);
            return (
              <div key={th.id} className={gradientFrameClass("teal")}>
                <div className="flex flex-col gap-[12px] rounded-[19px] bg-white p-[16px]">
                  <div data-db="admin.theme" className="h-[8px] rounded-full" style={{ backgroundImage: gradientCss(th.colors.gradient) }} />
                  <div className="flex items-start gap-[12px]">
                    <div className="min-w-0 flex-1">
                      <p data-db="admin.theme" className="flex items-center gap-[8px] text-sm font-semibold text-[#141B2E]">
                        <span className="truncate">{th.name}</span>
                        {th.isActive && (
                          <span className="shrink-0 rounded-full bg-brand-teal-soft px-[8px] py-[2px] text-xs font-normal text-brand-teal-dark">
                            {t("superadmin.themes.live")}
                          </span>
                        )}
                      </p>
                      <p data-db="admin.theme" className="mt-[2px] text-xs text-[#9AA3B2]">
                        {preset ? t("superadmin.themes.readyMade", { name: presetName(preset.key) }) : t("superadmin.themes.custom")} ·{" "}
                        {t(`superadmin.themes.effects.${th.effect}`)} ·{" "}
                        {th.banner.enabled ? t("superadmin.themes.bannerOn") : t("superadmin.themes.noBanner")}
                      </p>
                    </div>
                    <Swatches colors={th.colors} />
                    <Switch
                      on={th.isActive}
                      label={t("superadmin.themes.liveSwitch", { name: th.name })}
                      accent="teal"
                      disabled={busy !== null}
                      onChange={() => (th.isActive ? setActive(th, false) : setConfirmOn(th))}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-[8px]">
                    <button type="button" onClick={() => openEditor(th)} className={secondaryBtn}>
                      {t("superadmin.themes.edit")}
                    </button>
                    <button type="button" disabled={busy !== null} onClick={() => previewOnSite(th)} className={secondaryBtn}>
                      {t("superadmin.themes.previewOnSite")}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => setConfirmDelete(th)}
                      className="ml-auto px-[8px] text-sm text-red-500 hover:underline disabled:opacity-50"
                    >
                      {t("superadmin.themes.delete")}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {adding && (
        <Modal ariaLabel={t(`superadmin.themes.addTitle.${side}`)} onClose={() => setAdding(false)} large>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t(`superadmin.themes.addTitle.${side}`)}</h2>
          <p className="mt-[4px] text-sm text-[#4B5468]">{t("superadmin.themes.addIntro")}</p>
          <div className="mt-[16px] grid grid-cols-1 gap-[10px] sm:grid-cols-2">
            {THEME_PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => create(p.key)}
                className="flex flex-col gap-[8px] rounded-[16px] border border-black/[0.08] bg-white p-[14px] text-left transition-colors hover:border-black/[0.2] hover:bg-black/[0.015]"
              >
                <div className="h-[6px] rounded-full" style={{ backgroundImage: gradientCss(p.colors[side].gradient) }} />
                <span className="flex items-center gap-[8px]">
                  <span aria-hidden className="text-lg leading-none">
                    {p.emoji}
                  </span>
                  <span className="min-w-0 flex-1 text-sm font-semibold text-[#141B2E]">{presetName(p.key)}</span>
                  <Swatches colors={p.colors[side]} size={14} />
                </span>
                <span className="text-xs leading-[17px] text-[#4B5468]">{t(`superadmin.themes.presets.${p.key}.description`)}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => create(null)}
              className="flex flex-col justify-center gap-[6px] rounded-[16px] border border-dashed border-[#D7DCE4] bg-white p-[14px] text-left transition-colors hover:border-black/[0.25]"
            >
              <span className="flex items-center gap-[8px] text-sm font-semibold text-[#141B2E]">
                <PlusIcon className="h-[12px] w-[12px]" />
                {t("superadmin.themes.fromScratch")}
              </span>
              <span className="text-xs leading-[17px] text-[#4B5468]">{t("superadmin.themes.fromScratchHint")}</span>
            </button>
          </div>
        </Modal>
      )}

      {confirmOn && (
        <Modal ariaLabel={t("superadmin.themes.turnOnTitle", { name: confirmOn.name })} onClose={() => setConfirmOn(null)}>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t("superadmin.themes.turnOnTitle", { name: confirmOn.name })}</h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">
            {live && live.id !== confirmOn.id
              ? t(`superadmin.themes.turnOnBodyReplace.${confirmOn.audience}`, { name: live.name })
              : t(`superadmin.themes.turnOnBody.${confirmOn.audience}`)}
          </p>
          <div className="mt-[18px] flex flex-col gap-[8px]">
            <button type="button" onClick={() => setActive(confirmOn, true)} className={primaryBtn}>
              {t("superadmin.themes.turnOn")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOn(null)}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("superadmin.themes.notYet")}
            </button>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Modal ariaLabel={t("superadmin.themes.deleteTitle", { name: confirmDelete.name })} onClose={() => setConfirmDelete(null)}>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t("superadmin.themes.deleteTitle", { name: confirmDelete.name })}</h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">
            {confirmDelete.isActive ? t(`superadmin.themes.deleteLive.${confirmDelete.audience}`) : t("superadmin.themes.cantUndo")}
          </p>
          <div className="mt-[18px] flex flex-col gap-[8px]">
            <button
              type="button"
              onClick={() => remove(confirmDelete)}
              className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-red-500 hover:bg-red-50"
            >
              {t("superadmin.themes.deleteConfirm")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(null)}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("superadmin.themes.keepIt")}
            </button>
          </div>
        </Modal>
      )}
    </SuperadminDashboardShell>
  );
}
