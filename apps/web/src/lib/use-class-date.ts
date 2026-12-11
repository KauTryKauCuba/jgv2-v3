import { useTranslation } from "react-i18next";
import { useDateFormat } from "./use-date-format";

/**
 * A GigaLearn class's date: "18 Dec 2026, 8:00 pm – 10:00 pm". Its times are
 * wall-clock ones ("2026-12-18T20:00", no time zone), so they read the same
 * everywhere.
 */
export function useClassDate() {
	const { t, i18n } = useTranslation("common");
	const { dateTime, date } = useDateFormat();
	const tag = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";
	const time = (iso: string) => new Date(iso).toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit", hour12: true });
	return {
		date,
		month: (iso: string) => new Date(iso).toLocaleDateString(tag, { month: "long", year: "numeric" }),
		range(startsAt: string | null, endsAt: string | null) {
			if (!startsAt) return t("gigalearn.dateTba");
			if (!endsAt) return dateTime(startsAt);
			return startsAt.slice(0, 10) === endsAt.slice(0, 10) ? `${dateTime(startsAt)} – ${time(endsAt)}` : `${dateTime(startsAt)} – ${dateTime(endsAt)}`;
		},
		/** "Starts tomorrow". */
		startsIn(startsAt: string | null) {
			if (!startsAt) return t("gigalearn.dateTba");
			const start = new Date(startsAt);
			if (start.getTime() <= Date.now()) return t("gigalearn.now");
			const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
			const days = Math.round((midnight(start) - midnight(new Date())) / 86_400_000);
			return days === 0 ? t("gigalearn.today") : t("gigalearn.inDays", { count: days });
		},
	};
}
