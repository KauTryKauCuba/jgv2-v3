import { EMPLOYEE_BANDS, LEAD_STATUSES, type LeadStatus, type LeadType, LEAD_TYPES, PARTNERSHIP_TYPES, type PartnershipType } from "@jobgiga-app/api/shared/leads";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dropdown } from "@/components/landing/dropdown";
import { Field } from "@/components/landing/field";
import { Modal } from "@/components/landing/modal";
import { downloadCsv } from "@/lib/download-csv";
import { inputClass, textareaClass } from "@/lib/landing/form-styles";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import { AdminCard, AdminPill, AdminSearch, adminButton, adminButtonOutline, adminRow, type PillTone } from "./superadmin-ui";

type Lead = Awaited<ReturnType<typeof orpc.salesInquiry.list.call>>[number];

const STATUS_TONE: Record<LeadStatus, PillTone> = { new: "blue", contacted: "gold", qualified: "green", closed: "grey", spam: "red" };
const quiet = { meta: { suppressErrorToast: true } };

/** v1's admin leads: the HRGiga demo requests and partnership enquiries. */
export function SuperadminLeadsView() {
	const { t } = useTranslation("common");
	const { date } = useDateFormat();
	const query = useQuery({ ...orpc.salesInquiry.list.queryOptions(), ...quiet, staleTime: 0 });
	const [search, setSearch] = useState("");
	const [type, setType] = useState<LeadType | "all">("all");
	const [status, setStatus] = useState<LeadStatus | "all">("all");
	const [open, setOpen] = useState<Lead | null>(null);
	const [adding, setAdding] = useState(false);
	const leads = query.data ?? [];
	const term = search.trim().toLowerCase();
	const visible = leads.filter(
		(l) =>
			(type === "all" || l.inquiryType === type) &&
			(status === "all" || l.status === status) &&
			(!term || [l.fullName, l.email, l.companyName, l.phone].some((v) => v?.toLowerCase().includes(term))),
	);
	const typeLabel = (key: string) => t(`superadmin.leads.types.${key}`, { defaultValue: key });

	function exportCsv() {
		downloadCsv(
			"jobgiga-leads.csv",
			["Date", "Type", "Status", "Name", "Email", "Phone", "Company", "Job title", "Employees", "HR today", "Modules", "Partnership", "Website", "Message", "Notes", "From"],
			visible.map((l) => [
				l.createdAt,
				l.inquiryType,
				l.status,
				l.fullName,
				l.email,
				[l.phoneCountryCode, l.phone].filter(Boolean).join(" "),
				l.companyName,
				l.jobTitle,
				l.employeeCountBand,
				[l.hrManagementMethod, l.hrManagementOther].filter(Boolean).join(": "),
				l.modulesInterested.join(", "),
				[...l.partnershipTypes, l.partnershipOtherNote].filter(Boolean).join(", "),
				l.companyWebsite,
				l.message,
				l.internalNotes,
				l.sourcePage,
			]),
		);
	}

	return (
		<SuperadminDashboardShell
			active="leads"
			heading={t("superadmin.nav.leads")}
			subheading={t("superadmin.leads.subheading")}
			headerAction={
				<button type="button" onClick={() => setAdding(true)} className={adminButton}>
					{t("superadmin.leads.add")}
				</button>
			}
		>
			{query.isPending ? (
				<SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
			) : query.isError ? (
				<SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
			) : (
				<AdminCard
					title={t("superadmin.leads.title")}
					count={leads.length}
					db="admin.leads.list"
					action={
						<button type="button" disabled={visible.length === 0} onClick={exportCsv} className={`${adminButtonOutline} h-[32px] px-[14px] text-xs`}>
							{t("superadmin.leads.export")}
						</button>
					}
				>
					<div className="flex flex-col gap-[8px] sm:flex-row">
						<AdminSearch value={search} onChange={setSearch} placeholder={t("superadmin.leads.search")} />
						<div className="sm:w-[190px]">
							<Dropdown
								label={t("superadmin.leads.type")}
								value={type}
								onChange={setType}
								options={[{ value: "all" as const, label: t("superadmin.leads.allTypes") }, ...LEAD_TYPES.map((value) => ({ value, label: typeLabel(value) }))]}
							/>
						</div>
						<div className="sm:w-[170px]">
							<Dropdown
								label={t("superadmin.leads.status")}
								value={status}
								onChange={setStatus}
								options={[
									{ value: "all" as const, label: t("superadmin.leads.allStatuses") },
									...LEAD_STATUSES.map((value) => ({ value, label: t(`superadmin.leads.statuses.${value}`) })),
								]}
							/>
						</div>
					</div>
					{visible.length === 0 ? (
						<p className="mt-[14px] text-sm text-[#9AA3B2]">{leads.length === 0 ? t("superadmin.leads.empty") : t("superadmin.jobseekers.noMatch")}</p>
					) : (
						<ul className="mt-[14px] flex flex-col gap-[8px]">
							{visible.slice(0, 300).map((l) => (
								<li key={l.id}>
									<button type="button" onClick={() => setOpen(l)} className={`flex w-full flex-wrap items-center gap-[10px] text-left hover:bg-[#F1F4F8] ${adminRow}`}>
										<div className="min-w-[180px] flex-1">
											<p className="truncate text-sm text-[#141B2E]">{l.fullName || l.email}</p>
											<p className="truncate text-xs text-[#9AA3B2]">{[l.companyName, l.email].filter(Boolean).join(" · ")}</p>
										</div>
										<AdminPill tone={l.inquiryType === "partnership" ? "gold" : "blue"}>{typeLabel(l.inquiryType)}</AdminPill>
										<AdminPill tone={STATUS_TONE[l.status] ?? "grey"}>{t(`superadmin.leads.statuses.${l.status}`)}</AdminPill>
										<span className="w-[92px] shrink-0 text-right text-xs text-[#9AA3B2]">{date(l.createdAt)}</span>
									</button>
								</li>
							))}
							{visible.length > 300 && <p className="text-xs text-[#9AA3B2]">{t("superadmin.users.narrow", { count: visible.length })}</p>}
						</ul>
					)}
				</AdminCard>
			)}
			{open && <LeadModal lead={open} typeLabel={typeLabel(open.inquiryType)} onClose={() => setOpen(null)} />}
			{adding && <AddLeadModal onClose={() => setAdding(false)} />}
		</SuperadminDashboardShell>
	);
}

