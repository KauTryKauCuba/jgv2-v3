import { useTranslation } from "react-i18next";
import { CopyIcon } from "@/components/landing/icons";
import { copyText } from "@/lib/copy-text";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { referralLink } from "@/lib/referral-code";

/** A referral code with its link, ready to share. */
export function ReferralCodeCard({
	accent,
	code,
	title,
	hint,
	db,
	shareText,
	action,
}: {
	accent: "teal" | "gold";
	code: string;
	title: string;
	hint: string;
	/** Development-only DB map key. */
	db: string;
	shareText: string;
	action?: React.ReactNode;
}) {
	const { t } = useTranslation("common");
	const gold = accent === "gold";
	const link = referralLink(code);
	const button = `flex h-[38px] items-center justify-center gap-[6px] rounded-full px-[16px] text-sm ${
		gold ? "border border-brand-gold-dark text-brand-gold-dark hover:bg-brand-gold-soft" : "border border-brand-teal-dark text-brand-teal-dark hover:bg-brand-teal-soft"
	}`;
	return (
		<div className={`animate-fade-in-up ${gradientFrameClass(accent)}`}>
			<div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
				<div className="flex flex-wrap items-center gap-[8px]">
					<p className="text-sm text-[#141B2E]">{title}</p>
					{action && <div className="ml-auto">{action}</div>}
				</div>
				<p className="mt-[2px] text-xs text-[#4B5468]">{hint}</p>
				<div className="mt-[14px] flex flex-col gap-[10px] sm:flex-row sm:items-center">
					<span
						data-db={db}
						className={`flex h-[52px] items-center justify-center rounded-[14px] border border-dashed px-[22px] font-mono text-xl font-semibold tracking-[0.06em] text-[#141B2E] ${
							gold ? "border-brand-gold-dark/50 bg-brand-gold-soft" : "border-brand-teal-dark/50 bg-brand-teal-soft"
						}`}
					>
						{code}
					</span>
					<div className="flex flex-wrap gap-[8px]">
						<button type="button" onClick={() => copyText(code)} className={button}>
							<CopyIcon className="h-[14px] w-[14px]" />
							{t("referrals.copyCode")}
						</button>
						<button type="button" onClick={() => copyText(link)} className={button}>
							<CopyIcon className="h-[14px] w-[14px]" />
							{t("referrals.copyLink")}
						</button>
						<a
							href={`https://wa.me/?text=${encodeURIComponent(`${shareText} ${link}`)}`}
							target="_blank"
							rel="noopener noreferrer"
							className={button}
						>
							{t("referrals.whatsapp")}
						</a>
					</div>
				</div>
				<p className="mt-[10px] break-all text-xs text-[#9AA3B2]">{link}</p>
			</div>
		</div>
	);
}
