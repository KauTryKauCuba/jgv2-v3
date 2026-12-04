import { cssVarsToText, effectPalette, type ThemeAudience, themeCssVars } from "@jobgiga-app/api/shared/site-themes";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { orpc } from "@/utils/orpc";
import { SiteThemeBanner } from "./site-theme-banner";
import { SiteThemeEffects } from "./site-theme-effects";

// The superadmin's "Preview on site": the theme id, kept in their browser
// (the redesign's jg_theme_preview cookie). The server shows it to admins only.
export const THEME_PREVIEW_KEY = "jg-theme-preview";
const bannerStorageKey = (audience: ThemeAudience) => `jg-theme-banner-${audience}`;

export function readThemePreview(): string | null {
  try {
    return localStorage.getItem(THEME_PREVIEW_KEY);
  } catch {
    return null;
  }
}

/** Which side a page belongs to: the employer and jobseeker areas, and team invites (employer). */
function audienceFor(pathname: string): ThemeAudience | null {
  if (pathname === "/employer" || pathname.startsWith("/employer/") || pathname.startsWith("/invite/")) return "employer";
  if (pathname === "/jobseeker" || pathname.startsWith("/jobseeker/")) return "jobseeker";
  return null;
}

/**
 * The redesign's SiteThemeLayer, mounted once in the root route (v3 has no
 * per-side layout): the side's live theme (or an admin's preview) overrides
 * the brand colour variables for the whole document, and adds the banner
 * above the page and the effect. Renders nothing with no theme on, so the
 * page is exactly the default design.
 */
export function SiteThemeLayer() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const audience = audienceFor(pathname);
  if (!audience) return null;
  return <SideTheme key={audience} audience={audience} />;
}

function SideTheme({ audience }: { audience: ThemeAudience }) {
  const [previewId] = useState(readThemePreview);
  const themeQuery = useQuery({
    ...orpc.site.theme.queryOptions({ input: { audience, previewId } }),
    staleTime: 60_000,
    meta: { suppressErrorToast: true },
  });
  const resolved = themeQuery.data;
  if (!resolved) return null;
  const { theme, preview, version } = resolved;
  const showBanner = theme.banner.enabled && !!theme.banner.text;

  return (
    <>
      {/* Every value is a checked #RRGGBB colour (see themeCssVars), so this is safe to inline. */}
      <style>{`:root{${cssVarsToText(themeCssVars(audience, theme.colors))}}`}</style>
      {preview && <ThemePreviewBar name={theme.name} live={theme.isActive} />}
      {showBanner && (
        <SiteThemeBanner
          // Remount (re-open) when the superadmin changes the theme.
          key={version}
          banner={theme.banner}
          storageKey={bannerStorageKey(audience)}
          version={preview ? null : version}
        />
      )}
      <SiteThemeEffects
        effect={theme.effect}
        scope={theme.effectScope}
        audience={audience}
        palette={effectPalette(theme.colors)}
        main={theme.colors.main}
      />
    </>
  );
}

/** The redesign's SiteThemePreviewBar: shown only to a superadmin previewing a theme on the real site. */
function ThemePreviewBar({ name, live }: { name: string; live: boolean }) {
  const { t } = useTranslation("common");
  return (
    <div className="relative z-[22] bg-[#141B2E] text-white">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-center gap-x-[12px] gap-y-[6px] px-[16px] py-[8px] text-xs">
        <span>
          {t("siteTheme.previewing")} <span className="font-semibold">{name}</span>
          {live ? ` ${t("siteTheme.previewLive")}` : ` — ${t("siteTheme.previewOnlyYou")}`}
        </span>
        <Link to="/superadmin/themes" className="text-white/80 underline hover:text-white">
          {t("siteTheme.backToThemes")}
        </Link>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.removeItem(THEME_PREVIEW_KEY);
            } catch {
              // Nothing stored.
            }
            // Show the live theme (or the default design) again.
            window.location.reload();
          }}
          className="rounded-full bg-white px-[12px] py-[3px] text-[#141B2E] hover:opacity-90"
        >
          {t("siteTheme.exitPreview")}
        </button>
      </div>
    </div>
  );
}
