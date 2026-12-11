import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Dropdown } from "@/components/landing/dropdown";
import { SearchIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import {
	AdminCard,
	AdminNote,
	AdminPill,
	AdminSearch,
	adminButton,
	adminButtonOutline,
	adminRow,
	adminRowButtonDanger,
	ConfirmModal,
	type PillTone,
} from "./superadmin-ui";

type Grant = Awaited<ReturnType<typeof orpc.admin.listPromoGrants.call>>[number];
const STATUSES = ["active", "scheduled", "expired", "revoked"] as const;
const PROMO_TYPES = ["company_ads_launch", "job_ads_launch", "job_posting_unlimited"] as const;
type PromoType = (typeof PROMO_TYPES)[number];
const TONE: Record<string, PillTone> = { active: "green", scheduled: "blue", expired: "grey", revoked: "red" };
const quiet = { meta: { suppressErrorToast: true } };

/** v1's admin promos: free ads or unlimited job posts given to a company. */
export function SuperadminPromosView() {
	const { t } = useTranslation("common");
	const { date } = useDateFormat();
	const queryClient = useQueryClient();
	const query = useQuery({ ...orpc.admin.listPromoGrants.queryOptions(), ...quiet, staleTime: 0 });
	const [search, setSearch] = useState("");
	const [status, setStatus] = useState<(typeof STATUSES)[number] | "all">("all");
	const [granting, setGranting] = useState(false);
	const [revoking, setRevoking] = useState<Grant | null>(null);
	const [error, setError] = useState<string | null>(null);
	const grants = query.data ?? [];
	const term = search.trim().toLowerCase();
	const visible = grants.filter((g) => (status === "all" || g.status === status) && (!term || g.companyName.toLowerCase().includes(term)));
	const revoke = useMutation({
		...orpc.admin.revokePromoGrant.mutationOptions(),
		...quiet,
		onSuccess: async () => {
			setRevoking(null);
			await queryClient.invalidateQueries({ queryKey: orpc.admin.listPromoGrants.key() });
		},
		onError: (err) => setError(err.message),
	});

	return (
		<SuperadminDashboardShell
			active="promos"
			heading={t("superadmin.nav.promos")}
			subheading={t("superadmin.promos.subheading")}
			headerAction={
				<button type="button" onClick={() => setGranting(true)} className={adminButton}>
					{t("superadmin.promos.grant")}
				</button>
			}
		>
			<AdminNote>{t("superadmin.promos.note")}</AdminNote>
			{query.isPending ? (
				<SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
			) : query.isError ? (
				<SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
			) : (
				<AdminCard title={t("superadmin.promos.title")} count={grants.length} db="admin.promos.list">
					<div className="flex flex-col gap-[8px] sm:flex-row">
						<AdminSearch value={search} onChange={setSearch} placeholder={t("superadmin.promos.search")} />
						<div className="sm:w-[170px]">
							<Dropdown
								label={t("superadmin.leads.status")}
								value={status}
								onChange={setStatus}
								options={[
									{ value: "all" as const, label: t("superadmin.leads.allStatuses") },
									...STATUSES.map((value) => ({ value, label: t(`superadmin.promos.statuses.${value}`) })),
								]}
							/>
						</div>
					</div>
					{visible.length === 0 ? (
						<p className="mt-[14px] text-sm text-[#9AA3B2]">{grants.length === 0 ? t("superadmin.promos.empty") : t("superadmin.jobseekers.noMatch")}</p>
					) : (
						<ul className="mt-[14px] flex flex-col gap-[8px]">
							{visible.map((g) => (
								<li key={g.id} className={`flex flex-wrap items-center gap-[10px] ${adminRow}`}>
									<div className="min-w-[200px] flex-1">
										<p className="truncate text-sm text-[#141B2E]">{g.companyName}</p>
										<p className="text-xs text-[#9AA3B2]">
											{[
												t(`superadmin.promos.types.${g.promoType}`, { defaultValue: g.promoType }),
												t("superadmin.promos.dates", { from: date(g.startsAt), to: date(g.endsAt) }),
												g.discountPercent ? t("superadmin.promos.discount", { percent: g.discountPercent }) : null,
												g.grantedBy ? t("superadmin.promos.by", { name: g.grantedBy }) : null,
											]
												.filter(Boolean)
												.join(" · ")}
										</p>
									</div>
									<AdminPill tone={TONE[g.status] ?? "grey"}>{t(`superadmin.promos.statuses.${g.status}`)}</AdminPill>
									{(g.status === "active" || g.status === "scheduled") && (
										<button
											type="button"
											onClick={() => {
												setError(null);
												setRevoking(g);
											}}
											className={adminRowButtonDanger}
										>
											{t("superadmin.promos.revoke")}
										</button>
									)}
								</li>
							))}
						</ul>
					)}
				</AdminCard>
			)}
			{granting && <GrantModal onClose={() => setGranting(false)} />}
			{revoking && (
				<ConfirmModal
					title={t("superadmin.promos.revokeTitle", { name: revoking.companyName })}
					body={t("superadmin.promos.revokeBody")}
					confirmLabel={t("superadmin.promos.revoke")}
					danger
					pending={revoke.isPending}
					error={error}
					onConfirm={() => revoke.mutate({ grantId: revoking.id })}
					onClose={() => setRevoking(null)}
				/>
			)}
		</SuperadminDashboardShell>
	);
}

function GrantModal({ onClose }: { onClose: () => void }) {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const [search, setSearch] = useState("");
	const debounced = useDebouncedValue(search.trim(), 300);
	const [company, setCompany] = useState<{ id: string; name: string } | null>(null);
	const [types, setTypes] = useState<PromoType[]>([]);
	const [error, setError] = useState<string | null>(null);
	const companies = useQuery({ ...orpc.admin.listEmployersForPromo.queryOptions({ input: { search: debounced } }), ...quiet, enabled: !company });
	const grant = useMutation({
		...orpc.admin.grantPromos.mutationOptions(),
		...quiet,
		onSuccess: async (result) => {
			if (result.granted.length > 0) toast.success(t("superadmin.promos.granted", { count: result.granted.length }));
			if (result.skipped.length > 0) toast.info(t("superadmin.promos.skipped", { count: result.skipped.length }));
			onClose();
			await queryClient.invalidateQueries({ queryKey: orpc.admin.listPromoGrants.key() });
		},
		onError: (err) => setError(err.message),
	});
	return (
		<Modal large onClose={grant.isPending ? undefined : onClose} ariaLabel={t("superadmin.promos.grant")}>
			<p className="text-base font-semibold text-[#141B2E]">{t("superadmin.promos.grant")}</p>
			<p className="mt-[14px] text-xs text-[#4B5468]">{t("superadmin.promos.company")}</p>
			{company ? (
				<div className={`mt-[6px] flex items-center gap-[10px] ${adminRow}`}>
					<p className="min-w-0 flex-1 truncate text-sm text-[#141B2E]">{company.name}</p>
					<button type="button" onClick={() => setCompany(null)} className="text-xs text-brand-teal-dark hover:underline">
						{t("superadmin.promos.change")}
					</button>
				</div>
			) : (
				<>
					<div className="mt-[6px] flex items-center gap-[8px] rounded-[12px] border border-black/[0.1] px-[12px] focus-within:border-brand-teal-dark">
						<SearchIcon className="h-[13px] w-[13px] shrink-0 text-[#9AA3B2]" />
						<input
							type="search"
							value={search}
							onChange={(e) => setSearch(e.target.value)}
							placeholder={t("superadmin.promos.search")}
							aria-label={t("superadmin.promos.search")}
							className="h-[38px] w-full bg-transparent text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2]"
						/>
					</div>
					<ul className="mt-[8px] flex max-h-[220px] flex-col gap-[4px] overflow-y-auto">
						{(companies.data ?? []).map((c) => (
							<li key={c.id}>
								<button
									type="button"
									onClick={() => setCompany({ id: c.id, name: c.name })}
									className="w-full rounded-[10px] px-[10px] py-[7px] text-left text-sm text-[#141B2E] hover:bg-[#F1F4F8]"
								>
									{c.name}
									{c.email && <span className="block truncate text-xs text-[#9AA3B2]">{c.email}</span>}
								</button>
							</li>
						))}
						{companies.data?.length === 0 && <li className="text-xs text-[#9AA3B2]">{t("superadmin.jobseekers.noMatch")}</li>}
					</ul>
				</>
			)}
			<p className="mt-[16px] text-xs text-[#4B5468]">{t("superadmin.promos.what")}</p>
			<div className="mt-[6px] flex flex-col gap-[8px]">
				{PROMO_TYPES.map((type) => (
					<label key={type} className={`flex cursor-pointer items-start gap-[10px] ${adminRow}`}>
						<input
							type="checkbox"
							className="mt-[3px]"
							checked={types.includes(type)}
							onChange={(e) => setTypes(e.target.checked ? [...types, type] : types.filter((x) => x !== type))}
						/>
						<span>
							<span className="block text-sm text-[#141B2E]">{t(`superadmin.promos.types.${type}`)}</span>
							<span className="block text-xs text-[#4B5468]">{t(`superadmin.promos.typeHints.${type}`)}</span>
						</span>
					</label>
				))}
			</div>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			<div className="mt-[16px] flex gap-[8px]">
				<button
					type="button"
					disabled={!company || types.length === 0 || grant.isPending}
					onClick={() => company && grant.mutate({ organizationId: company.id, promoTypes: types })}
					className={`${adminButton} flex-1`}
				>
					{t("superadmin.promos.grant")}
				</button>
				<button type="button" disabled={grant.isPending} onClick={onClose} className={`${adminButtonOutline} flex-1`}>
					{t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}
