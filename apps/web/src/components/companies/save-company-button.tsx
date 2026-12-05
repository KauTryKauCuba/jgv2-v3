import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { HeartIcon } from "@/components/landing/icons";
import { orpc, queryClient } from "@/utils/orpc";

/**
 * The heart that saves / un-saves a company (v1's bookmark_company), the
 * same as SaveJobButton for jobs: flips at once, flips back if it fails.
 * `variant="icon"` is the circle for cards; `variant="pill"` adds a label.
 * Safe inside a clickable card: it never triggers the card.
 */
export function SaveCompanyButton({
  companyId,
  initialSaved,
  variant = "icon",
  onChange,
  className = "",
}: {
  companyId: string;
  initialSaved: boolean;
  variant?: "icon" | "pill";
  onChange?: (saved: boolean) => void;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const [saved, setSaved] = useState(initialSaved);
  const save = useMutation({ ...orpc.companies.bookmark.save.mutationOptions(), meta: { suppressErrorToast: true } });
  const unsave = useMutation({ ...orpc.companies.bookmark.unsave.mutationOptions(), meta: { suppressErrorToast: true } });
  const busy = save.isPending || unsave.isPending;

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    const next = !saved;
    setSaved(next);
    try {
      await (next ? save : unsave).mutateAsync({ companyId });
      queryClient.invalidateQueries({ queryKey: orpc.companies.bookmark.key() });
      onChange?.(next);
    } catch {
      setSaved(!next);
    }
  }

  const label = saved ? t("companies.saveCompany.remove") : t("companies.saveCompany.save");
  const tone = saved ? "text-[#E5484D]" : "text-[#4B5468]";

  if (variant === "pill") {
    return (
      <button
        type="button"
        data-db="jobseeker.companies.save"
        onClick={toggle}
        aria-pressed={saved}
        aria-label={label}
        className={`flex h-[36px] items-center gap-[8px] rounded-full border border-black/[0.1] bg-white px-[14px] text-sm text-[#141B2E] transition-colors hover:bg-black/[0.03] ${className}`}
      >
        <HeartIcon filled={saved} className={`h-[14px] w-[14px] ${tone}`} />
        {saved ? t("companies.saveCompany.saved") : t("companies.saveCompany.saveShort")}
      </button>
    );
  }

  return (
    <button
      type="button"
      data-db="jobseeker.companies.save"
      onClick={toggle}
      aria-pressed={saved}
      aria-label={label}
      title={label}
      className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border border-black/[0.1] bg-white transition-colors hover:bg-black/[0.03] ${className}`}
    >
      <HeartIcon filled={saved} className={`h-[15px] w-[15px] ${tone}`} />
    </button>
  );
}

/**
 * The signed-in jobseeker's saved company ids, or null when the hearts
 * shouldn't show (signed out, or not a jobseeker).
 */
export function useSavedCompanyIds(isJobseeker: boolean): Set<string> | null {
  const { data } = useQuery({
    ...orpc.companies.bookmark.ids.queryOptions(),
    enabled: isJobseeker,
    meta: { suppressErrorToast: true },
  });
  return isJobseeker && data ? new Set(data) : null;
}
