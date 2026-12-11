import { useTranslation } from "react-i18next";

/** Dates in the reader's language: "11 Dec 2026", and with the time "11 Dec 2026, 3:30 pm". */
export function useDateFormat() {
	const { i18n } = useTranslation("common");
	const tag = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";
	return {
		date: (iso: string) => new Date(iso).toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric" }),
		dateTime: (iso: string) =>
			new Date(iso).toLocaleString(tag, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }),
	};
}
