import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { GridIcon } from "./icons";
import { PosterGeneratorTeaser } from "./poster-generator-teaser";
import { ReferralTeaser } from "./referral-teaser";

/**
 * The redesign's ToolsMenu: the navbar's "Tools" button for Owners and
 * Admins inside the dashboard — a dropdown with the Poster generator and
 * Refer a company cards. Same circle-button-plus-dropdown as the
 * notification bell, so they read as a set.
 */
export function ToolsMenu() {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div ref={ref} className="relative flex">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t("tools.label")}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex h-[38px] w-[38px] items-center justify-center rounded-full border border-black/[0.1] text-[#141B2E] hover:bg-black/[0.03]"
      >
        <GridIcon className="h-[16px] w-[16px]" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-[calc(100%+8px)] right-0 z-30 flex max-h-[calc(100vh-100px)] w-[460px] max-w-[calc(100vw-32px)] flex-col gap-[10px] overflow-y-auto rounded-[14px] border border-black/[0.06] bg-[#F8FAFB] p-[10px] shadow-[0_8px_24px_rgba(0,0,0,0.1)]"
        >
          {/* Navigates away, so the menu closes on click. */}
          <div onClick={() => setOpen(false)}>
            <PosterGeneratorTeaser layout="landscape" />
          </div>
          {/* Shows its "coming soon" note in place — stays open so it's visible. */}
          <ReferralTeaser layout="landscape" />
        </div>
      )}
    </div>
  );
}
