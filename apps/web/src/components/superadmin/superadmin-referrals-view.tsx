import { REFERRAL_FILE_TYPES } from "@jobgiga-app/api/shared/referrals";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CompanyLogo } from "@/components/companies/company-logo";
import { Dropdown } from "@/components/landing/dropdown";
import { Field } from "@/components/landing/field";
import { PlusIcon, TrashIcon, UserIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { Switch } from "@/components/landing/switch";
import { ClaimStatusPill } from "@/components/referrals/claim-status";
import { FilePick } from "@/components/referrals/file-pick";
import { inputClass, textareaClass } from "@/lib/landing/form-styles";
import { formatSen } from "@/lib/money";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import { AdminCard, AdminEmpty, AdminNote, AdminPill, AdminSearch, AdminStat, AdminTabs, adminButton, adminRow, adminRowButton, adminRowButtonDanger, ConfirmModal } from "./superadmin-ui";

type Seeker = Awaited<ReturnType<typeof orpc.admin.listJobseekerReferrals.call>>[number];
type Company = Awaited<ReturnType<typeof orpc.admin.listEmployerReferrals.call>>["companies"][number];
type Claim = Awaited<ReturnType<typeof orpc.admin.listEmployerCommissions.call>>[number];
type Tab = "jobseekers" | "leaderboard" | "companies" | "commissions";
const PERIODS = ["all", "month", "week", "today"] as const;
const SHOWN = 200;

const quiet = { meta: { suppressErrorToast: true } };

function Avatar({ url }: { url: string | null }) {
	return url ? (
		<img src={url} alt="" className="h-[36px] w-[36px] shrink-0 rounded-full object-cover" />
	) : (
		<span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-brand-teal-soft text-brand-teal-dark">
			<UserIcon className="h-[15px] w-[15px]" />
		</span>
	);
}

/**
 * v1's admin referral pages (jobseeker referrals, leaderboard, employer
 * referrals, commission claims), as one page with tabs.
 */
export function SuperadminReferralsView() {
	const { t } = useTranslation("common");
	const [tab, setTab] = useState<Tab>("jobseekers");
	const claimsQuery = useQuery({ ...orpc.admin.listEmployerCommissions.queryOptions(), ...quiet });
	const waiting = (claimsQuery.data ?? []).filter((c) => c.status === "pending_review").length;
	return (
		<SuperadminDashboardShell active="referrals" heading={t("superadmin.nav.referrals")} subheading={t("superadmin.referrals.subheading")}>
			<AdminTabs<Tab>
				value={tab}
				onChange={setTab}
				tabs={[
					{ key: "jobseekers", label: t("superadmin.referrals.tabs.jobseekers") },
					{ key: "leaderboard", label: t("superadmin.referrals.tabs.leaderboard") },
					{ key: "companies", label: t("superadmin.referrals.tabs.companies") },
					{ key: "commissions", label: t("superadmin.referrals.tabs.commissions"), count: waiting },
				]}
			/>
			{tab === "jobseekers" && <Jobseekers />}
			{tab === "leaderboard" && <Leaderboard />}
			{tab === "companies" && <Companies />}
			{tab === "commissions" && <Commissions />}
		</SuperadminDashboardShell>
	);
}

function Jobseekers() {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const query = useQuery({ ...orpc.admin.listJobseekerReferrals.queryOptions(), ...quiet });
	const [search, setSearch] = useState("");
	const [openId, setOpenId] = useState<string | null>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.admin.listJobseekerReferrals.key() });
	const toggle = useMutation({ ...orpc.admin.toggleJobseekerReferralActivation.mutationOptions(), onSuccess: refresh });
	if (query.isPending) return <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>;
	if (!query.data) return <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>;
	const term = search.trim().toLowerCase();
	const rows = query.data.filter((s) => !term || [s.name, s.email, s.code].some((v) => v?.toLowerCase().includes(term)));
	// People whose code is on come first.
	rows.sort((a, b) => Number(b.active) - Number(a.active) || b.joined - a.joined);
	const open = query.data.find((s) => s.userId === openId);
	return (
		<>
			<div className="mb-[16px] grid grid-cols-2 gap-[10px] sm:grid-cols-3">
				<AdminStat label={t("superadmin.referrals.codesOn")} value={query.data.filter((s) => s.active).length} />
				<AdminStat label={t("superadmin.referrals.joinedTotal")} value={query.data.reduce((sum, s) => sum + s.joined, 0)} />
			</div>
			<AdminCard title={t("superadmin.referrals.seekersTitle")} count={query.data.length} db="admin.referrals.jobseekers">
				<AdminSearch value={search} onChange={setSearch} placeholder={t("superadmin.referrals.seekersSearch")} />
				{rows.length === 0 ? (
					<p className="mt-[14px] text-sm text-[#9AA3B2]">{t("superadmin.jobseekers.noMatch")}</p>
				) : (
					<ul className="mt-[14px] flex flex-col gap-[8px]">
						{rows.slice(0, SHOWN).map((s) => (
							<li key={s.userId} className={`flex flex-wrap items-center gap-[10px] ${adminRow}`}>
								<Avatar url={s.avatarUrl} />
								<div className="min-w-[160px] flex-1">
									<p className="truncate text-sm text-[#141B2E]">{s.name || s.email}</p>
									<p className="truncate text-xs text-[#9AA3B2]">{s.email}</p>
								</div>
								{s.code && <span className="font-mono text-xs text-[#4B5468]">{s.code}</span>}
								<AdminPill tone={s.joined > 0 ? "green" : "grey"}>{t("superadmin.referrals.joined", { count: s.joined })}</AdminPill>
								<button type="button" onClick={() => setOpenId(s.userId)} className={adminRowButton}>
									{t("superadmin.referrals.details")}
								</button>
								<Switch
									accent="teal"
									on={s.active}
									label={t("superadmin.referrals.switchSeeker", { name: s.name || s.email })}
									disabled={toggle.isPending}
									onChange={() => toggle.mutate({ userId: s.userId, active: !s.active })}
								/>
							</li>
						))}
						{rows.length > SHOWN && <p className="text-xs text-[#9AA3B2]">{t("superadmin.users.narrow", { count: rows.length })}</p>}
					</ul>
				)}
			</AdminCard>
			{open && <SeekerDetails seeker={open} onClose={() => setOpenId(null)} refresh={refresh} />}
		</>
	);
}

