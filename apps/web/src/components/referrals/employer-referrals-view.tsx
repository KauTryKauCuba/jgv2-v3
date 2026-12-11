import { REFERRAL_FILE_MAX_BYTES, REFERRAL_FILE_TYPES } from "@jobgiga-app/api/shared/referrals";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CompanyLogo } from "@/components/companies/company-logo";
import { EmployerDashboardShell } from "@/components/dashboard/employer-dashboard-shell";
import { Field } from "@/components/landing/field";
import { BuildingIcon, CopyIcon, FileIcon, TrashIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { ConfirmModal } from "@/components/superadmin/superadmin-ui";
import { copyText } from "@/lib/copy-text";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import { formatSen } from "@/lib/money";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { ClaimStatusPill } from "./claim-status";
import { ReferralCodeCard } from "./code-card";
import { FilePick } from "./file-pick";

type Claim = Awaited<ReturnType<typeof orpc.employer.listCommissionClaims.call>>[number];

const card = "rounded-[19px] bg-white p-[16px] sm:p-[22px]";
const row = "rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]";
const empty = "mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]";
const primaryButton =
	"flex h-[38px] shrink-0 items-center justify-center rounded-full bg-brand-teal-dark px-[18px] text-sm text-white hover:opacity-90 disabled:opacity-60";
const smallButton =
	"shrink-0 rounded-full border border-black/[0.1] bg-white px-[12px] py-[4px] text-xs text-[#141B2E] hover:bg-black/[0.03] disabled:opacity-60";

/**
 * Refer a company — v1's My Company → Referral, Referral codes and Request
 * commission, in the redesign's style. The navbar's Tools menu leads here.
 */
export function EmployerReferralsView() {
	const { t } = useTranslation("common");
	const summaryQuery = useQuery({ ...orpc.employer.referralSummary.queryOptions(), staleTime: 0 });
	const summary = summaryQuery.data;
	return (
		<EmployerDashboardShell active="refer" heading={t("referrals.employer.heading")} subheading={t("referrals.employer.subheading")}>
			{summaryQuery.isPending ? (
				<p className="rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
			) : !summary ? (
				<p className="rounded-[14px] border border-[#EAD9D6] bg-[#FBF3F1] p-[16px] text-center text-sm text-[#A66A61]">{t("superadmin.loadError")}</p>
			) : !summary.active ? (
				<div className={`animate-fade-in-up ${gradientFrameClass("teal")}`}>
					<div className={`flex items-start gap-[12px] ${card}`}>
						<span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-brand-teal-soft text-brand-teal-dark">
							<BuildingIcon className="h-[16px] w-[16px]" />
						</span>
						<div>
							<p data-db="referral.company.code" className="text-sm text-[#141B2E]">
								{t("referrals.employer.offTitle")}
							</p>
							<p className="mt-[2px] text-xs text-[#4B5468]">{t("referrals.employer.offBody")}</p>
							<Link to="/employer/support" className="mt-[10px] inline-block text-sm text-brand-teal-dark hover:underline">
								{t("referrals.employer.contact")}
							</Link>
						</div>
					</div>
				</div>
			) : (
				<ActiveReferrals summary={summary} />
			)}
		</EmployerDashboardShell>
	);
}

type ActiveSummary = Extract<Awaited<ReturnType<typeof orpc.employer.referralSummary.call>>, { active: true }>;

function ActiveReferrals({ summary }: { summary: ActiveSummary }) {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const [editing, setEditing] = useState(false);
	const [code, setCode] = useState(summary.code);
	const [error, setError] = useState<string | null>(null);
	const updateCode = useMutation({
		...orpc.employer.updateReferralCode.mutationOptions(),
		meta: { suppressErrorToast: true },
		onSuccess: async () => {
			setEditing(false);
			await queryClient.invalidateQueries({ queryKey: orpc.employer.referralSummary.key() });
		},
		onError: (err) => setError(err.message),
	});

	return (
		<div className="flex flex-col gap-[20px]">
			<ReferralCodeCard
				accent="teal"
				code={summary.code}
				title={t("referrals.yourCode")}
				hint={t("referrals.employer.codeHint", { percent: summary.commissionPercent })}
				db="referral.company.code"
				shareText={t("referrals.employer.shareText", { code: summary.code })}
				action={
					<button
						type="button"
						onClick={() => {
							setCode(summary.code);
							setError(null);
							setEditing(true);
						}}
						className={smallButton}
					>
						{t("referrals.employer.changeCode")}
					</button>
				}
			/>
			<Commission summary={summary} />
			<ReferredCompanies />
			<AssignedCodes />
			{editing && (
				<ConfirmModal
					title={t("referrals.employer.changeCode")}
					body={t("referrals.employer.changeCodeBody")}
					confirmLabel={t("referrals.save")}
					pending={updateCode.isPending}
					disabled={code.trim().length < 3}
					error={error}
					onConfirm={() => {
						setError(null);
						updateCode.mutate({ code });
					}}
					onClose={() => setEditing(false)}
				>
					<input
						value={code}
						onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
						maxLength={30}
						aria-label={t("referrals.yourCode")}
						className={inputClass("teal")}
					/>
				</ConfirmModal>
			)}
		</div>
	);
}

/** What's been earned, and asking JobGiga to pay it out. */
function Commission({ summary }: { summary: ActiveSummary }) {
	const { t } = useTranslation("common");
	const { date } = useDateFormat();
	const queryClient = useQueryClient();
	const claimsQuery = useQuery({ ...orpc.employer.listCommissionClaims.queryOptions(), staleTime: 0 });
	const claims = claimsQuery.data ?? [];
	const [requesting, setRequesting] = useState(false);
	const [uploadFor, setUploadFor] = useState<Claim | null>(null);
	const [cancelling, setCancelling] = useState<Claim | null>(null);
	const [error, setError] = useState<string | null>(null);
	const refresh = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: orpc.employer.referralSummary.key() }),
			queryClient.invalidateQueries({ queryKey: orpc.employer.listCommissionClaims.key() }),
		]);
	const cancel = useMutation({
		...orpc.employer.cancelCommissionClaim.mutationOptions(),
		meta: { suppressErrorToast: true },
		onSuccess: async () => {
			setCancelling(null);
			await refresh();
		},
		onError: (err) => setError(err.message),
	});
	const { totals } = summary;
	const tiles = [
		{ key: "available", value: totals.availableSen },
		{ key: "inReview", value: totals.inReviewSen },
		{ key: "approved", value: totals.approvedSen },
		{ key: "paid", value: totals.paidSen },
	];

	return (
		<div className={`animate-fade-in-up ${gradientFrameClass("teal")}`} style={{ animationDelay: "60ms" }}>
			<div className={card}>
				<div className="flex flex-wrap items-center justify-between gap-[10px]">
					<div>
						<p data-db="referral.company.commission" className="text-sm text-[#141B2E]">
							{t("referrals.employer.commissionTitle")}
						</p>
						<p className="mt-[2px] text-xs text-[#4B5468]">{t("referrals.employer.commissionHint")}</p>
					</div>
					<button type="button" disabled={totals.availableSen <= 0} onClick={() => setRequesting(true)} className={primaryButton}>
						{t("referrals.employer.request")}
					</button>
				</div>
				<div className="mt-[14px] grid grid-cols-2 gap-[8px] lg:grid-cols-4">
					{tiles.map((tile) => (
						<div key={tile.key} className="rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
							<p className="text-xs text-[#4B5468]">{t(`referrals.employer.totals.${tile.key}`)}</p>
							<p className="mt-[4px] text-base font-semibold text-[#141B2E]">{formatSen(tile.value)}</p>
						</div>
					))}
				</div>

				{claims.length > 0 && (
					<>
						<p data-db="referral.company.claims" className="mt-[18px] text-xs text-[#4B5468]">
							{t("referrals.employer.requestsTitle")}
						</p>
						<ul className="mt-[8px] flex flex-col gap-[8px]">
							{claims.map((c) => (
								<li key={c.id} className={row}>
									<div className="flex flex-wrap items-center gap-x-[10px] gap-y-[6px]">
										<span className="text-sm text-[#141B2E]">{c.claimNumber}</span>
										<ClaimStatusPill status={c.status} />
										<span className="text-sm font-semibold text-[#141B2E]">{formatSen(c.amountSen)}</span>
										<span className="text-xs text-[#9AA3B2]">{date(c.createdAt)}</span>
										<div className="ml-auto flex flex-wrap gap-[6px]">
											{c.invoiceUrl && (
												<a href={c.invoiceUrl} target="_blank" rel="noopener noreferrer" className={smallButton}>
													{t("referrals.invoice")}
												</a>
											)}
											{c.paymentProofUrl && (
												<a href={c.paymentProofUrl} target="_blank" rel="noopener noreferrer" className={smallButton}>
													{t("referrals.receipt")}
												</a>
											)}
											{(c.status === "awaiting_invoice" || c.status === "needs_revision") && (
												<button type="button" onClick={() => setUploadFor(c)} className={smallButton}>
													{t("referrals.employer.uploadInvoice")}
												</button>
											)}
											{(c.status === "awaiting_invoice" || c.status === "pending_review" || c.status === "needs_revision") && (
												<button
													type="button"
													onClick={() => {
														setError(null);
														setCancelling(c);
													}}
													className={smallButton}
												>
													{t("referrals.employer.cancelRequest")}
												</button>
											)}
										</div>
									</div>
									{(c.revisionNotes || c.rejectionReason) && (
										<p className="mt-[8px] rounded-[10px] bg-[#FDECEC] p-[10px] text-xs text-[#C0362C]">{c.revisionNotes ?? c.rejectionReason}</p>
									)}
									{c.status === "paid" && c.payoutReference && (
										<p className="mt-[6px] text-xs text-[#4B5468]">
											{t("referrals.employer.paidWith", { date: c.paidAt ? date(c.paidAt) : "", reference: c.payoutReference })}
										</p>
									)}
								</li>
							))}
						</ul>
					</>
				)}
			</div>

			{requesting && (
				<InvoiceModal
					title={t("referrals.employer.requestTitle", { amount: formatSen(totals.availableSen) })}
					body={t("referrals.employer.requestBody")}
					invoiceRequired={false}
					claimId={null}
					onDone={async () => {
						setRequesting(false);
						toast.success(t("referrals.employer.requested"));
						await refresh();
					}}
					onClose={() => setRequesting(false)}
				/>
			)}
			{uploadFor && (
				<InvoiceModal
					title={t("referrals.employer.uploadInvoiceFor", { number: uploadFor.claimNumber })}
					body={t("referrals.employer.requestBody")}
					invoiceRequired
					claimId={uploadFor.id}
					onDone={async () => {
						setUploadFor(null);
						await refresh();
					}}
					onClose={() => setUploadFor(null)}
				/>
			)}
			{cancelling && (
				<ConfirmModal
					title={t("referrals.employer.cancelTitle", { number: cancelling.claimNumber })}
					body={t("referrals.employer.cancelBody")}
					confirmLabel={t("referrals.employer.cancelRequest")}
					danger
					pending={cancel.isPending}
					error={error}
					onConfirm={() => cancel.mutate({ claimId: cancelling.id })}
					onClose={() => setCancelling(null)}
				/>
			)}
		</div>
	);
}

