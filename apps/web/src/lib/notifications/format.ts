import { formatNotificationParams } from "@jobgiga-app/api/shared/notifications";
import type { TFunction } from "i18next";

// Shared by the bell and the full Notifications page.

export type NotificationItem = {
	id: string;
	type: string | null;
	title: string;
	message: string;
	params: Record<string, string | number>;
	link: string | null;
	isRead: boolean;
	createdAt: string;
};

/** The message in the page's language; types this build doesn't know show their stored English text. */
export function notificationText(t: TFunction, item: NotificationItem, locale: string) {
	if (!item.type) return { title: item.title, body: item.message };
	const values = formatNotificationParams(item.params, locale);
	return {
		title: t(`notifications.kinds.${item.type}.title`, { ...values, defaultValue: item.title }),
		body: t(`notifications.kinds.${item.type}.body`, { ...values, defaultValue: item.message }),
	};
}

export function timeAgo(iso: string, now: number, t: TFunction, locale: string) {
	const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
	if (minutes < 1) return t("notifications.justNow");
	if (minutes < 60) return t("notifications.minutesAgo", { count: minutes });
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return t("notifications.hoursAgo", { count: hours });
	const days = Math.floor(hours / 24);
	if (days < 7) return t("notifications.daysAgo", { count: days });
	return new Date(iso).toLocaleDateString(locale === "ms" ? "ms-MY" : "en-GB", { day: "numeric", month: "short" });
}

/** v1's notification categories (lib/notification-categories.ts), for v3's message types. */
export type NotificationCategory = "applications" | "jobAlerts" | "adsCompany" | "rewards" | "system";

export function notificationCategory(type: string | null): NotificationCategory {
	const t = type ?? "";
	if (t === "job_alert") return "jobAlerts";
	if (t.startsWith("company_ad_") || t.startsWith("job_ad_") || t.startsWith("ssm_")) return "adsCompany";
	if (t.startsWith("campaign_")) return "rewards";
	if (t === "superadmin_added" || t === "") return "system";
	return "applications";
}