/** One jobseeker's milestones, and who joined with their code. */
function SeekerDetails({ seeker, onClose, refresh }: { seeker: Seeker; onClose: () => void; refresh: () => Promise<unknown> }) {
	const { t } = useTranslation("common");
	const { date } = useDateFormat();
	const joinsQuery = useQuery({ ...orpc.admin.listJobseekerReferralJoins.queryOptions({ input: { userId: seeker.userId } }), ...quiet });
	const [target, setTarget] = useState("");
	const [error, setError] = useState<string | null>(null);
	const options = {
		...quiet,
		onSuccess: async () => {
			setTarget("");
			await refresh();
		},
		onError: (err: Error) => setError(err.message),
	};
	const add = useMutation({ ...orpc.admin.addJobseekerReferralTier.mutationOptions(), ...options });
	const remove = useMutation({ ...orpc.admin.deleteJobseekerReferralTier.mutationOptions(), ...options });
	const joins = joinsQuery.data ?? [];
	return (
		<Modal large onClose={onClose} ariaLabel={seeker.name || seeker.email}>
			<p className="text-base font-semibold text-[#141B2E]">{seeker.name || seeker.email}</p>
			<p className="text-xs text-[#9AA3B2]">{[seeker.email, seeker.code].filter(Boolean).join(" · ")}</p>

			<p data-db="admin.referrals.milestones" className="mt-[18px] text-sm text-[#141B2E]">
				{t("superadmin.referrals.milestones")}
			</p>
			<p className="text-xs text-[#4B5468]">{t("superadmin.referrals.milestonesHint")}</p>
			<div className="mt-[10px] flex flex-wrap items-center gap-[8px]">
				{[...seeker.milestones]
					.sort((a, b) => a.target - b.target)
					.map((m) => (
						<span key={m.id} className="flex items-center gap-[6px] rounded-full bg-brand-teal-soft px-[12px] py-[4px] text-xs text-brand-teal-dark">
							{t("superadmin.referrals.milestone", { count: m.target })}
							<button type="button" aria-label={t("superadmin.referrals.removeMilestone", { count: m.target })} onClick={() => remove.mutate({ id: m.id })} className="hover:opacity-60">
								<TrashIcon className="h-[11px] w-[11px]" />
							</button>
						</span>
					))}
				<form
					className="flex items-center gap-[6px]"
					onSubmit={(e) => {
						e.preventDefault();
						setError(null);
						add.mutate({ userId: seeker.userId, target: Number(target) });
					}}
				>
					<input
						type="number"
						min={1}
						value={target}
						onChange={(e) => setTarget(e.target.value)}
						placeholder="10"
						aria-label={t("superadmin.referrals.newMilestone")}
						className="h-[30px] w-[74px] rounded-full border border-black/[0.1] px-[12px] text-xs outline-none focus:border-brand-teal-dark"
					/>
					<button type="submit" disabled={!target || add.isPending} className={`${adminRowButton} flex items-center gap-[4px]`}>
						<PlusIcon className="h-[10px] w-[10px]" />
						{t("superadmin.referrals.addMilestone")}
					</button>
				</form>
			</div>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}

			<p className="mt-[18px] text-sm text-[#141B2E]">{t("superadmin.referrals.whoJoined", { count: joins.length })}</p>
			{joins.length === 0 ? (
				<p className="mt-[8px] text-xs text-[#9AA3B2]">{joinsQuery.isPending ? t("nav.loading") : t("superadmin.referrals.nobodyYet")}</p>
			) : (
				<ul className="mt-[8px] flex flex-col gap-[6px]">
					{joins.map((j) => (
						<li key={j.id} className={`flex items-center gap-[10px] ${adminRow}`}>
							<Avatar url={j.avatarUrl} />
							<div className="min-w-0 flex-1">
								<p className="truncate text-sm text-[#141B2E]">{j.name || j.email}</p>
								<p className="truncate text-xs text-[#9AA3B2]">{j.email}</p>
							</div>
							<span className="shrink-0 text-xs text-[#9AA3B2]">{date(j.joinedAt)}</span>
						</li>
					))}
				</ul>
			)}
			<button type="button" onClick={onClose} className={`${adminButton} mt-[18px] w-full`}>
				{t("common.close")}
			</button>
		</Modal>
	);
}

