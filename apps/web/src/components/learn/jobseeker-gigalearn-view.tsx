import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { QRCodeSVG } from "qrcode.react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { JobseekerDashboardShell } from "@/components/dashboard/jobseeker-dashboard-shell";
import { useClassDate } from "@/lib/use-class-date";
import { orpc } from "@/utils/orpc";
import { LearnChip, LearnClassCard } from "./class-card";
import { LearnClassDetails } from "./class-modal";
import { EntryPassModal } from "./entry-pass";
import { ExploreClasses } from "./explore-classes";
import { LearnJoinModal } from "./join-modal";
import type { LearnClassItem, LearnRequest } from "./types";

const TABS = ["upcoming", "pending", "declined", "past"] as const;
type Tab = (typeof TABS)[number];
type Mine = { item: LearnClassItem; request: LearnRequest };

const goldButton = "flex h-[38px] w-full items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] hover:opacity-90 disabled:opacity-60";
const outlineButton =
	"flex h-[38px] w-full items-center justify-center rounded-full border border-black/[0.1] bg-white text-sm text-[#141B2E] hover:bg-black/[0.03] disabled:opacity-60";

/**
 * v1's My GigaLearn in the redesign's style: the classes you've asked to
 * join (with the entry pass once you're in), and the ones you still can.
 * `open` = a class to open straight away (/jobseeker/gigalearn?class=…).
 */