/** Everything the lead told us, and where we've got to with it. */
function LeadModal({ lead, typeLabel, onClose }: { lead: Lead; typeLabel: string; onClose: () => void }) {
	const { t } = useTranslation("common");
	const { dateTime } = useDateFormat();
	const queryClient = useQueryClient();
	const [status, setStatus] = useState<LeadStatus>(lead.status);
	const [notes, setNotes] = useState(lead.internalNotes ?? "");
	const [error, setError] = useState<string | null>(null);
	const save = useMutation({
		...orpc.salesInquiry.updateStatus.mutationOptions(),
		...quiet,
		onSuccess: async () => {
			onClose();
			await queryClient.invalidateQueries({ queryKey: orpc.salesInquiry.key() });
		},
		onError: (err) => setError(err.message),
	});
	const partnership = [...lead.partnershipTypes.map((p) => t(`leads.partnershipTypes.${p}`, { defaultValue: p })), lead.partnershipOtherNote].filter(Boolean).join(", ");
	const facts: [string, React.ReactNode][] = [
		[t("leads.email"), <a key="e" href={`mailto:${lead.email}`} className="text-brand-teal-dark hover:underline">{lead.email}</a>],
		[t("leads.phone"), [lead.phoneCountryCode, lead.phone].filter(Boolean).join(" ")],
		[t("leads.company"), lead.companyName],
		[t("leads.jobTitle"), lead.jobTitle],
		[t("leads.website"), lead.companyWebsite],
		[t("leads.employees"), lead.employeeCountBand],
		[t("leads.hrToday"), [lead.hrManagementMethod, lead.hrManagementOther].filter(Boolean).join(": ")],
		[t("leads.modules"), lead.modulesInterested.join(", ")],
		[t("leads.partnership"), partnership],
		[t("superadmin.leads.source"), lead.sourcePage],
		[t("superadmin.leads.received"), dateTime(lead.createdAt)],
	];
	return (
		<Modal large onClose={save.isPending ? undefined : onClose} ariaLabel={lead.fullName || lead.email}>
			<p className="text-base font-semibold text-[#141B2E]">{lead.fullName || lead.email}</p>
			<p className="text-xs text-[#9AA3B2]">{typeLabel}</p>
			<dl data-db="admin.leads.details" className="mt-[16px] grid grid-cols-1 gap-x-[20px] gap-y-[10px] sm:grid-cols-2">
				{facts
					.filter(([, value]) => value)
					.map(([label, value]) => (
						<div key={label} className="min-w-0">
							<dt className="text-xs text-[#9AA3B2]">{label}</dt>
							<dd className="break-words text-sm text-[#141B2E]">{value}</dd>
						</div>
					))}
			</dl>
			{lead.message && <p className="mt-[14px] whitespace-pre-wrap rounded-[12px] bg-[#F8FAFB] p-[12px] text-sm text-[#4B5468]">{lead.message}</p>}
			<div className="mt-[18px] flex flex-col gap-[12px]">
				<Field label={t("superadmin.leads.status")} htmlFor="lead-status" db="admin.leads.status">
					<Dropdown
						id="lead-status"
						label={t("superadmin.leads.status")}
						value={status}
						onChange={setStatus}
						options={LEAD_STATUSES.map((value) => ({ value, label: t(`superadmin.leads.statuses.${value}`) }))}
					/>
				</Field>
				<Field label={t("superadmin.leads.notes")} htmlFor="lead-notes">
					<textarea id="lead-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} className={textareaClass("teal")} />
				</Field>
			</div>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			<div className="mt-[16px] flex gap-[8px]">
				<button type="button" disabled={save.isPending} onClick={() => save.mutate({ id: lead.id, status, internalNotes: notes })} className={`${adminButton} flex-1`}>
					{t("referrals.save")}
				</button>
				<button type="button" disabled={save.isPending} onClick={onClose} className={`${adminButtonOutline} flex-1`}>
					{t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}

/** A lead from a call or an event. */
function AddLeadModal({ onClose }: { onClose: () => void }) {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const [type, setType] = useState<LeadType>("demo_request");
	const [form, setForm] = useState({ firstName: "", lastName: "", email: "", companyName: "", code: "+60", phone: "", jobTitle: "", notes: "" });
	const [band, setBand] = useState<(typeof EMPLOYEE_BANDS)[number]>("1 - 50");
	const [kinds, setKinds] = useState<PartnershipType[]>([]);
	const [error, setError] = useState<string | null>(null);
	const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
	const create = useMutation({
		...orpc.salesInquiry.create.mutationOptions(),
		...quiet,
		onSuccess: async () => {
			onClose();
			await queryClient.invalidateQueries({ queryKey: orpc.salesInquiry.key() });
		},
		onError: (err) => setError(err.message),
	});
	function submit() {
		setError(null);
		const shared = { email: form.email, companyName: form.companyName, phoneCountryCode: form.code, phone: form.phone, internalNotes: form.notes || undefined };
		if (type === "demo_request") {
			create.mutate({ inquiryType: type, ...shared, firstName: form.firstName, lastName: form.lastName, jobTitle: form.jobTitle || undefined, employeeCountBand: band });
		} else {
			create.mutate({ inquiryType: type, ...shared, fullName: `${form.firstName} ${form.lastName}`.trim(), jobTitle: form.jobTitle, partnershipTypes: kinds });
		}
	}
	const ready =
		form.firstName.trim() &&
		form.lastName.trim() &&
		form.email.trim() &&
		form.companyName.trim() &&
		form.phone.trim() &&
		(type === "demo_request" || (form.jobTitle.trim() && kinds.length > 0));
	const input = inputClass("teal");
	return (
		<Modal large onClose={create.isPending ? undefined : onClose} ariaLabel={t("superadmin.leads.add")}>
			<p className="text-base font-semibold text-[#141B2E]">{t("superadmin.leads.add")}</p>
			<p className="mt-[2px] text-xs text-[#4B5468]">{t("superadmin.leads.addHint")}</p>
			<div className="mt-[16px] grid grid-cols-1 gap-[12px] sm:grid-cols-2">
				<Field label={t("superadmin.leads.type")} htmlFor="lead-type" className="sm:col-span-2">
					<Dropdown
						id="lead-type"
						label={t("superadmin.leads.type")}
						value={type}
						onChange={setType}
						options={LEAD_TYPES.map((value) => ({ value, label: t(`superadmin.leads.types.${value}`) }))}
					/>
				</Field>
				<Field label={t("leads.firstName")} htmlFor="lead-first" required>
					<input id="lead-first" value={form.firstName} onChange={set("firstName")} className={input} />
				</Field>
				<Field label={t("leads.lastName")} htmlFor="lead-last" required>
					<input id="lead-last" value={form.lastName} onChange={set("lastName")} className={input} />
				</Field>
				<Field label={t("leads.email")} htmlFor="lead-email" required>
					<input id="lead-email" type="email" value={form.email} onChange={set("email")} className={input} />
				</Field>
				<Field label={t("leads.phone")} htmlFor="lead-phone" required>
					<div className="flex gap-[6px]">
						<input value={form.code} onChange={set("code")} aria-label={t("leads.countryCode")} className={`${input} !w-[72px]`} />
						<input id="lead-phone" type="tel" value={form.phone} onChange={set("phone")} className={input} />
					</div>
				</Field>
				<Field label={t("leads.company")} htmlFor="lead-company" required>
					<input id="lead-company" value={form.companyName} onChange={set("companyName")} className={input} />
				</Field>
				<Field label={t("leads.jobTitle")} htmlFor="lead-job" required={type === "partnership"}>
					<input id="lead-job" value={form.jobTitle} onChange={set("jobTitle")} className={input} />
				</Field>
				{type === "demo_request" ? (
					<Field label={t("leads.employees")} htmlFor="lead-band" required>
						<Dropdown id="lead-band" label={t("leads.employees")} value={band} onChange={setBand} options={EMPLOYEE_BANDS.map((value) => ({ value, label: value }))} />
					</Field>
				) : (
					<Field label={t("leads.partnership")} htmlFor="lead-kinds" required className="sm:col-span-2">
						<div className="flex flex-wrap gap-[14px]">
							{PARTNERSHIP_TYPES.map((kind) => (
								<label key={kind} className="flex items-center gap-[6px] text-sm text-[#4B5468]">
									<input
										type="checkbox"
										checked={kinds.includes(kind)}
										onChange={(e) => setKinds(e.target.checked ? [...kinds, kind] : kinds.filter((k) => k !== kind))}
									/>
									{t(`leads.partnershipTypes.${kind}`)}
								</label>
							))}
						</div>
					</Field>
				)}
				<Field label={t("superadmin.leads.notes")} htmlFor="lead-new-notes" className="sm:col-span-2">
					<textarea id="lead-new-notes" value={form.notes} onChange={set("notes")} rows={2} maxLength={2000} className={textareaClass("teal")} />
				</Field>
			</div>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			<div className="mt-[16px] flex gap-[8px]">
				<button type="button" disabled={!ready || create.isPending} onClick={submit} className={`${adminButton} flex-1`}>
					{t("superadmin.leads.add")}
				</button>
				<button type="button" disabled={create.isPending} onClick={onClose} className={`${adminButtonOutline} flex-1`}>
					{t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}
