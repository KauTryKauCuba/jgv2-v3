import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useClassDate } from "@/lib/use-class-date";
import { LearnClassCard } from "./class-card";
import type { LearnClassItem } from "./types";

/** v1's Explore Classes: category pills, then the classes by the month they start. */
export function ExploreClasses({
	classes,
	categories,
	onOpen,
	renderAction,
}: {
	classes: LearnClassItem[];
	categories: { id: string; name: string }[];
	onOpen: (item: LearnClassItem) => void;
	renderAction: (item: LearnClassItem) => React.ReactNode;
}) {
	const { t } = useTranslation("common");
	const { month } = useClassDate();
	const [picked, setPicked] = useState("all");
	const used = categories.filter((c) => classes.some((item) => item.category === c.id));
	const active = used.some((c) => c.id === picked) ? picked : "all";
	// The list comes soonest first, so the months do too.
	const months = useMemo(() => {
		const groups = new Map<string, { label: string | null; items: LearnClassItem[] }>();
		for (const item of classes) {
			if (active !== "all" && item.category !== active) continue;
			const key = item.startsAt?.slice(0, 7) ?? "";
			const group = groups.get(key) ?? { label: item.startsAt, items: [] };
			group.items.push(item);
			groups.set(key, group);
		}
		return [...groups.entries()];
	}, [classes, active]);

	return (
		<div data-db="learn.explore">
			{used.length > 1 && (
				<div className="mb-[18px] flex flex-wrap gap-[6px]">
					{[{ id: "all", name: t("gigalearn.allCategories") }, ...used].map((c) => (
						<button
							key={c.id}
							type="button"
							aria-pressed={c.id === active}
							onClick={() => setPicked(c.id)}
							className="rounded-full border border-black/[0.08] bg-white px-[14px] py-[7px] text-sm text-[#4B5468] hover:bg-black/[0.03] aria-pressed:border-brand-gold-dark aria-pressed:bg-brand-gold-soft aria-pressed:text-brand-gold-dark"
						>
							{c.name}
						</button>
					))}
				</div>
			)}
			{months.length === 0 ? (
				<p className="rounded-[14px] bg-white/70 p-[18px] text-center text-sm text-[#9AA3B2]">{t("gigalearn.noClasses")}</p>
			) : (
				<div className="flex flex-col gap-[26px]">
					{months.map(([key, group]) => (
						<section key={key}>
							<h3 className="mb-[12px] text-sm font-semibold text-[#141B2E]">{group.label ? month(group.label) : t("gigalearn.dateTba")}</h3>
							<div className="grid grid-cols-1 gap-[14px] sm:grid-cols-2 2xl:grid-cols-3">
								{group.items.map((item) => (
									<LearnClassCard key={item.id} item={item} onOpen={() => onOpen(item)}>
										{renderAction(item)}
									</LearnClassCard>
								))}
							</div>
						</section>
					))}
				</div>
			)}
		</div>
	);
}
