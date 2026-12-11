import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { downloadCsv } from "@/lib/download-csv";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { LearnCheckInResult, useLearnCheckIn } from "./learn-check-in";
import { CodeEntry, QrScanner, ScanResult } from "./qr-scanner";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import {
	AdminCard,
	AdminEmpty,
	AdminSearch,
	AdminStat,
	adminButtonOutline,
	adminRow,
	adminRowButtonDanger,
	ConfirmModal,
} from "./superadmin-ui";

const quiet = { meta: { suppressErrorToast: true } };

/**
 * v1's admin hrgiga-forum-qr: the door of the HRGiga Forum. A GigaLearn
 * entry pass (JGL-…) scanned here checks into its class, as in v1.
 */
export function SuperadminForumView() {
	const { t } = useTranslation("common");
	const { dateTime } = useDateFormat();
	const queryClient = useQueryClient();
	const query = useQuery({ ...orpc.forum.list.queryOptions(), ...quiet, staleTime: 0, refetchInterval: 15_000 });
	const learn = useLearnCheckIn();
	const [last, setLast] = useState<"forum" | "learn" | null>(null);
	const [search, setSearch] = useState("");
	const [clearing, setClearing] = useState(false);
	const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.forum.list.key() });
	const scan = useMutation({ ...orpc.forum.scan.mutationOptions(), onSuccess: refresh });
	const remove = useMutation({ ...orpc.forum.remove.mutationOptions(), onSuccess: refresh });
	const clear = useMutation({
		...orpc.forum.clear.mutationOptions(),
		onSuccess: async () => {
			setClearing(false);
			await refresh();
		},
	});
	const list = query.data ?? [];
	const term = search.trim().toUpperCase();
	const visible = list.filter((c) => !term || c.code.includes(term));
	const today = new Date().toDateString();

	function onScan(value: string) {
		if (/^\s*JGL[-\s]/i.test(value)) {
			setLast("learn");
			learn.checkIn(value);
		} else {
			setLast("forum");
			scan.mutate({ value });
		}
	}
	const result = scan.data;

	return (
		<SuperadminDashboardShell active="forum" heading={t("superadmin.nav.forum")} subheading={t("superadmin.forum.subheading")}>
			<div className="mb-[16px] grid grid-cols-2 gap-[10px] sm:max-w-[420px]">
				<AdminStat label={t("superadmin.forum.total")} value={list.length} />
				<AdminStat label={t("superadmin.forum.today")} value={list.filter((c) => new Date(c.checkedInAt).toDateString() === today).length} />
			</div>
			<div className="grid grid-cols-1 gap-[16px] lg:grid-cols-[360px_1fr]">
				<AdminCard title={t("superadmin.forum.scanTitle")} db="admin.forum.scan">
					<div className="flex flex-col gap-[14px]">
						<QrScanner onScan={onScan} />
						<CodeEntry label={t("superadmin.forum.code")} pending={scan.isPending || learn.pending} onSubmit={onScan} />
						{last === "learn" && learn.result && <LearnCheckInResult result={learn.result} />}
						{last === "forum" &&
							!scan.isPending &&
							result &&
							(result.kind === "invalid" ? (
								<ScanResult tone="red" title={t("superadmin.forum.invalid")} />
							) : (
								<ScanResult
									tone={result.kind === "checked-in" ? "green" : "gold"}
									title={t(result.kind === "checked-in" ? "superadmin.forum.checkedIn" : "superadmin.forum.already")}
									body={result.kind === "already" ? `${result.checkin.code} · ${dateTime(result.checkin.checkedInAt)}` : result.checkin.code}
								/>
							))}
						{last === "forum" && scan.isError && <ScanResult tone="red" title={t("superadmin.loadError")} />}
					</div>
				</AdminCard>
				{query.isPending ? (
					<SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
				) : query.isError ? (
					<SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
				) : (
					<AdminCard
						title={t("superadmin.forum.listTitle")}
						count={list.length}
						db="admin.forum.list"
						action={
							list.length > 0 && (
								<>
									<button
										type="button"
										onClick={() =>
											downloadCsv(
												"hrgiga-forum-check-ins.csv",
												["Code", "Checked in", "By"],
												list.map((c) => [c.code, c.checkedInAt, c.checkedInBy]),
											)
										}
										className={`${adminButtonOutline} h-[32px] px-[14px] text-xs`}
									>
										{t("superadmin.leads.export")}
									</button>
									<button type="button" onClick={() => setClearing(true)} className={`${adminRowButtonDanger} h-[32px] px-[14px]`}>
										{t("superadmin.forum.clear")}
									</button>
								</>
							)
						}
					>
						{list.length === 0 ? (
							<AdminEmpty>{t("superadmin.forum.empty")}</AdminEmpty>
						) : (
							<>
								<AdminSearch value={search} onChange={setSearch} placeholder={t("superadmin.forum.search")} />
								<ul className="mt-[12px] flex flex-col gap-[6px]">
									{visible.slice(0, 300).map((c) => (
										<li key={c.id} className={`flex flex-wrap items-center gap-[10px] ${adminRow}`}>
											<div className="min-w-[140px] flex-1">
												<p className="font-mono text-sm text-[#141B2E]">{c.code}</p>
												<p className="text-xs text-[#9AA3B2]">{[dateTime(c.checkedInAt), c.checkedInBy].filter(Boolean).join(" · ")}</p>
											</div>
											<button type="button" disabled={remove.isPending} onClick={() => remove.mutate({ id: c.id })} className={adminRowButtonDanger}>
												{t("superadmin.forum.undo")}
											</button>
										</li>
									))}
								</ul>
							</>
						)}
					</AdminCard>
				)}
			</div>
			{clearing && (
				<ConfirmModal
					title={t("superadmin.forum.clearTitle")}
					body={t("superadmin.forum.clearBody", { count: list.length })}
					confirmLabel={t("superadmin.forum.clear")}
					danger
					pending={clear.isPending}
					onConfirm={() => clear.mutate(undefined)}
					onClose={() => setClearing(false)}
				/>
			)}
		</SuperadminDashboardShell>
	);
}