export function JobseekerGigalearnView({ open }: { open?: string }) {
	const { t } = useTranslation("common");
	const { startsIn } = useClassDate();
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const resumeQuery = useQuery(orpc.jobseeker.myResume.queryOptions());
	const classesQuery = useQuery({ ...orpc.learn.publicList.queryOptions({ input: { limit: 100 } }), staleTime: 0 });
	const categoriesQuery = useQuery(orpc.learn.categories.queryOptions());
	const mineQuery = useQuery({ ...orpc.learn.myJoinRequests.queryOptions(), staleTime: 0 });
	const [pickedTab, setTab] = useState<Tab | null>(null);
	const [pass, setPass] = useState<Mine | null>(null);
	const [joining, setJoining] = useState<LearnClassItem | null>(null);
	const cancel = useMutation({
		...orpc.learn.cancelJoinRequest.mutationOptions(),
		onSuccess: async () => {
			toast.success(t("gigalearn.cancelled"));
			await queryClient.invalidateQueries({ queryKey: orpc.learn.myJoinRequests.key() });
		},
	});

	const classes = classesQuery.data;
	const requests = mineQuery.data;
	const { groups, explore, byClass } = useMemo(() => {
		const byClass = new Map((requests ?? []).map((r) => [r.classId, r]));
		const groups: Record<Tab, Mine[]> = { upcoming: [], pending: [], declined: [], past: [] };
		const explore: LearnClassItem[] = [];
		for (const item of classes ?? []) {
			const request = byClass.get(item.id);
			if (!request) {
				if (!item.over) explore.push(item);
			} else if (request.status === "approved") (request.checkedInAt || item.over ? groups.past : groups.upcoming).push({ item, request });
			else groups[request.status === "declined" ? "declined" : "pending"].push({ item, request });
		}
		return { groups, explore, byClass };
	}, [classes, requests]);
	// Opens on the first tab with something in it.
	const tab = pickedTab ?? TABS.find((k) => groups[k].length > 0) ?? "upcoming";
	const openItem = classes?.find((c) => c.id === open) ?? null;
	const show = (id: string | undefined) => void navigate({ to: "/jobseeker/gigalearn", search: id ? { class: id } : {}, replace: true });

	function joinAction(item: LearnClassItem) {
		const request = byClass.get(item.id);
		if (request?.ticketId && request.status === "approved" && !item.over) {
			return (
				<button type="button" onClick={() => setPass({ item, request })} className={goldButton}>
					{t("gigalearn.pass.open")}
				</button>
			);
		}
		if (request) return <p className="text-center text-xs text-[#4B5468]">{t(`gigalearn.status.${request.status}`)}</p>;
		if (item.over) return <p className="text-center text-xs text-[#9AA3B2]">{t("gigalearn.over")}</p>;
		return (
			<button type="button" onClick={() => setJoining(item)} className={goldButton}>
				{t("gigalearn.join.button")}
			</button>
		);
	}

	function renderMine({ item, request }: Mine) {
		const attended = !!request.checkedInAt;
		const label =
			request.status === "pending" ? (
				<LearnChip tone="gold">{t("gigalearn.status.pending")}</LearnChip>
			) : request.status === "declined" ? (
				<LearnChip tone="red">{t("gigalearn.status.declined")}</LearnChip>
			) : (
				<LearnChip tone={attended || !item.over ? "green" : "grey"}>{t(attended ? "gigalearn.attended" : item.over ? "gigalearn.missed" : "gigalearn.status.approved")}</LearnChip>
			);
		return (
			<LearnClassCard key={item.id} item={item} label={label} onOpen={() => show(item.id)}>
				{request.status === "pending" ? (
					<button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate({ classId: item.id })} className={outlineButton}>
						{t("gigalearn.cancel")}
					</button>
				) : request.status === "declined" ? (
					<p className="text-xs text-[#4B5468]">{t("gigalearn.declinedHint")}</p>
				) : request.ticketId && !item.over && !attended ? (
					<button
						type="button"
						onClick={() => setPass({ item, request })}
						className="flex w-full items-center gap-[12px] rounded-[14px] border border-dashed border-brand-gold-dark bg-brand-gold-soft p-[10px] text-left hover:opacity-90"
					>
						<span className="shrink-0 rounded-[8px] bg-white p-[5px]">
							<QRCodeSVG value={request.ticketId} size={44} level="L" marginSize={0} aria-hidden />
						</span>
						<span className="min-w-0">
							<span className="block text-xs text-brand-gold-dark">{t("gigalearn.pass.title")}</span>
							<span data-db="learn.pass" className="block truncate font-mono text-sm font-semibold tracking-[0.08em] text-[#141B2E]">
								{request.ticketId}
							</span>
							<span className="block text-xs text-[#4B5468]">{startsIn(item.startsAt)}</span>
						</span>
					</button>
				) : null}
			</LearnClassCard>
		);
	}

	return (
		<JobseekerDashboardShell active="gigalearn" heading={t("gigalearn.heading")} subheading={t("gigalearn.subheading")} resume={resumeQuery.data ?? null}>
			{classesQuery.isPending || mineQuery.isPending ? (
				<p className="rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
			) : classesQuery.isError || mineQuery.isError ? (
				<p className="rounded-[14px] border border-[#EAD9D6] bg-[#FBF3F1] p-[16px] text-center text-sm text-[#A66A61]">{t("superadmin.loadError")}</p>
			) : (
				<div className="flex flex-col gap-[32px]">
					{requests && requests.length > 0 && (
						<section>
							<div role="tablist" className="scrollbar-hide flex w-fit max-w-full gap-[4px] overflow-x-auto rounded-full bg-[#F1F4F8] p-[4px]">
								{TABS.map((key) => (
									<button
										key={key}
										type="button"
										role="tab"
										aria-selected={key === tab}
										onClick={() => setTab(key)}
										className="flex shrink-0 items-center gap-[6px] whitespace-nowrap rounded-full px-[16px] py-[8px] text-sm text-[#4B5468] hover:bg-black/[0.03] aria-selected:bg-white aria-selected:text-[#141B2E] aria-selected:shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
									>
										{t(`gigalearn.tabs.${key}`)}
										{groups[key].length > 0 && <span className="rounded-full bg-brand-gold-soft px-[7px] py-[1px] text-[11px] text-brand-gold-dark">{groups[key].length}</span>}
									</button>
								))}
							</div>
							<div data-db="learn.mine" className="mt-[14px]">
								{groups[tab].length === 0 ? (
									<p className="rounded-[14px] bg-white/70 p-[18px] text-center text-sm text-[#9AA3B2]">{t(`gigalearn.empty.${tab}`)}</p>
								) : (
									<div className="grid grid-cols-1 gap-[14px] sm:grid-cols-2 2xl:grid-cols-3">{groups[tab].map(renderMine)}</div>
								)}
							</div>
						</section>
					)}
					<section>
						<h2 className="mb-[14px] text-base font-semibold text-[#141B2E]">{t("gigalearn.explore")}</h2>
						<ExploreClasses classes={explore} categories={categoriesQuery.data ?? []} onOpen={(item) => show(item.id)} renderAction={joinAction} />
					</section>
				</div>
			)}
			{openItem && !joining && !pass && <LearnClassDetails item={openItem} action={joinAction(openItem)} onClose={() => show(undefined)} />}
			{joining && (
				<LearnJoinModal
					item={joining}
					onClose={() => setJoining(null)}
					onSent={() => {
						toast.success(t("gigalearn.join.sent"));
						setJoining(null);
						show(undefined);
						setTab("pending");
					}}
				/>
			)}
			{pass?.request.ticketId && <EntryPassModal item={pass.item} request={{ ...pass.request, ticketId: pass.request.ticketId }} onClose={() => setPass(null)} />}
		</JobseekerDashboardShell>
	);
}
