import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { DateTimeField } from "@/components/form/date-time-field";
import { Dropdown } from "@/components/landing/dropdown";
import { Field } from "@/components/landing/field";
import { XIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { inputClass, textareaClass } from "@/lib/landing/form-styles";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import {
	AdminCard,
	AdminEmpty,
	AdminNote,
	AdminPill,
	AdminStat,
	adminButton,
	adminButtonOutline,
	adminRow,
	adminRowButton,
	adminRowButtonDanger,
	ConfirmModal,
	type PillTone,
} from "./superadmin-ui";

type Blast = Awaited<ReturnType<typeof orpc.admin.listBlastNotifications.call>>["blasts"][number];
const TYPES = ["default", "announcement", "promo", "reminder"] as const;
const AUDIENCES = ["jobseekers", "no_resume", "incomplete_profile", "specific_users"] as const;
const TONE: Record<string, PillTone> = { pending: "gold", sending: "blue", sent: "green", failed: "red", cancelled: "grey" };
const quiet = { meta: { suppressErrorToast: true } };

/** v1's admin push-notifications: a message to phones with the JobGiga app. */
export function SuperadminPushView() {
	const { t } = useTranslation("common");
	const { dateTime } = useDateFormat();
	const queryClient = useQueryClient();
	const query = useQuery({ ...orpc.admin.listBlastNotifications.queryOptions(), ...quiet, staleTime: 0 });
	const [writing, setWriting] = useState(false);
	const [asking, setAsking] = useState<{ blast: Blast; action: "cancel" | "delete" } | null>(null);
	const [error, setError] = useState<string | null>(null);
	const done = {
		...quiet,
		onSuccess: async () => {
			setAsking(null);
			await queryClient.invalidateQueries({ queryKey: orpc.admin.listBlastNotifications.key() });
		},
		onError: (err: Error) => setError(err.message),
	};
	const cancel = useMutation({ ...orpc.admin.cancelScheduledBlast.mutationOptions(), ...done });
	const remove = useMutation({ ...orpc.admin.deleteBlastNotification.mutationOptions(), ...done });
	const data = query.data;

	return (
		<SuperadminDashboardShell
			active="push"
			heading={t("superadmin.nav.push")}
			subheading={t("superadmin.push.subheading")}
			headerAction={
				<button type="button" onClick={() => setWriting(true)} className={adminButton}>
					{t("superadmin.push.new")}
				</button>
			}
		>
			{query.isPending ? (
				<SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
			) : query.isError || !data ? (
				<SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
			) : (
				<>
					{!data.ready && <AdminNote>{t("superadmin.push.notReady")}</AdminNote>}
					<div className="mb-[16px] grid grid-cols-2 gap-[10px] sm:grid-cols-3">
						<AdminStat label={t("superadmin.push.reachable")} value={data.reachable} />
						<AdminStat label={t("superadmin.push.statuses.sent")} value={data.blasts.filter((b) => b.status === "sent").length} />
						<AdminStat label={t("superadmin.push.statuses.pending")} value={data.blasts.filter((b) => b.status === "pending").length} />
					</div>
					<AdminCard title={t("superadmin.push.title")} count={data.blasts.length} db="admin.push.list">
						{data.blasts.length === 0 ? (
							<AdminEmpty>{t("superadmin.push.empty")}</AdminEmpty>
						) : (
							<ul className="flex flex-col gap-[8px]">
								{data.blasts.map((b) => (
									<li key={b.id} className={`flex flex-wrap items-start gap-[10px] ${adminRow}`}>
										<div className="min-w-[200px] flex-1">
											<p className="text-sm text-[#141B2E]">{b.title}</p>
											<p className="line-clamp-2 text-xs text-[#4B5468]">{b.body}</p>
											<p className="mt-[4px] text-xs text-[#9AA3B2]">
												{[
													t(`superadmin.push.audiences.${b.targetAudience}`, { defaultValue: b.targetAudience }),
													b.status === "pending" && b.scheduledAt
														? t("superadmin.push.goesOut", { when: dateTime(b.scheduledAt) })
														: dateTime(b.sentAt ?? b.createdAt),
													b.recipientCount !== null ? t("superadmin.push.delivered", { done: b.successCount ?? 0, total: b.recipientCount }) : null,
													b.createdBy,
												]
													.filter(Boolean)
													.join(" · ")}
											</p>
										</div>
										<AdminPill tone={TONE[b.status] ?? "grey"}>{t(`superadmin.push.statuses.${b.status}`, { defaultValue: b.status })}</AdminPill>
										{b.status === "pending" ? (
											<button
												type="button"
												onClick={() => {
													setError(null);
													setAsking({ blast: b, action: "cancel" });
												}}
												className={adminRowButton}
											>
												{t("superadmin.push.cancel")}
											</button>
										) : (
											b.status !== "sending" && (
												<button
													type="button"
													onClick={() => {
														setError(null);
														setAsking({ blast: b, action: "delete" });
													}}
													className={adminRowButtonDanger}
												>
													{t("superadmin.delete")}
												</button>
											)
										)}
									</li>
								))}
							</ul>
						)}
					</AdminCard>
				</>
			)}
			{writing && <WriteModal ready={!!data?.ready} reachable={data?.reachable ?? 0} onClose={() => setWriting(false)} />}
			{asking && (
				<ConfirmModal
					title={t(`superadmin.push.${asking.action}Title`, { title: asking.blast.title })}
					body={t(`superadmin.push.${asking.action}Body`)}
					confirmLabel={asking.action === "cancel" ? t("superadmin.push.cancel") : t("superadmin.delete")}
					danger
					pending={cancel.isPending || remove.isPending}
					error={error}
					onConfirm={() => (asking.action === "cancel" ? cancel : remove).mutate({ blastId: asking.blast.id })}
					onClose={() => setAsking(null)}
				/>
			)}
		</SuperadminDashboardShell>
	);
}

function WriteModal({ ready, reachable, onClose }: { ready: boolean; reachable: number; onClose: () => void }) {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const [title, setTitle] = useState("");
	const [body, setBody] = useState("");
	const [type, setType] = useState<(typeof TYPES)[number]>("default");
	const [audience, setAudience] = useState<(typeof AUDIENCES)[number]>("jobseekers");
	const [deepLink, setDeepLink] = useState("");
	const [people, setPeople] = useState<{ id: string; name: string; hasApp: boolean }[]>([]);
	const [search, setSearch] = useState("");
	const debounced = useDebouncedValue(search.trim(), 300);
	const [when, setWhen] = useState<"now" | "later">(ready ? "now" : "later");
	const [at, setAt] = useState("");
	const [confirming, setConfirming] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const found = useQuery({
		...orpc.admin.searchJobseekersForBlast.queryOptions({ input: { search: debounced } }),
		...quiet,
		enabled: audience === "specific_users" && debounced.length > 0,
	});
	const finish = {
		...quiet,
		onError: (err: Error) => {
			setConfirming(false);
			setError(err.message);
		},
		onSettled: () => void queryClient.invalidateQueries({ queryKey: orpc.admin.listBlastNotifications.key() }),
	};
	const send = useMutation({
		...orpc.admin.sendBlastNotification.mutationOptions(),
		...finish,
		onSuccess: (r) => {
			toast.success(t("superadmin.push.sentTo", { done: r.successCount, total: r.recipientCount }));
			onClose();
		},
	});
	const schedule = useMutation({
		...orpc.admin.scheduleBlastNotification.mutationOptions(),
		...finish,
		onSuccess: () => {
			toast.success(t("superadmin.push.scheduled"));
			onClose();
		},
	});
	const pending = send.isPending || schedule.isPending;
	const ok = title.trim() && body.trim() && (audience !== "specific_users" || people.length > 0) && (when === "now" ? ready : at);
	function submit() {
		setError(null);
		const input = {
			title,
			body,
			type,
			targetAudience: audience,
			deepLink: deepLink || undefined,
			specificUserIds: audience === "specific_users" ? people.map((p) => p.id) : undefined,
		};
		if (when === "later") schedule.mutate({ ...input, scheduledAt: new Date(at).toISOString() });
		else if (!confirming) setConfirming(true);
		else send.mutate(input);
	}
	return (
		<Modal large onClose={pending ? undefined : onClose} ariaLabel={t("superadmin.push.new")}>
			<p className="text-base font-semibold text-[#141B2E]">{t("superadmin.push.new")}</p>
			<div className="mt-[16px] flex flex-col gap-[12px]">
				<Field label={t("superadmin.push.fields.title")} htmlFor="push-title" required db="admin.push.compose">
					<input id="push-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={inputClass("teal")} />
				</Field>
				<Field label={t("superadmin.push.fields.body")} htmlFor="push-body" required>
					<textarea id="push-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} className={textareaClass("teal")} />
				</Field>
				<div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2">
					<Field label={t("superadmin.push.fields.audience")} htmlFor="push-audience">
						<Dropdown
							id="push-audience"
							label={t("superadmin.push.fields.audience")}
							value={audience}
							onChange={setAudience}
							options={AUDIENCES.map((value) => ({ value, label: t(`superadmin.push.audiences.${value}`) }))}
						/>
					</Field>
					<Field label={t("superadmin.push.fields.type")} htmlFor="push-type">
						<Dropdown
							id="push-type"
							label={t("superadmin.push.fields.type")}
							value={type}
							onChange={setType}
							options={TYPES.map((value) => ({ value, label: t(`superadmin.push.types.${value}`) }))}
						/>
					</Field>
				</div>
				{audience === "specific_users" && (
					<Field label={t("superadmin.push.fields.people")} htmlFor="push-people" required>
						{people.length > 0 && (
							<ul className="flex flex-wrap gap-[6px]">
								{people.map((p) => (
									<li key={p.id} className="flex items-center gap-[6px] rounded-full bg-brand-teal-soft py-[3px] pl-[10px] pr-[6px] text-xs text-brand-teal-dark">
										{p.name}
										<button type="button" onClick={() => setPeople(people.filter((x) => x.id !== p.id))} aria-label={t("superadmin.push.removePerson", { name: p.name })}>
											<XIcon className="h-[9px] w-[9px]" />
										</button>
									</li>
								))}
							</ul>
						)}
						<input
							id="push-people"
							type="search"
							value={search}
							onChange={(e) => setSearch(e.target.value)}
							maxLength={40}
							placeholder={t("superadmin.push.searchPeople")}
							className={inputClass("teal")}
						/>
						{debounced && (
							<ul className="flex max-h-[160px] flex-col gap-[2px] overflow-y-auto">
								{(found.data ?? [])
									.filter((p) => !people.some((x) => x.id === p.id))
									.map((p) => (
										<li key={p.id}>
											<button
												type="button"
												onClick={() => {
													setPeople([...people, { id: p.id, name: p.name || p.email, hasApp: p.hasApp }]);
													setSearch("");
												}}
												className="flex w-full items-center gap-[8px] rounded-[10px] px-[10px] py-[6px] text-left text-sm text-[#141B2E] hover:bg-[#F1F4F8]"
											>
												<span className="min-w-0 flex-1 truncate">
													{p.name} <span className="text-xs text-[#9AA3B2]">{p.email}</span>
												</span>
												<AdminPill tone={p.hasApp ? "green" : "grey"}>{t(p.hasApp ? "superadmin.push.hasApp" : "superadmin.push.noApp")}</AdminPill>
											</button>
										</li>
									))}
								{found.data?.length === 0 && <li className="text-xs text-[#9AA3B2]">{t("superadmin.jobseekers.noMatch")}</li>}
							</ul>
						)}
					</Field>
				)}
				<Field label={t("superadmin.push.fields.deepLink")} htmlFor="push-link">
					<input id="push-link" value={deepLink} onChange={(e) => setDeepLink(e.target.value)} maxLength={300} placeholder="/jobs" className={inputClass("teal")} />
				</Field>
				<Field label={t("superadmin.push.fields.when")} htmlFor="push-when">
					<Dropdown
						id="push-when"
						label={t("superadmin.push.fields.when")}
						value={when}
						onChange={setWhen}
						options={[
							{ value: "now" as const, label: t("superadmin.push.now") },
							{ value: "later" as const, label: t("superadmin.push.later") },
						]}
					/>
					{when === "later" && <DateTimeField value={at} onChange={setAt} min={new Date().toLocaleDateString("en-CA")} />}
					{when === "now" && !ready && <p className="text-xs text-[#A67C00]">{t("superadmin.push.notReady")}</p>}
				</Field>
			</div>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			{confirming && <p className="mt-[14px] rounded-[12px] bg-[#FFF9E8] p-[12px] text-xs text-[#7A5B00]">{t("superadmin.push.confirm", { count: reachable })}</p>}
			<div className="mt-[16px] flex gap-[8px]">
				<button type="button" disabled={!ok || pending} onClick={submit} className={`${adminButton} flex-1`}>
					{when === "later" ? t("superadmin.push.schedule") : confirming ? t("superadmin.push.sendNow") : t("superadmin.push.send")}
				</button>
				<button type="button" disabled={pending} onClick={confirming ? () => setConfirming(false) : onClose} className={`${adminButtonOutline} flex-1`}>
					{confirming ? t("superadmin.preRegister.back") : t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}
