import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { SearchIcon } from "@/components/landing/icons";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import {
	type NotificationCategory,
	type NotificationItem,
	notificationCategory,
	notificationText,
	timeAgo,
} from "@/lib/notifications/format";
import { orpc } from "@/utils/orpc";

// v1's full notification page (hr-manager/notification, job-seeker/
// notification: FullNotificationPage) in the redesign's style: category
// tabs, search, select several to mark read or dismiss, 10 a page. The bell
// shows the latest; this shows everything that hasn't been dismissed.

type Audience = "employer" | "jobseeker";
type Tab = "all" | "unread" | NotificationCategory;

const TABS: Record<Audience, Tab[]> = {
	employer: ["all", "unread", "applications", "adsCompany", "rewards", "system"],
	jobseeker: ["all", "unread", "applications", "jobAlerts", "rewards", "system"],
};
const PAGE_SIZE = 10;

export function NotificationsPageView({ audience }: { audience: Audience }) {
	const { t, i18n } = useTranslation("common");
	const locale = i18n.resolvedLanguage === "ms" ? "ms" : "en";
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const gold = audience === "jobseeker";
	const accent = gold ? "gold" : "teal";
	const accentText = gold ? "text-brand-gold-dark" : "text-brand-teal-dark";
	const accentBg = gold ? "bg-brand-gold-dark" : "bg-brand-teal-dark";

	const [tab, setTab] = useState<Tab>("all");
	const [search, setSearch] = useState("");
	const [page, setPage] = useState(0);
	const [selected, setSelected] = useState<Set<string>>(new Set());

	const listOptions = orpc.notifications.list.queryOptions({ input: { audience, all: true } });
	const listQuery = useQuery({ ...listOptions, staleTime: 0 });
	const items = (listQuery.data?.items ?? []) as NotificationItem[];
	const refresh = () =>
		queryClient.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).includes("notifications") });

	const markRead = useMutation(orpc.notifications.markRead.mutationOptions({ onSuccess: refresh }));
	const archive = useMutation(orpc.notifications.archive.mutationOptions({ onSuccess: refresh }));

	const term = search.trim().toLowerCase();
	const filtered = useMemo(
		() =>
			items.filter((item) => {
				if (tab === "unread" && item.isRead) return false;
				if (tab !== "all" && tab !== "unread" && notificationCategory(item.type) !== tab) return false;
				if (!term) return true;
				const { title, body } = notificationText(t, item, locale);
				return `${title} ${body}`.toLowerCase().includes(term);
			}),
		[items, tab, term, t, locale],
	);
	const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
	const currentPage = Math.min(page, pageCount - 1);
	const shown = filtered.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE);
	const unreadCount = items.filter((i) => !i.isRead).length;
	const allShownSelected = shown.length > 0 && shown.every((i) => selected.has(i.id));
	const now = listQuery.dataUpdatedAt || Date.now();

	function toggle(id: string) {
		setSelected((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}

	function open(item: NotificationItem) {
		if (!item.isRead) markRead.mutate({ audience, ids: [item.id] });
		if (item.link) navigate({ href: item.link });
	}

	function markSelectedRead() {
		const ids = [...selected];
		if (ids.length) markRead.mutate({ audience, ids });
		setSelected(new Set());
	}

	function dismissSelected() {
		const ids = [...selected];
		if (ids.length) archive.mutate({ audience, ids });
		setSelected(new Set());
	}

	const tabLabel = (key: Tab) => (key === "unread" ? `${t("notifications.page.tabs.unread")} · ${unreadCount}` : t(`notifications.page.tabs.${key}`));

	return (
		<div className="flex flex-col gap-[16px]" data-db="notifications.bell">
			<div className="flex flex-wrap gap-[6px] rounded-full bg-white/70 p-[4px] self-start" role="tablist">
				{TABS[audience].map((key) => (
					<button
						key={key}
						type="button"
						role="tab"
						aria-selected={tab === key}
						onClick={() => {
							setTab(key);
							setPage(0);
							setSelected(new Set());
						}}
						className={`rounded-full px-[14px] py-[7px] text-sm transition-colors ${
							tab === key ? "bg-white text-[#141B2E] shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-[#4B5468] hover:text-[#141B2E]"
						}`}
					>
						{tabLabel(key)}
					</button>
				))}
			</div>

			<div className={gradientFrameClass(accent)}>
				<div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
					<div className="flex flex-col gap-[10px] sm:flex-row sm:items-center sm:justify-between">
						<div className="relative min-w-0 flex-1 sm:max-w-[360px]">
							<SearchIcon className="pointer-events-none absolute left-[12px] top-1/2 h-[14px] w-[14px] -translate-y-1/2 text-[#9AA3B2]" />
							<input
								type="search"
								value={search}
								onChange={(e) => {
									setSearch(e.target.value);
									setPage(0);
								}}
								placeholder={t("notifications.page.search")}
								className={`${inputClass(accent)} pl-[34px]`}
							/>
						</div>
						<div className="flex flex-wrap items-center gap-[8px]">
							{selected.size > 0 ? (
								<>
									<span className="text-xs text-[#4B5468]">{t("notifications.page.selected", { count: selected.size })}</span>
									<button
										type="button"
										onClick={markSelectedRead}
										className={`rounded-full border border-black/[0.1] px-[12px] py-[6px] text-xs ${accentText} hover:bg-black/[0.03]`}
									>
										{t("notifications.page.markSelectedRead")}
									</button>
									<button
										type="button"
										onClick={dismissSelected}
										className="rounded-full border border-[#F2C4C4] px-[12px] py-[6px] text-xs text-[#C0362C] hover:bg-[#FDF1F1]"
									>
										{t("notifications.page.dismiss")}
									</button>
								</>
							) : (
								unreadCount > 0 && (
									<button
										type="button"
										onClick={() => markRead.mutate({ audience, all: true })}
										className={`rounded-full border border-black/[0.1] px-[12px] py-[6px] text-xs ${accentText} hover:bg-black/[0.03]`}
									>
										{t("notifications.markAllRead")}
									</button>
								)
							)}
						</div>
					</div>

					{listQuery.isPending ? (
						<p className="mt-[16px] text-xs text-[#9AA3B2]">{t("notifications.loading")}</p>
					) : shown.length === 0 ? (
						<p className="mt-[16px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">
							{items.length === 0 ? t("notifications.empty") : t("notifications.page.noneInTab")}
						</p>
					) : (
						<>
							<label className="mt-[14px] flex items-center gap-[8px] border-b border-black/[0.06] pb-[10px] text-xs text-[#4B5468]">
								<input
									type="checkbox"
									checked={allShownSelected}
									onChange={() =>
										setSelected(allShownSelected ? new Set() : new Set(shown.map((i) => i.id)))
									}
								/>
								{t("notifications.page.selectPage")}
							</label>
							<ul className="flex flex-col">
								{shown.map((item) => {
									const { title, body } = notificationText(t, item, locale);
									return (
										<li
											key={item.id}
											className={`flex items-start gap-[10px] border-b border-black/[0.04] py-[12px] last:border-b-0 ${item.isRead ? "" : "bg-[#F8FAFB]"}`}
										>
											<input
												type="checkbox"
												className="mt-[4px]"
												aria-label={title}
												checked={selected.has(item.id)}
												onChange={() => toggle(item.id)}
											/>
											<span
												aria-hidden
												className={`mt-[7px] h-[7px] w-[7px] shrink-0 rounded-full ${item.isRead ? "bg-transparent" : accentBg}`}
											/>
											<button type="button" onClick={() => open(item)} className="min-w-0 flex-1 text-left">
												<span className="block text-sm text-[#141B2E]">{title}</span>
												{body && <span className="mt-[2px] block text-xs text-[#4B5468]">{body}</span>}
												<span className="mt-[3px] block text-xs text-[#9AA3B2]">
													{t(`notifications.page.tabs.${notificationCategory(item.type)}`)} · {timeAgo(item.createdAt, now, t, locale)}
												</span>
											</button>
											<button
												type="button"
												onClick={() => archive.mutate({ audience, ids: [item.id] })}
												aria-label={t("notifications.page.dismiss")}
												title={t("notifications.page.dismiss")}
												className="shrink-0 rounded-full px-[8px] text-sm text-[#9AA3B2] hover:bg-black/[0.04] hover:text-[#4B5468]"
											>
												×
											</button>
										</li>
									);
								})}
							</ul>
							{pageCount > 1 && (
								<div className="mt-[12px] flex items-center justify-end gap-[10px] text-xs text-[#4B5468]">
									<button
										type="button"
										disabled={currentPage === 0}
										onClick={() => setPage(currentPage - 1)}
										className="rounded-full border border-black/[0.1] px-[10px] py-[4px] disabled:opacity-40"
									>
										‹
									</button>
									<span>{t("notifications.page.pageOf", { page: currentPage + 1, count: pageCount })}</span>
									<button
										type="button"
										disabled={currentPage >= pageCount - 1}
										onClick={() => setPage(currentPage + 1)}
										className="rounded-full border border-black/[0.1] px-[10px] py-[4px] disabled:opacity-40"
									>
										›
									</button>
								</div>
							)}
						</>
					)}
				</div>
			</div>
		</div>
	);
}
