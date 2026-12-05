import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { UserSearchIcon } from "@/components/landing/icons";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

/**
 * "Let employers find me" on the jobseeker's My Profile: whether employers'
 * Search talent (v1's search-talent) can show them. On by default, like the
 * redesign's "discoverable" setting (jobseeker.discoverable / setDiscoverable).
 */
export function DiscoverableCard() {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const query = useQuery(orpc.jobseeker.discoverable.queryOptions());
	const mutation = useMutation({ ...orpc.jobseeker.setDiscoverable.mutationOptions(), meta: { suppressErrorToast: true } });
	const [override, setOverride] = useState<boolean | null>(null);
	const [error, setError] = useState<string | null>(null);
	const enabled = override ?? query.data?.enabled ?? true;

	async function toggle() {
		const next = !enabled;
		setOverride(next);
		setError(null);
		try {
			await mutation.mutateAsync({ enabled: next });
			void queryClient.invalidateQueries({ queryKey: orpc.jobseeker.discoverable.key() });
		} catch {
			setOverride(!next);
			setError(t("discoverable.error"));
		}
	}

	return (
		<div className={`animate-fade-in-up ${gradientFrameClass("gold")}`}>
			<div className="flex items-start gap-[12px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
				<span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-brand-gold-soft text-brand-gold-dark">
					<UserSearchIcon className="h-[16px] w-[16px]" />
				</span>
				<div className="min-w-0 flex-1">
					<p data-db="talent.discoverable" className="text-sm text-[#141B2E]">
						{t("discoverable.title")}
					</p>
					<p className="mt-[2px] text-xs text-[#4B5468]">{t("discoverable.body")}</p>
					{error && <p className="mt-[6px] text-xs text-red-500">{error}</p>}
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={enabled}
					aria-label={t("discoverable.title")}
					disabled={mutation.isPending || query.isPending}
					onClick={toggle}
					className={`relative mt-[4px] h-[24px] w-[42px] shrink-0 rounded-full transition-colors disabled:opacity-60 ${
						enabled ? "bg-brand-gold-dark" : "bg-[#D7DCE4]"
					}`}
				>
					<span
						className={`absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-[left] ${
							enabled ? "left-[21px]" : "left-[3px]"
						}`}
					/>
				</button>
			</div>
		</div>
	);
}
