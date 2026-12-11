import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { RichTextEditor } from "@/components/form/rich-text-editor";
import { Dropdown } from "@/components/landing/dropdown";
import { Field } from "@/components/landing/field";
import { Modal } from "@/components/landing/modal";
import { downloadCsv } from "@/lib/download-csv";
import { inputClass } from "@/lib/landing/form-styles";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import { AdminCard, AdminEmpty, AdminPill, AdminSearch, AdminStat, AdminTabs, adminButton, adminButtonOutline, adminRow } from "./superadmin-ui";

type Filter = "all" | "registered" | "notYet" | "internal" | "unsubscribed";
const FILTERS: Filter[] = ["all", "registered", "notYet", "internal", "unsubscribed"];
const quiet = { meta: { suppressErrorToast: true } };

/** v1's admin pre-register: who left their email before launch, and email blasts to them. */
export function SuperadminPreRegisterView() {
	const { t } = useTranslation("common");
	const { date, dateTime } = useDateFormat();
	const listQuery = useQuery({ ...orpc.preRegister.list.queryOptions(), ...quiet, staleTime: 0 });
	const blastsQuery = useQuery({ ...orpc.preRegister.listBlasts.queryOptions(), ...quiet, staleTime: 0 });
	const [tab, setTab] = useState<"people" | "blasts">("people");
	const [search, setSearch] = useState("");
	const [filter, setFilter] = useState<Filter>("all");
	const [picked, setPicked] = useState<Set<string>>(new Set());
	const [writing, setWriting] = useState(false);
	const people = listQuery.data ?? [];
	const term = search.trim().toLowerCase();
	const visible = people.filter((p) => {
		if (filter === "registered" && !p.registered) return false;
		if (filter === "notYet" && p.registered) return false;
		if (filter === "internal" && !p.internal) return false;
		if (filter === "unsubscribed" && !p.unsubscribed) return false;
		return !term || p.email.toLowerCase().includes(term);
	});
	const reachable = people.filter((p) => !p.unsubscribed);
	const recipients = picked.size > 0 ? reachable.filter((p) => picked.has(p.id)) : reachable;
	const visibleReachable = visible.filter((p) => !p.unsubscribed);
	const allPicked = visibleReachable.length > 0 && visibleReachable.every((p) => picked.has(p.id));

	function toggle(id: string) {
		const next = new Set(picked);
		if (!next.delete(id)) next.add(id);
		setPicked(next);
	}

	return (
		<SuperadminDashboardShell
			active="pre-register"
			heading={t("superadmin.nav.pre-register")}
			subheading={t("superadmin.preRegister.subheading")}
			headerAction={
				<button type="button" disabled={recipients.length === 0} onClick={() => setWriting(true)} className={adminButton}>
					{picked.size > 0 ? t("superadmin.preRegister.emailPicked", { count: recipients.length }) : t("superadmin.preRegister.emailAll")}
				</button>
			}
		>
			{listQuery.isPending ? (
				<SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
			) : listQuery.isError ? (
				<SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
			) : (
				<>
					<div className="mb-[16px] grid grid-cols-2 gap-[10px] sm:grid-cols-4">
						<AdminStat label={t("superadmin.preRegister.total")} value={people.length} />
						<AdminStat label={t("superadmin.preRegister.filters.registered")} value={people.filter((p) => p.registered).length} />
						<AdminStat label={t("superadmin.preRegister.filters.internal")} value={people.filter((p) => p.internal).length} />
						<AdminStat label={t("superadmin.preRegister.filters.unsubscribed")} value={people.filter((p) => p.unsubscribed).length} />
					</div>
					<AdminTabs
						value={tab}
						onChange={setTab}
						tabs={[
							{ key: "people", label: t("superadmin.preRegister.tabs.people") },
							{ key: "blasts", label: t("superadmin.preRegister.tabs.blasts") },
						]}
					/>
					{tab === "people" ? (
						<AdminCard
							title={t("superadmin.preRegister.title")}
							count={visible.length}
							db="admin.preRegister.list"
							action={
								<button
									type="button"
									disabled={visible.length === 0}
									onClick={() =>
										downloadCsv(
											"jobgiga-pre-registrations.csv",
											["Email", "Signed up", "Registered on", "Internal", "Unsubscribed"],
											visible.map((p) => [p.email, p.createdAt, p.registered ? (p.registeredAt ?? "yes") : "", p.internal ? "yes" : "", p.unsubscribed ? "yes" : ""]),
										)
									}
									className={`${adminButtonOutline} h-[32px] px-[14px] text-xs`}
								>
									{t("superadmin.leads.export")}
								</button>
							}
						>
							<div className="flex flex-col gap-[8px] sm:flex-row">
								<AdminSearch value={search} onChange={setSearch} placeholder={t("superadmin.preRegister.search")} />
								<div className="sm:w-[200px]">
									<Dropdown
										label={t("superadmin.jobseekers.show")}
										value={filter}
										onChange={setFilter}
										options={FILTERS.map((value) => ({ value, label: t(`superadmin.preRegister.filters.${value}`) }))}
									/>
								</div>
							</div>
							{visible.length === 0 ? (
								<p className="mt-[14px] text-sm text-[#9AA3B2]">{people.length === 0 ? t("superadmin.preRegister.empty") : t("superadmin.jobseekers.noMatch")}</p>
							) : (
								<>
									{visibleReachable.length > 0 && (
										<label className="mt-[14px] flex w-fit items-center gap-[8px] text-xs text-[#4B5468]">
											<input
												type="checkbox"
												checked={allPicked}
												onChange={() => {
													const next = new Set(picked);
													for (const p of visibleReachable) allPicked ? next.delete(p.id) : next.add(p.id);
													setPicked(next);
												}}
											/>
											{t("superadmin.preRegister.pickAll", { count: visibleReachable.length })}
										</label>
									)}
									<ul className="mt-[8px] flex flex-col gap-[6px]">
										{visible.slice(0, 300).map((p) => (
											<li key={p.id}>
												<label className={`flex flex-wrap items-center gap-[10px] ${adminRow} ${p.unsubscribed ? "" : "cursor-pointer hover:bg-[#F1F4F8]"}`}>
													<input type="checkbox" disabled={p.unsubscribed} checked={picked.has(p.id)} onChange={() => toggle(p.id)} aria-label={p.email} />
													<span className="min-w-[180px] flex-1 truncate text-sm text-[#141B2E]">{p.email}</span>
													{p.internal && <AdminPill tone="gold">{t("superadmin.preRegister.filters.internal")}</AdminPill>}
													{p.unsubscribed && <AdminPill tone="red">{t("superadmin.preRegister.filters.unsubscribed")}</AdminPill>}
													<AdminPill tone={p.registered ? "green" : "grey"}>
														{p.registered ? t("superadmin.preRegister.filters.registered") : t("superadmin.preRegister.filters.notYet")}
													</AdminPill>
													<span className="w-[92px] shrink-0 text-right text-xs text-[#9AA3B2]">{date(p.createdAt)}</span>
												</label>
											</li>
										))}
										{visible.length > 300 && <p className="text-xs text-[#9AA3B2]">{t("superadmin.users.narrow", { count: visible.length })}</p>}
									</ul>
								</>
							)}
						</AdminCard>
					) : (
						<AdminCard title={t("superadmin.preRegister.blastsTitle")} count={blastsQuery.data?.length ?? 0} db="admin.preRegister.blasts">
							{(blastsQuery.data ?? []).length === 0 ? (
								<AdminEmpty>{blastsQuery.isPending ? t("nav.loading") : t("superadmin.preRegister.blastsEmpty")}</AdminEmpty>
							) : (
								<ul className="flex flex-col gap-[8px]">
									{(blastsQuery.data ?? []).map((b) => (
										<li key={b.id} className={`flex flex-wrap items-center gap-[10px] ${adminRow}`}>
											<div className="min-w-[180px] flex-1">
												<p className="truncate text-sm text-[#141B2E]">{b.subject}</p>
												<p className="text-xs text-[#9AA3B2]">{dateTime(b.createdAt)}</p>
											</div>
											<AdminPill tone="green">{t("superadmin.preRegister.sent", { count: b.sent })}</AdminPill>
											{b.pending > 0 && <AdminPill tone="gold">{t("superadmin.preRegister.waiting", { count: b.pending })}</AdminPill>}
											{b.failed > 0 && <AdminPill tone="red">{t("superadmin.preRegister.failed", { count: b.failed })}</AdminPill>}
										</li>
									))}
								</ul>
							)}
						</AdminCard>
					)}
				</>
			)}
			{writing && (
				<BlastModal
					count={recipients.length}
					ids={picked.size > 0 ? recipients.map((p) => p.id) : undefined}
					onClose={() => setWriting(false)}
					onSent={() => {
						setWriting(false);
						setPicked(new Set());
						setTab("blasts");
					}}
				/>
			)}
		</SuperadminDashboardShell>
	);
}