function Leaderboard() {
	const { t } = useTranslation("common");
	const [period, setPeriod] = useState<(typeof PERIODS)[number]>("all");
	const query = useQuery({ ...orpc.admin.getJobseekerReferralLeaderboard.queryOptions({ input: { period } }), ...quiet });
	const data = query.data;
	return (
		<AdminCard
			title={t("superadmin.referrals.leaderboardTitle")}
			db="admin.referrals.leaderboard"
			action={
				<div className="w-[170px]">
					<Dropdown
						label={t("superadmin.referrals.period")}
						value={period}
						onChange={setPeriod}
						options={PERIODS.map((value) => ({ value, label: t(`superadmin.referrals.periods.${value}`) }))}
					/>
				</div>
			}
		>
			{query.isPending ? (
				<p className="text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
			) : !data || data.rows.length === 0 ? (
				<AdminEmpty>{t("superadmin.referrals.nobodyYet")}</AdminEmpty>
			) : (
				<>
					<p className="mb-[12px] text-xs text-[#4B5468]">{t("superadmin.referrals.leaderboardSum", { people: data.totalJoined, codes: data.codesWithJoins })}</p>
					<ol className="flex flex-col gap-[8px]">
						{data.rows.map((r) => (
							<li key={r.userId} className={`flex items-center gap-[12px] ${adminRow}`}>
								<span className={`w-[26px] shrink-0 text-center text-sm font-semibold ${r.rank <= 3 ? "text-[#A67C00]" : "text-[#9AA3B2]"}`}>{r.rank}</span>
								<Avatar url={r.avatarUrl} />
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm text-[#141B2E]">{r.name || r.email}</p>
									<p className="truncate text-xs text-[#9AA3B2]">{[r.email, r.code].filter(Boolean).join(" · ")}</p>
								</div>
								<span className="shrink-0 text-sm font-semibold text-[#141B2E]">{t("superadmin.referrals.joined", { count: r.joined })}</span>
							</li>
						))}
					</ol>
				</>
			)}
		</AdminCard>
	);
}

function Companies() {
	const { t } = useTranslation("common");
	const query = useQuery({ ...orpc.admin.listEmployerReferrals.queryOptions(), ...quiet });
	const [search, setSearch] = useState("");
	const [settingUp, setSettingUp] = useState<Company | null>(null);
	const [turningOff, setTurningOff] = useState<Company | null>(null);
	const [details, setDetails] = useState<Company | null>(null);
	const [editingRates, setEditingRates] = useState(false);
	const queryClient = useQueryClient();
	const [error, setError] = useState<string | null>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.admin.listEmployerReferrals.key() });
	const turnOff = useMutation({
		...orpc.admin.toggleReferralActivation.mutationOptions(),
		...quiet,
		onSuccess: async () => {
			setTurningOff(null);
			await refresh();
		},
		onError: (err) => setError(err.message),
	});
	if (query.isPending) return <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>;
	if (!query.data) return <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>;
	const { companies, rates } = query.data;
	const term = search.trim().toLowerCase();
	const rows = companies.filter((c) => !term || [c.name, c.email, c.code].some((v) => v?.toLowerCase().includes(term)));
	rows.sort((a, b) => Number(b.active) - Number(a.active) || b.referred - a.referred);
	return (
		<>
			<AdminNote>{t("superadmin.referrals.billingNote")}</AdminNote>
			<AdminCard
				title={t("superadmin.referrals.companiesTitle")}
				count={companies.length}
				db="admin.referrals.companies"
				action={
					<button type="button" onClick={() => setEditingRates(true)} className={adminRowButton}>
						{t("superadmin.referrals.rates", { rates: rates.map((r) => `${r}%`).join(", ") })}
					</button>
				}
			>
				<AdminSearch value={search} onChange={setSearch} placeholder={t("superadmin.referrals.companiesSearch")} />
				{rows.length === 0 ? (
					<p className="mt-[14px] text-sm text-[#9AA3B2]">{t("superadmin.jobseekers.noMatch")}</p>
				) : (
					<ul className="mt-[14px] flex flex-col gap-[8px]">
						{rows.slice(0, SHOWN).map((c) => (
							<li key={c.id} className={`flex flex-wrap items-center gap-[10px] ${adminRow}`}>
								<CompanyLogo url={c.logoUrl} size={36} />
								<div className="min-w-[160px] flex-1">
									<p className="truncate text-sm text-[#141B2E]">{c.name}</p>
									<p className="truncate text-xs text-[#9AA3B2]">
										{[c.code, c.active && c.commissionPercent ? `${c.commissionPercent}%` : null].filter(Boolean).join(" · ") || t("superadmin.referrals.notOn")}
									</p>
								</div>
								{c.unclaimedSen > 0 && <AdminPill tone="gold">{t("superadmin.referrals.owed", { amount: formatSen(c.unclaimedSen) })}</AdminPill>}
								<button type="button" disabled={c.referred === 0} onClick={() => setDetails(c)} className={adminRowButton}>
									{t("superadmin.referrals.referredCount", { count: c.referred })}
								</button>
								{c.active && (
									<button type="button" onClick={() => setSettingUp(c)} className={adminRowButton}>
										{t("superadmin.referrals.edit")}
									</button>
								)}
								<Switch
									accent="teal"
									on={c.active}
									label={t("superadmin.referrals.switchCompany", { name: c.name })}
									onChange={() => {
										setError(null);
										if (c.active) setTurningOff(c);
										else setSettingUp(c);
									}}
								/>
							</li>
						))}
						{rows.length > SHOWN && <p className="text-xs text-[#9AA3B2]">{t("superadmin.users.narrow", { count: rows.length })}</p>}
					</ul>
				)}
			</AdminCard>
			{settingUp && <CompanySetup company={settingUp} rates={rates} onClose={() => setSettingUp(null)} refresh={refresh} />}
			{editingRates && <RatesModal rates={rates} onClose={() => setEditingRates(false)} refresh={refresh} />}
			{details && <CompanyDetails company={details} onClose={() => setDetails(null)} />}
			{turningOff && (
				<ConfirmModal
					title={t("superadmin.referrals.turnOffTitle", { name: turningOff.name })}
					body={t("superadmin.referrals.turnOffBody")}
					confirmLabel={t("superadmin.referrals.turnOff")}
					danger
					pending={turnOff.isPending}
					error={error}
					onConfirm={() => turnOff.mutate({ organizationId: turningOff.id, active: false })}
					onClose={() => setTurningOff(null)}
				/>
			)}
		</>
	);
}

