import { formatNotificationParams } from "@jobgiga-app/api/shared/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { orpc } from "@/utils/orpc";
import { BellIcon } from "./icons";

// How often the bell re-checks while the tab is open (it also re-checks
// whenever the tab regains focus).
const POLL_INTERVAL_MS = 30_000;

type Audience = "employer" | "jobseeker";

function timeAgo(iso: string, now: number, t: TFunction, locale: string) {
	const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
	if (minutes < 1) return t("notifications.justNow");
	if (minutes < 60) return t("notifications.minutesAgo", { count: minutes });
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return t("notifications.hoursAgo", { count: hours });
	const days = Math.floor(hours / 24);
	if (days < 7) return t("notifications.daysAgo", { count: days });
	return new Date(iso).toLocaleDateString(locale === "ms" ? "ms-MY" : "en-GB", { day: "numeric", month: "short" });
}

/**
 * The redesign's NotificationBell: unread count badge, a dropdown of the
 * latest notifications for the side of the app the person is on, and
 * "Mark all read". Polls every 30s and on tab focus. Each message shows in
 * the page's language; ones this build doesn't know show their stored text.
 */
export function NotificationBell({ audience }: { audience: Audience }) {
	const { t, i18n } = useTranslation("common");
	const locale = i18n.resolvedLanguage === "ms" ? "ms" : "en";
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);
	const accent = audience === "jobseeker" ? "gold" : "teal";

	const listOptions = orpc.notifications.list.queryOptions({ input: { audience } });
	const { data, isPending, dataUpdatedAt, refetch } = useQuery({
		...listOptions,
		refetchInterval: POLL_INTERVAL_MS,
		refetchOnWindowFocus: true,
		// Offline or a blip — keep showing what we had; the next poll retries.
		meta: { suppressErrorToast: true },
		retry: false,
	});
	const items = data?.items ?? [];
	const unreadCount = data?.unreadCount ?? 0;

	const markRead = useMutation(
		orpc.notifications.markRead.mutationOptions({
			// Optimistic — the badge clears immediately; the server catches up.
			onMutate: async (input) => {
				await queryClient.cancelQueries({ queryKey: listOptions.queryKey });
				const previous = queryClient.getQueryData(listOptions.queryKey);
				queryClient.setQueryData(listOptions.queryKey, (old) => {
					if (!old) return old;
					const ids = input.ids ? new Set(input.ids) : null;
					let cleared = 0;
					const next = old.items.map((n) => {
						if (n.isRead || (ids && !ids.has(n.id))) return n;
						cleared++;
						return { ...n, isRead: true };
					});
					return { items: next, unreadCount: ids ? Math.max(0, old.unreadCount - cleared) : 0 };
				});
				return { previous };
			},
			onError: (_err, _input, ctx) => {
				if (ctx?.previous) queryClient.setQueryData(listOptions.queryKey, ctx.previous);
			},
			meta: { suppressErrorToast: true },
		}),
	);

	useEffect(() => {
		function handleClick(e: MouseEvent) {
			if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
		}
		document.addEventListener("mousedown", handleClick);
		return () => document.removeEventListener("mousedown", handleClick);
	}, []);

	function openItem(item: (typeof items)[number]) {
		if (!item.isRead) markRead.mutate({ audience, ids: [item.id] });
		setOpen(false);
		if (item.link) navigate({ href: item.link });
	}

	function text(item: (typeof items)[number]) {
		if (!item.type) return { title: item.title, body: item.message };
		const values = formatNotificationParams(item.params, locale);
		return {
			title: t(`notifications.kinds.${item.type}.title`, { ...values, defaultValue: item.title }),
			body: t(`notifications.kinds.${item.type}.body`, { ...values, defaultValue: item.message }),
		};
	}

	const accentText = accent === "gold" ? "text-brand-gold-dark" : "text-brand-teal-dark";
	const unreadDot = accent === "gold" ? "bg-brand-gold-dark" : "bg-brand-teal-dark";
	const now = dataUpdatedAt || Date.now();

	return (
		<div ref={ref} className="relative flex" data-db="notifications.bell">
			<button
				type="button"
				onClick={() => {
					setOpen((o) => !o);
					if (!open) refetch();
				}}
				aria-label={unreadCount > 0 ? t("notifications.bellUnread", { count: unreadCount }) : t("notifications.title")}
				aria-expanded={open}
				aria-haspopup="menu"
				// Same circle as the navbar's Sign out button, so the two read as a pair.
				className="relative flex h-[38px] w-[38px] items-center justify-center rounded-full border border-black/[0.1] text-[#141B2E] hover:bg-black/[0.03]"
			>
				<BellIcon className="h-[16px] w-[16px]" />
				{unreadCount > 0 && (
					<span className="absolute -top-[3px] -right-[3px] flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#E5484D] px-[4px] text-[10px] leading-none text-white ring-2 ring-white">
						{unreadCount > 9 ? "9+" : unreadCount}
					</span>
				)}
			</button>

			{open && (
				<div
					role="menu"
					className="absolute top-[calc(100%+8px)] right-0 z-30 flex w-[340px] max-w-[calc(100vw-32px)] flex-col rounded-[14px] border border-black/[0.06] bg-white shadow-[0_4px_12px_rgba(0,0,0,0.08)]"
				>
					<div className="flex items-center justify-between border-b border-black/[0.06] px-[16px] py-[10px]">
						<p className="text-sm text-[#141B2E]">{t("notifications.title")}</p>
						{unreadCount > 0 && (
							<button
								type="button"
								onClick={() => markRead.mutate({ audience, all: true })}
								className={`text-xs ${accentText} hover:underline`}
							>
								{t("notifications.markAllRead")}
							</button>
						)}
					</div>

					<div className="max-h-[400px] overflow-y-auto py-[4px]">
						{isPending ? (
							<p className="px-[16px] py-[14px] text-xs text-[#9AA3B2]">{t("notifications.loading")}</p>
						) : items.length === 0 ? (
							<p className="px-[16px] py-[14px] text-xs text-[#9AA3B2]">{t("notifications.empty")}</p>
						) : (
							items.map((item) => {
								const { title, body } = text(item);
								return (
									<button
										key={item.id}
										type="button"
										role="menuitem"
										onClick={() => openItem(item)}
										className={`flex w-full items-start gap-[10px] px-[16px] py-[10px] text-left hover:bg-black/[0.03] ${
											item.isRead ? "" : "bg-[#F8FAFB]"
										}`}
									>
										<span
											aria-hidden
											className={`mt-[6px] h-[7px] w-[7px] shrink-0 rounded-full ${item.isRead ? "bg-transparent" : unreadDot}`}
										/>
										<span className="min-w-0 flex-1">
											<span className="block text-sm text-[#141B2E]">{title}</span>
											{body && <span className="mt-[2px] block text-xs text-[#4B5468]">{body}</span>}
											<span className="mt-[3px] block text-xs text-[#9AA3B2]">{timeAgo(item.createdAt, now, t, locale)}</span>
										</span>
									</button>
								);
							})
						)}
					</div>
				</div>
			)}
		</div>
	);
}
