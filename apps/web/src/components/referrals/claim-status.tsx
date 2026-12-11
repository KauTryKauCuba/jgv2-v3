import type { ClaimStatusKey } from "@jobgiga-app/api/shared/referrals";
import { useTranslation } from "react-i18next";

const TONE: Record<ClaimStatusKey, string> = {
	awaiting_invoice: "bg-[#FFF3D6] text-[#A67C00]",
	pending_review: "bg-[#FFF3D6] text-[#A67C00]",
	needs_revision: "bg-[#FDECEC] text-[#C0362C]",
	sent_to_finance: "bg-brand-teal-soft text-brand-teal-dark",
	paid: "bg-[#E7F6EC] text-[#2F9E56]",
	rejected: "bg-[#FDECEC] text-[#C0362C]",
};

/** Where a commission request has got to. */
export function ClaimStatusPill({ status, db }: { status: ClaimStatusKey; db?: string }) {
	const { t } = useTranslation("common");
	return (
		<span data-db={db} className={`rounded-full px-[9px] py-[3px] text-xs ${TONE[status] ?? "bg-[#F1F4F8] text-[#4B5468]"}`}>
			{t(`referrals.claimStatus.${status}`)}
		</span>
	);
}