/** Switching a company on, or changing its rate and code. */
function CompanySetup({ company, rates, onClose, refresh }: { company: Company; rates: number[]; onClose: () => void; refresh: () => Promise<unknown> }) {
	const { t } = useTranslation("common");
	const options = [...new Set([...rates, ...(company.commissionPercent ? [company.commissionPercent] : [])])].sort((a, b) => a - b);
	const [rate, setRate] = useState(String(company.commissionPercent ?? options[0] ?? 15));
	const [code, setCode] = useState(company.code ?? "");
	const [error, setError] = useState<string | null>(null);
	const save = useMutation({
		...orpc.admin.toggleReferralActivation.mutationOptions(),
		...quiet,
		onSuccess: async () => {
			onClose();
			await refresh();
		},
		onError: (err) => setError(err.message),
	});
	return (
		<ConfirmModal
			title={t("superadmin.referrals.setupTitle", { name: company.name })}
			body={t("superadmin.referrals.setupBody")}
			confirmLabel={company.active ? t("referrals.save") : t("superadmin.referrals.turnOn")}
			pending={save.isPending}
			error={error}
			onConfirm={() => {
				setError(null);
				save.mutate({ organizationId: company.id, active: true, commissionPercent: Number(rate), customCode: code || undefined });
			}}
			onClose={onClose}
		>
			<Field label={t("superadmin.referrals.rate")} htmlFor="referral-rate" required>
				<Dropdown id="referral-rate" label={t("superadmin.referrals.rate")} value={rate} onChange={setRate} options={options.map((r) => ({ value: String(r), label: `${r}%` }))} />
			</Field>
			<Field label={t("superadmin.referrals.code")} htmlFor="referral-company-code">
				<input
					id="referral-company-code"
					value={code}
					onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
					maxLength={30}
					placeholder={t("superadmin.referrals.codeHint")}
					className={inputClass("teal")}
				/>
			</Field>
		</ConfirmModal>
	);
}

