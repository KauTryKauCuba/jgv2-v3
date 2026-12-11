import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { BoltIcon } from "@/components/landing/icons";
import { orpc } from "@/utils/orpc";

/** Is the Job Bonanza campaign on? (Superadmin → Job Bonanza.) */
export function useBonanzaOn() {
	const query = useQuery({ ...orpc.bonanza.status.queryOptions(), staleTime: 5 * 60_000, meta: { suppressErrorToast: true } });
	return query.data?.enabled ?? false;
}

/** v1's badge on a campaign job — only while the campaign is on. */
export function BonanzaBadge({ className = "" }: { className?: string }) {
	const { t } = useTranslation("common");
	if (!useBonanzaOn()) return null;
	return (
		<span
			data-db="job.isBonanza"
			className={`inline-flex items-center gap-[4px] rounded-full bg-brand-gold px-[10px] py-[3px] text-xs text-[#141B2E] ${className}`}
		>
			<BoltIcon className="h-[11px] w-[11px]" />
			{t("bonanza.badge")}
		</span>
	);
}
