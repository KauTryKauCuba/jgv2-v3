import { useTranslation } from "react-i18next";
import { XIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { formatSen } from "@/lib/money";
import { useClassDate } from "@/lib/use-class-date";
import type { LearnClassItem } from "./types";

/** Everything about a class, and the button to ask to join (`action`). */
export function LearnClassDetails({ item, action, onClose }: { item: LearnClassItem; action?: React.ReactNode; onClose: () => void }) {
	const { t } = useTranslation("common");
	const { range } = useClassDate();
	const facts: [string, string | null][] = [
		[t("gigalearn.when"), range(item.startsAt, item.endsAt)],
		[t("gigalearn.where"), item.location],
		[t("gigalearn.duration"), item.duration],
		[t("gigalearn.level"), item.level ? t(`gigalearn.levels.${item.level}`) : null],
		[t("gigalearn.price"), item.priceSen ? formatSen(item.priceSen) : t("gigalearn.free")],
	];
	return (
		<Modal large onClose={onClose} ariaLabel={item.title}>
			{item.imageUrl && <img src={item.imageUrl} alt="" className="mb-[14px] aspect-[16/9] w-full rounded-[14px] object-cover" />}
			<div className="flex items-start gap-[10px]">
				<h2 className="min-w-0 flex-1 text-base font-semibold text-[#141B2E]">{item.title}</h2>
				<button type="button" onClick={onClose} aria-label={t("gigalearn.close")} className="shrink-0 p-[4px] text-[#9AA3B2] hover:text-[#141B2E]">
					<XIcon className="h-[12px] w-[12px]" />
				</button>
			</div>
			{(item.providerName || item.providerLogoUrl) && (
				<div className="mt-[6px] flex items-center gap-[8px] text-xs text-[#4B5468]">
					{item.providerLogoUrl && <img src={item.providerLogoUrl} alt="" className="h-[24px] w-[24px] rounded-[6px] object-contain" />}
					{item.providerName && t("gigalearn.by", { name: item.providerName })}
				</div>
			)}
			<dl className="mt-[14px] grid grid-cols-1 gap-x-[20px] gap-y-[10px] rounded-[14px] bg-[#F8FAFB] p-[14px] sm:grid-cols-2">
				{facts
					.filter(([, value]) => value)
					.map(([label, value]) => (
						<div key={label}>
							<dt className="text-xs text-[#9AA3B2]">{label}</dt>
							<dd className="text-sm text-[#141B2E]">{value}</dd>
						</div>
					))}
			</dl>
			{item.description && <p className="mt-[14px] whitespace-pre-wrap text-sm leading-[22px] text-[#4B5468]">{item.description}</p>}
			{item.speakers.length > 0 && (
				<>
					<p className="mt-[16px] text-xs text-[#4B5468]">{t("gigalearn.speakers")}</p>
					<ul className="mt-[8px] grid grid-cols-1 gap-[8px] sm:grid-cols-2">
						{item.speakers.map((s) => (
							<li key={s.id} className="flex items-center gap-[10px]">
								{s.photoUrl ? (
									<img src={s.photoUrl} alt="" className="h-[40px] w-[40px] shrink-0 rounded-full object-cover" />
								) : (
									<span className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full bg-brand-gold-soft text-sm text-brand-gold-dark">
										{s.name.charAt(0).toUpperCase()}
									</span>
								)}
								<span className="min-w-0">
									<span className="block truncate text-sm text-[#141B2E]">{s.name}</span>
									{s.title && <span className="block truncate text-xs text-[#9AA3B2]">{s.title}</span>}
								</span>
							</li>
						))}
					</ul>
				</>
			)}
			{action && <div className="mt-[20px]">{action}</div>}
		</Modal>
	);
}