function RatesModal({ rates, onClose, refresh }: { rates: number[]; onClose: () => void; refresh: () => Promise<unknown> }) {
	const { t } = useTranslation("common");
	const [text, setText] = useState(rates.join(", "));
	const [error, setError] = useState<string | null>(null);
	const save = useMutation({
		...orpc.admin.updateReferralTiers.mutationOptions(),
		...quiet,
		onSuccess: async () => {
			onClose();
			await refresh();
		},
		onError: () => setError(t("superadmin.referrals.ratesError")),
	});
	return (
		<ConfirmModal
			title={t("superadmin.referrals.ratesTitle")}
			body={t("superadmin.referrals.ratesBody")}
			confirmLabel={t("referrals.save")}
			pending={save.isPending}
			error={error}
			onConfirm={() => {
				setError(null);
				const values = text.split(/[,\s]+/).filter(Boolean).map((v) => Number(v.replace("%", "")));
				if (values.length === 0 || values.some((v) => !Number.isInteger(v) || v < 1 || v > 100)) return setError(t("superadmin.referrals.ratesError"));
				save.mutate({ rates: values });
			}}
			onClose={onClose}
		>
			<input value={text} onChange={(e) => setText(e.target.value)} aria-label={t("superadmin.referrals.ratesTitle")} className={inputClass("teal")} />
		</ConfirmModal>
	);
}