/** Asking for a payout (claimId null), or the invoice for one already asked for. */
function InvoiceModal({
	title,
	body,
	invoiceRequired,
	claimId,
	onDone,
	onClose,
}: {
	title: string;
	body: string;
	invoiceRequired: boolean;
	claimId: string | null;
	onDone: () => Promise<void>;
	onClose: () => void;
}) {
	const { t } = useTranslation("common");
	const [file, setFile] = useState<File | null>(null);
	const [number, setNumber] = useState("");
	const [error, setError] = useState<string | null>(null);
	const options = { meta: { suppressErrorToast: true }, onSuccess: onDone, onError: (err: Error) => setError(err.message) };
	const request = useMutation({ ...orpc.employer.requestCommissionPayout.mutationOptions(), ...options });
	const upload = useMutation({ ...orpc.employer.uploadClaimInvoice.mutationOptions(), ...options });
	const pending = request.isPending || upload.isPending;

	function submit() {
		setError(null);
		if (file && !REFERRAL_FILE_TYPES.includes(file.type)) return setError(t("referrals.fileType"));
		if (file && file.size > REFERRAL_FILE_MAX_BYTES) return setError(t("referrals.fileSize"));
		const invoiceNumber = number.trim() || undefined;
		if (claimId && file) upload.mutate({ claimId, invoice: file, invoiceNumber });
		else if (!claimId) request.mutate({ invoice: file ?? undefined, invoiceNumber });
	}

	return (
		<Modal onClose={pending ? undefined : onClose} ariaLabel={title}>
			<p className="text-sm font-semibold text-[#141B2E]">{title}</p>
			<p className="mt-[4px] text-xs leading-[17px] text-[#4B5468]">{body}</p>
			<div className="mt-[14px] flex flex-col gap-[12px]">
				<Field label={t("referrals.invoice")} htmlFor="claim-invoice" required={invoiceRequired}>
					<FilePick file={file} onChange={setFile} label={t("referrals.chooseFile")} accept={REFERRAL_FILE_TYPES.join(",")} removeLabel={t("referrals.removeFile")} />
				</Field>
				<Field label={t("referrals.invoiceNumber")} htmlFor="claim-invoice-number">
					<input id="claim-invoice-number" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={60} className={inputClass("teal")} />
				</Field>
			</div>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			<div className="mt-[16px] flex gap-[8px]">
				<button type="button" disabled={pending || (invoiceRequired && !file)} onClick={submit} className={`${primaryButton} flex-1`}>
					{claimId ? t("referrals.employer.uploadInvoice") : t("referrals.employer.sendRequest")}
				</button>
				<button
					type="button"
					disabled={pending}
					onClick={onClose}
					className="flex h-[38px] flex-1 items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03]"
				>
					{t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}

function ReferredCompanies() {
	const { t } = useTranslation("common");
	const { date } = useDateFormat();
	const query = useQuery({ ...orpc.employer.listReferredCompanies.queryOptions(), staleTime: 0 });
	const rows = query.data ?? [];
	return (
		<div className={`animate-fade-in-up ${gradientFrameClass("teal")}`} style={{ animationDelay: "120ms" }}>
			<div className={card}>
				<div className="flex items-center gap-[8px]">
					<p data-db="referral.company.referred" className="text-sm text-[#141B2E]">
						{t("referrals.employer.referredTitle")}
					</p>
					<span className="rounded-full bg-brand-teal-soft px-[10px] py-[3px] text-xs text-brand-teal-dark">{rows.length}</span>
				</div>
				{rows.length === 0 ? (
					<p className={empty}>{query.isPending ? t("nav.loading") : t("referrals.employer.referredEmpty")}</p>
				) : (
					<ul className="mt-[14px] flex flex-col gap-[8px]">
						{rows.map((c) => (
							<li key={c.id} className={`flex items-center gap-[12px] ${row}`}>
								<CompanyLogo url={c.logoUrl} size={40} verified={c.verified} />
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm text-[#141B2E]">{c.name}</p>
									<p className="truncate text-xs text-[#9AA3B2]">
										{[c.code, t("referrals.joinedOn", { date: date(c.joinedAt) })].filter(Boolean).join(" · ")}
									</p>
								</div>
								<div className="shrink-0 text-right">
									<p className="text-sm text-[#141B2E]">{formatSen(c.commissionSen)}</p>
									<p className="text-xs text-[#9AA3B2]">{t("referrals.employer.earned")}</p>
								</div>
							</li>
						))}
					</ul>
				)}
			</div>
		</div>
	);
}

/** v1's "Referral codes": one for each person, so you can see who referred whom. */
function AssignedCodes() {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const query = useQuery({ ...orpc.employer.listAssignedReferralCodes.queryOptions(), staleTime: 0 });
	const rows = query.data ?? [];
	const [adding, setAdding] = useState(false);
	const [removing, setRemoving] = useState<(typeof rows)[number] | null>(null);
	const [form, setForm] = useState({ name: "", email: "", code: "" });
	const [error, setError] = useState<string | null>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.employer.listAssignedReferralCodes.key() });
	const create = useMutation({
		...orpc.employer.createAssignedReferralCode.mutationOptions(),
		meta: { suppressErrorToast: true },
		onSuccess: async () => {
			setAdding(false);
			setForm({ name: "", email: "", code: "" });
			await refresh();
		},
		onError: (err) => setError(err.message),
	});
	const remove = useMutation({
		...orpc.employer.deleteAssignedReferralCode.mutationOptions(),
		meta: { suppressErrorToast: true },
		onSuccess: async () => {
			setRemoving(null);
			await refresh();
		},
		onError: (err) => setError(err.message),
	});
	return (
		<div className={`animate-fade-in-up ${gradientFrameClass("teal")}`} style={{ animationDelay: "180ms" }}>
			<div className={card}>
				<div className="flex flex-wrap items-center justify-between gap-[10px]">
					<div>
						<p data-db="referral.company.assigned" className="text-sm text-[#141B2E]">
							{t("referrals.employer.assignedTitle")}
						</p>
						<p className="mt-[2px] text-xs text-[#4B5468]">{t("referrals.employer.assignedHint")}</p>
					</div>
					<button
						type="button"
						onClick={() => {
							setError(null);
							setAdding(true);
						}}
						className={smallButton}
					>
						{t("referrals.employer.addCode")}
					</button>
				</div>
				{rows.length === 0 ? (
					<p className={empty}>{query.isPending ? t("nav.loading") : t("referrals.employer.assignedEmpty")}</p>
				) : (
					<ul className="mt-[14px] flex flex-col gap-[8px]">
						{rows.map((c) => (
							<li key={c.id} className={`flex flex-wrap items-center gap-[10px] ${row}`}>
								<FileIcon className="h-[15px] w-[15px] shrink-0 text-brand-teal-dark" />
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm text-[#141B2E]">{c.name}</p>
									<p className="truncate text-xs text-[#9AA3B2]">{t("referrals.employer.assignedJoined", { count: c.totalReferred })}</p>
								</div>
								<button type="button" onClick={() => copyText(c.code)} className={`${smallButton} flex items-center gap-[6px] font-mono`}>
									{c.code}
									<CopyIcon className="h-[12px] w-[12px]" />
								</button>
								<button
									type="button"
									aria-label={t("referrals.employer.removeCode", { name: c.name })}
									onClick={() => {
										setError(null);
										setRemoving(c);
									}}
									className="shrink-0 p-[4px] text-[#9AA3B2] hover:text-[#E5484D]"
								>
									<TrashIcon className="h-[14px] w-[14px]" />
								</button>
							</li>
						))}
					</ul>
				)}
			</div>
			{adding && (
				<ConfirmModal
					title={t("referrals.employer.addCode")}
					body={t("referrals.employer.addCodeBody")}
					confirmLabel={t("referrals.employer.addCode")}
					pending={create.isPending}
					disabled={!form.name.trim()}
					error={error}
					onConfirm={() => {
						setError(null);
						create.mutate({ name: form.name, email: form.email.trim(), code: form.code || undefined });
					}}
					onClose={() => setAdding(false)}
				>
					<Field label={t("referrals.employer.personName")} htmlFor="code-name" required>
						<input id="code-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} className={inputClass("teal")} />
					</Field>
					<Field label={t("referrals.employer.personEmail")} htmlFor="code-email">
						<input id="code-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass("teal")} />
					</Field>
					<Field label={t("referrals.employer.customCode")} htmlFor="code-code">
						<input
							id="code-code"
							value={form.code}
							onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") })}
							maxLength={30}
							placeholder={t("referrals.employer.customCodeHint")}
							className={inputClass("teal")}
						/>
					</Field>
				</ConfirmModal>
			)}
			{removing && (
				<ConfirmModal
					title={t("referrals.employer.removeTitle", { code: removing.code })}
					body={t("referrals.employer.removeBody")}
					confirmLabel={t("referrals.employer.remove")}
					danger
					pending={remove.isPending}
					error={error}
					onConfirm={() => remove.mutate({ codeId: removing.id })}
					onClose={() => setRemoving(null)}
				/>
			)}
		</div>
	);
}
