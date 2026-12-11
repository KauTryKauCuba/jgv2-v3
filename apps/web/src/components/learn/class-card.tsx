import type { LearnClassItem } from "./types";
import { useTranslation } from "react-i18next";
import { CalendarIcon, FlagIcon, StackIcon } from "@/components/landing/icons";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { formatSen } from "@/lib/money";
import { useClassDate } from "@/lib/use-class-date";

/** One GigaLearn class: its picture, when and where, and whatever's below. */
export function LearnClassCard({
	item,
	label,
	onOpen,
	children,
}: {
	item: LearnClassItem;
	/** A chip on the picture. */
	label?: React.ReactNode;
	onOpen: () => void;
	children?: React.ReactNode;
}) {
	const { t } = useTranslation("common");
	const { range } = useClassDate();
	return (
		<article className={`h-full ${gradientFrameClass("gold")}`}>
			<div className="flex h-full flex-col overflow-hidden rounded-[19px] bg-white">
				<button type="button" onClick={onOpen} className="relative block aspect-[16/9] w-full bg-brand-gold-soft text-left" aria-label={item.title}>
					{item.imageUrl ? (
						<img src={item.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
					) : (
						<span className="flex h-full items-center justify-center text-brand-gold-dark">
							<StackIcon className="h-[28px] w-[28px]" />
						</span>
					)}
					{label && <span className="absolute left-[10px] top-[10px]">{label}</span>}
					{item.badge && (
						<span className="absolute right-[10px] top-[10px] rounded-full bg-white/90 px-[10px] py-[3px] text-xs text-[#141B2E]">{item.badge}</span>
					)}
				</button>
				<div className="flex flex-1 flex-col p-[16px]">
					<button type="button" onClick={onOpen} data-db="learn.class" className="text-left text-sm font-semibold text-[#141B2E] hover:underline">
						{item.title}
					</button>
					<div className="mt-[8px] flex flex-col gap-[4px] text-xs text-[#4B5468]">
						<span className="flex items-center gap-[6px]">
							<CalendarIcon className="h-[12px] w-[12px] shrink-0 text-brand-gold-dark" />
							{range(item.startsAt, item.endsAt)}
						</span>
						{item.location && (
							<span className="flex items-center gap-[6px]">
								<FlagIcon className="h-[12px] w-[12px] shrink-0 text-brand-gold-dark" />
								<span className="truncate">{item.location}</span>
							</span>
						)}
					</div>
					<div className="mt-[10px] flex flex-wrap gap-[6px] text-xs">
						<span className="rounded-full bg-brand-gold-soft px-[10px] py-[3px] text-brand-gold-dark">
							{item.priceSen ? formatSen(item.priceSen) : t("gigalearn.free")}
						</span>
						{item.level && <span className="rounded-full bg-[#F1F4F8] px-[10px] py-[3px] text-[#4B5468]">{t(`gigalearn.levels.${item.level}`)}</span>}
						{item.duration && <span className="rounded-full bg-[#F1F4F8] px-[10px] py-[3px] text-[#4B5468]">{item.duration}</span>}
					</div>
					{children && <div className="mt-auto pt-[14px]">{children}</div>}
				</div>
			</div>
		</article>
	);
}

export function LearnChip({ tone, children }: { tone: "gold" | "green" | "red" | "grey"; children: React.ReactNode }) {
	const color = {
		gold: "bg-[#FFF3D6] text-[#A67C00]",
		green: "bg-[#E7F6EC] text-[#2F9E56]",
		red: "bg-[#FDECEC] text-[#C0362C]",
		grey: "bg-white text-[#4B5468]",
	}[tone];
	return <span className={`rounded-full px-[10px] py-[3px] text-xs shadow-sm ${color}`}>{children}</span>;
}
