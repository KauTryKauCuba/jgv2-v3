import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { StackIcon } from "@/components/landing/icons";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { useClassDate } from "@/lib/use-class-date";
import { orpc } from "@/utils/orpc";

const CARDS = 3;
// v1's "scattered on a table" photos.
const TILT = ["-rotate-6", "rotate-3", "-rotate-2"];

/** v1's GigaLearn banner on the jobseeker's profile. Superadmin → GigaLearn switches it on. */
export function LearnProfileBanner() {
	const { t } = useTranslation("common");
	const { date } = useClassDate();
	const quiet = { meta: { suppressErrorToast: true } };
	const setting = useQuery({ ...orpc.learn.profileBanner.queryOptions(), ...quiet });
	const enabled = setting.data?.enabled ?? false;
	const classes = useQuery({ ...orpc.learn.publicList.queryOptions({ input: { limit: 100 } }), ...quiet, enabled });
	const next = (classes.data ?? []).filter((c) => c.startsAt && new Date(c.startsAt).getTime() >= Date.now()).slice(0, CARDS);
	const first = next[0];
	if (!enabled || !first?.startsAt) return null;
	return (
		<section className={`animate-fade-in-up ${gradientFrameClass("gold")}`}>
			<div className="flex items-center gap-[20px] overflow-hidden rounded-[19px] bg-white p-[16px] sm:p-[22px]">
				<div className="min-w-0 flex-1">
					<p data-db="learn.banner" className="text-xs text-brand-gold-dark">
						{t("gigalearn.banner.eyebrow")}
					</p>
					<p className="mt-[4px] text-base font-semibold text-[#141B2E]">{t("gigalearn.banner.title")}</p>
					<p className="mt-[4px] text-xs leading-[18px] text-[#4B5468]">{t("gigalearn.banner.body")}</p>
					<div className="mt-[14px] flex flex-wrap items-center gap-[12px]">
						<Link to="/jobseeker/gigalearn" className="flex h-[38px] items-center rounded-full bg-brand-gold px-[18px] text-sm text-[#141B2E] hover:opacity-90">
							{t("gigalearn.banner.button")}
						</Link>
						<span className="text-xs text-[#9AA3B2]">{t("gigalearn.banner.next", { date: date(first.startsAt) })}</span>
					</div>
				</div>
				<ul className="hidden shrink-0 items-center pr-[10px] lg:flex">
					{next.map((item, i) => (
						<li key={item.id} className={`${TILT[i % TILT.length]} ${i > 0 ? "-ml-[26px]" : ""} transition-transform hover:z-10 hover:rotate-0`}>
							<Link
								to="/jobseeker/gigalearn"
								search={{ class: item.id }}
								title={item.title}
								className="block w-[132px] rounded-[14px] bg-white p-[6px] shadow-[0_8px_22px_rgba(15,23,42,0.12)]"
							>
								<span className="block aspect-[4/3] overflow-hidden rounded-[10px] bg-brand-gold-soft">
									{item.imageUrl ? (
										<img src={item.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
									) : (
										<span className="flex h-full items-center justify-center text-brand-gold-dark">
											<StackIcon className="h-[20px] w-[20px]" />
										</span>
									)}
								</span>
								<span className="line-clamp-2 block px-[4px] pt-[6px] text-xs text-[#141B2E]">{item.title}</span>
							</Link>
						</li>
					))}
				</ul>
			</div>
		</section>
	);
}