function CompanyDetails({ company, onClose }: { company: Company; onClose: () => void }) {
	const { t } = useTranslation("common");
	const { date } = useDateFormat();
	const query = useQuery({ ...orpc.admin.getEmployerReferralDetails.queryOptions({ input: { organizationId: company.id } }), ...quiet });
	return (
		<Modal large onClose={onClose} ariaLabel={company.name}>
			<p className="text-base font-semibold text-[#141B2E]">{t("superadmin.referrals.referredBy", { name: company.name })}</p>
			<ul className="mt-[14px] flex flex-col gap-[8px]">
				{query.isPending && <li className="text-xs text-[#9AA3B2]">{t("nav.loading")}</li>}
				{(query.data ?? []).map((c) => (
					<li key={c.id} className={`flex items-center gap-[10px] ${adminRow}`}>
						<CompanyLogo url={c.logoUrl} size={36} verified={c.verified} />
						<div className="min-w-0 flex-1">
							<p className="truncate text-sm text-[#141B2E]">{c.name}</p>
							<p className="truncate text-xs text-[#9AA3B2]">{[c.code, date(c.joinedAt)].filter(Boolean).join(" · ")}</p>
						</div>
						<div className="shrink-0 text-right text-xs text-[#4B5468]">
							<p>{t("superadmin.referrals.spent", { amount: formatSen(c.spentSen) })}</p>
							<p>{t("superadmin.referrals.commission", { amount: formatSen(c.commissionSen) })}</p>
						</div>
					</li>
				))}
			</ul>
			<button type="button" onClick={onClose} className={`${adminButton} mt-[18px] w-full`}>
				{t("common.close")}
			</button>
		</Modal>
	);
}

type ClaimAction = "approve" | "revision" | "reject" | "paid";

function Commissions() {
	const { t } = useTranslation("common");
	const { date } = useDateFormat();
	const query = useQuery({ ...orpc.admin.listEmployerCommissions.queryOptions(), ...quiet });
	const [acting, setActing] = useState<{ claim: Claim; action: ClaimAction } | null>(null);
	if (query.isPending) return <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>;
	if (!query.data) return <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>;
	return (
		<AdminCard title={t("superadmin.referrals.claimsTitle")} count={query.data.length} db="admin.referrals.claims">
			{query.data.length === 0 ? (
				<AdminEmpty>{t("superadmin.referrals.claimsEmpty")}</AdminEmpty>
			) : (
				<ul className="flex flex-col gap-[8px]">
					{query.data.map((c) => {
						const actions: ClaimAction[] =
							c.status === "pending_review"
								? ["approve", "revision", "reject"]
								: c.status === "sent_to_finance"
									? ["paid"]
									: c.status === "awaiting_invoice" || c.status === "needs_revision"
										? ["reject"]
										: [];
						return (
							<li key={c.id} className={adminRow}>
								<div className="flex flex-wrap items-center gap-[10px]">
									<CompanyLogo url={c.companyLogoUrl} size={36} />
									<div className="min-w-[160px] flex-1">
										<p className="truncate text-sm text-[#141B2E]">{c.companyName}</p>
										<p className="truncate text-xs text-[#9AA3B2]">
											{[c.claimNumber, date(c.createdAt), c.requestedByName, c.invoiceNumber].filter(Boolean).join(" · ")}
										</p>
									</div>
									<span className="text-sm font-semibold text-[#141B2E]">{formatSen(c.amountSen)}</span>
									<ClaimStatusPill status={c.status} />
								</div>
								{c.lines.length > 0 && (
									<ul className="mt-[8px] flex flex-col gap-[2px] text-xs text-[#4B5468]">
										{c.lines.map((l) => (
											<li key={`${l.companyName}-${l.createdAt}-${l.commissionSen}`} className="flex justify-between gap-[10px]">
												<span className="truncate">{t("superadmin.referrals.line", { company: l.companyName, spent: formatSen(l.amountSen), rate: l.rate })}</span>
												<span className="shrink-0">{formatSen(l.commissionSen)}</span>
											</li>
										))}
									</ul>
								)}
								{(c.revisionNotes || c.rejectionReason) && <p className="mt-[8px] text-xs text-[#C0362C]">{c.revisionNotes ?? c.rejectionReason}</p>}
								{c.status === "paid" && c.payoutReference && (
									<p className="mt-[8px] text-xs text-[#4B5468]">{t("referrals.employer.paidWith", { date: c.paidAt ? date(c.paidAt) : "", reference: c.payoutReference })}</p>
								)}
								<div className="mt-[10px] flex flex-wrap gap-[6px]">
									{c.invoiceUrl && (
										<a href={c.invoiceUrl} target="_blank" rel="noopener noreferrer" className={adminRowButton}>
											{t("referrals.invoice")}
										</a>
									)}
									{c.paymentProofUrl && (
										<a href={c.paymentProofUrl} target="_blank" rel="noopener noreferrer" className={adminRowButton}>
											{t("referrals.receipt")}
										</a>
									)}
									{actions.map((action) => (
										<button
											key={action}
											type="button"
											onClick={() => setActing({ claim: c, action })}
											className={action === "reject" ? adminRowButtonDanger : adminRowButton}
										>
											{t(`superadmin.referrals.actions.${action}`)}
										</button>
									))}
								</div>
							</li>
						);
					})}
				</ul>
			)}
			{acting && <ClaimActionModal {...acting} onClose={() => setActing(null)} />}
		</AdminCard>
	);
}

