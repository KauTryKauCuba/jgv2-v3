import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/landing/switch";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import { AdminCard, AdminEmpty, AdminPill, AdminSearch, adminRow, adminRowButton, adminRowButtonDanger } from "./superadmin-ui";

const quiet = { meta: { suppressErrorToast: true } };

/** v1's Job Bonanza: the campaign's switch, and the jobs in it. */
export function SuperadminBonanzaView() {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const [search, setSearch] = useState("");
	const term = useDebouncedValue(search.trim().slice(0, 40), 300);
	const query = useQuery({ ...orpc.bonanza.adminList.queryOptions({ input: {} }), ...quiet, staleTime: 0 });
	const found = useQuery({ ...orpc.bonanza.adminList.queryOptions({ input: { search: term } }), ...quiet, staleTime: 0, enabled: term.length > 0 });
	const done = { onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.bonanza.key() }) };
	const setEnabled = useMutation({ ...orpc.bonanza.adminSetEnabled.mutationOptions(), ...done });
	const setJob = useMutation({ ...orpc.bonanza.adminSetJob.mutationOptions(), ...done });
	const jobs = query.data?.jobs ?? [];
	const enabled = query.data?.enabled ?? false;

	return (
		<SuperadminDashboardShell active="bonanza" heading={t("superadmin.nav.bonanza")} subheading={t("superadmin.bonanza.subheading")}>
			{query.isPending ? (
				<SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
			) : query.isError ? (
				<SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
			) : (
				<div className="flex flex-col gap-[16px]">
					<AdminCard>
						<div className="flex items-center gap-[14px]">
							<div className="min-w-0 flex-1">
								<p data-db="admin.bonanza.switch" className="text-sm text-[#141B2E]">
									{t("superadmin.bonanza.switch")}
								</p>
								<p className="mt-[2px] text-xs text-[#4B5468]">
									{enabled ? t("superadmin.bonanza.on") : t("superadmin.bonanza.off")}{" "}
									{enabled && (
										<Link to="/job-bonanza" className="text-brand-teal-dark hover:underline">
											{t("superadmin.bonanza.open")}
										</Link>
									)}
								</p>
							</div>
							<Switch
								on={enabled}
								accent="teal"
								label={t("superadmin.bonanza.switch")}
								disabled={setEnabled.isPending}
								onChange={() => setEnabled.mutate({ enabled: !enabled })}
							/>
						</div>
					</AdminCard>
					<AdminCard title={t("superadmin.bonanza.add")}>
						<AdminSearch value={search} onChange={setSearch} placeholder={t("superadmin.bonanza.search")} />
						{term && (
							<ul className="mt-[12px] flex flex-col gap-[8px]">
								{(found.data?.jobs ?? []).map((j) => (
									<li key={j.id} className={`flex flex-wrap items-center gap-[10px] ${adminRow}`}>
										<div className="min-w-[180px] flex-1">
											<p className="truncate text-sm text-[#141B2E]">{j.title}</p>
											<p className="truncate text-xs text-[#9AA3B2]">{j.companyName}</p>
										</div>
										{j.isBonanza ? (
											<AdminPill tone="gold">{t("superadmin.bonanza.in")}</AdminPill>
										) : (
											<button type="button" disabled={setJob.isPending} onClick={() => setJob.mutate({ jobId: j.id, isBonanza: true })} className={adminRowButton}>
												{t("superadmin.bonanza.addJob")}
											</button>
										)}
									</li>
								))}
								{found.data?.jobs.length === 0 && <li className="text-sm text-[#9AA3B2]">{t("superadmin.bonanza.noLive")}</li>}
							</ul>
						)}
					</AdminCard>
					<AdminCard title={t("superadmin.bonanza.title")} count={jobs.length} db="admin.bonanza.jobs">
						{jobs.length === 0 ? (
							<AdminEmpty>{t("superadmin.bonanza.empty")}</AdminEmpty>
						) : (
							<ul className="flex flex-col gap-[8px]">
								{jobs.map((j) => (
									<li key={j.id} className={`flex flex-wrap items-center gap-[10px] ${adminRow}`}>
										<div className="min-w-[180px] flex-1">
											<p className="truncate text-sm text-[#141B2E]">{j.title}</p>
											<p className="truncate text-xs text-[#9AA3B2]">
												{j.companyName} · {t("superadmin.bonanza.applicants", { count: j.applicants })}
											</p>
										</div>
										{j.status !== "published" && <AdminPill tone="grey">{t("superadmin.bonanza.notLive")}</AdminPill>}
										<button type="button" disabled={setJob.isPending} onClick={() => setJob.mutate({ jobId: j.id, isBonanza: false })} className={adminRowButtonDanger}>
											{t("superadmin.bonanza.remove")}
										</button>
									</li>
								))}
							</ul>
						)}
					</AdminCard>
				</div>
			)}
		</SuperadminDashboardShell>
	);
}