function BlastModal({ count, ids, onClose, onSent }: { count: number; ids: string[] | undefined; onClose: () => void; onSent: () => void }) {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const [subject, setSubject] = useState("");
	const [content, setContent] = useState("");
	// Two steps: it goes to real people and can't be taken back.
	const [confirming, setConfirming] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const send = useMutation({
		...orpc.preRegister.blastEmail.mutationOptions(),
		...quiet,
		onSuccess: async (result) => {
			toast.success(t("superadmin.preRegister.sending", { count: result.count }));
			onSent();
			await queryClient.invalidateQueries({ queryKey: orpc.preRegister.listBlasts.key() });
		},
		onError: (err) => {
			setConfirming(false);
			setError(err.message);
		},
	});
	const ready = subject.trim() && content.replace(/<[^>]*>|&nbsp;/g, "").trim();
	return (
		<Modal large onClose={send.isPending ? undefined : onClose} ariaLabel={t("superadmin.preRegister.writeTitle")}>
			<p className="text-base font-semibold text-[#141B2E]">{t("superadmin.preRegister.writeTitle")}</p>
			<p className="mt-[2px] text-xs text-[#4B5468]">{t("superadmin.preRegister.writeHint", { count })}</p>
			<div className="mt-[16px] flex flex-col gap-[12px]">
				<Field label={t("superadmin.preRegister.subject")} htmlFor="blast-subject" required>
					<input id="blast-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className={inputClass("teal")} />
				</Field>
				<Field label={t("superadmin.preRegister.message")} htmlFor="blast-content" required>
					<RichTextEditor id="blast-content" value={content} onChange={setContent} placeholder={t("superadmin.preRegister.messagePlaceholder")} />
				</Field>
			</div>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			{confirming && <p className="mt-[14px] rounded-[12px] bg-[#FFF9E8] p-[12px] text-xs text-[#7A5B00]">{t("superadmin.preRegister.confirm", { count })}</p>}
			<div className="mt-[16px] flex gap-[8px]">
				<button
					type="button"
					disabled={!ready || send.isPending}
					onClick={() => {
						setError(null);
						if (!confirming) setConfirming(true);
						else send.mutate({ ids, subject, content });
					}}
					className={`${adminButton} flex-1`}
				>
					{confirming ? t("superadmin.preRegister.sendNow", { count }) : t("superadmin.preRegister.send")}
				</button>
				<button type="button" disabled={send.isPending} onClick={confirming ? () => setConfirming(false) : onClose} className={`${adminButtonOutline} flex-1`}>
					{confirming ? t("superadmin.preRegister.back") : t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}