function ClaimActionModal({ claim, action, onClose }: { claim: Claim; action: ClaimAction; onClose: () => void }) {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const [notes, setNotes] = useState("");
	const [reference, setReference] = useState("");
	const [paidOn, setPaidOn] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date()));
	const [proof, setProof] = useState<File | null>(null);
	const [error, setError] = useState<string | null>(null);
	const options = {
		...quiet,
		onSuccess: async () => {
			onClose();
			await queryClient.invalidateQueries({ queryKey: orpc.admin.listEmployerCommissions.key() });
		},
		onError: (err: Error) => setError(err.message),
	};
	const review = useMutation({ ...orpc.admin.reviewEmployerCommission.mutationOptions(), ...options });
	const pay = useMutation({ ...orpc.admin.markEmployerCommissionPaid.mutationOptions(), ...options });
	const needsNotes = action === "revision" || action === "reject";
	return (
		<ConfirmModal
			title={t(`superadmin.referrals.actionTitle.${action}`, { number: claim.claimNumber, amount: formatSen(claim.amountSen) })}
			body={t(`superadmin.referrals.actionBody.${action}`)}
			confirmLabel={t(`superadmin.referrals.actions.${action}`)}
			danger={action === "reject"}
			pending={review.isPending || pay.isPending}
			disabled={(needsNotes && !notes.trim()) || (action === "paid" && (!reference.trim() || !paidOn))}
			error={error}
			onConfirm={() => {
				setError(null);
				if (action === "paid") pay.mutate({ claimId: claim.id, paymentDate: paidOn, paymentReference: reference, proof: proof ?? undefined });
				else review.mutate({ claimId: claim.id, action, notes: notes.trim() || undefined });
			}}
			onClose={onClose}
		>
			{needsNotes && (
				<textarea
					value={notes}
					onChange={(e) => setNotes(e.target.value)}
					rows={3}
					placeholder={t("superadmin.referrals.notesPlaceholder")}
					aria-label={t("superadmin.referrals.notesPlaceholder")}
					className={textareaClass("teal")}
				/>
			)}
			{action === "paid" && (
				<>
					<Field label={t("superadmin.referrals.paidOn")} htmlFor="paid-on" required>
						<input id="paid-on" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass("teal")} />
					</Field>
					<Field label={t("superadmin.referrals.paymentReference")} htmlFor="paid-ref" required>
						<input id="paid-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} className={inputClass("teal")} />
					</Field>
					<Field label={t("superadmin.referrals.paymentProof")} htmlFor="paid-proof">
						<FilePick file={proof} onChange={setProof} label={t("referrals.chooseFile")} accept={REFERRAL_FILE_TYPES.join(",")} removeLabel={t("referrals.removeFile")} />
					</Field>
				</>
			)}
		</ConfirmModal>
	);
}
