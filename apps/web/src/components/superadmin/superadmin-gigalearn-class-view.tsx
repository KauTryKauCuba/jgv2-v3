import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { downloadCsv } from "@/lib/download-csv";
import { useClassDate } from "@/lib/use-class-date";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { LearnCheckIn } from "./learn-check-in";
import { LearnClassModal } from "./learn-class-modal";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import {
	AdminCard,
	AdminEmpty,
	AdminPill,
	AdminTabs,
	adminButtonOutline,
	adminRow,
	adminRowButton,
	adminRowButtonDanger,
	ConfirmModal,
	type PillTone,
} from "./superadmin-ui";

type Tab = "pending" | "approved" | "declined" | "checkIn";
const TONE: Record<string, PillTone> = { pending: "gold", approved: "green", declined: "red" };
const quiet = { meta: { suppressErrorToast: true } };

/** v1's admin jobgiga-learn/$classId: one class, its join requests and the door. */
export function SuperadminGigalearnClassView({ classId }: { classId: string }) {
	const { t } = useTranslation("common");
	const { range } = useClassDate();
	const { dateTime } = useDateFormat();
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const classQuery = useQuery({ ...orpc.learn.adminGet.queryOptions({ input: { id: classId } }), ...quiet, staleTime: 0 });
	const requestsQuery = useQuery({ ...orpc.learn.adminJoinRequests.queryOptions({ input: { classId } }), ...quiet, staleTime: 0 });
	const [tab, setTab] = useState<Tab>("pending");
	const [editing, setEditing] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const decide = useMutation({
		...orpc.learn.adminDecideJoinRequest.mutationOptions(),
		onSuccess: async (r) => {
			if (r.emailed) toast.success(t("superadmin.gigalearn.passEmailed"));
			await queryClient.invalidateQueries({ queryKey: orpc.learn.key() });
		},
	});
	const resend = useMutation({ ...orpc.learn.adminResendEntryPass.mutationOptions(), onSuccess: () => toast.success(t("superadmin.gigalearn.passEmailed")) });
	const remove = useMutation({
		...orpc.learn.adminDelete.mutationOptions(),
		...quiet,
		onSuccess: async () => {
			await navigate({ to: "/superadmin/gigalearn" });
			await queryClient.invalidateQueries({ queryKey: orpc.learn.key() });
		},
		onError: (err) => setError(err.message),
	});
	const item = classQuery.data;
	const requests = requestsQuery.data ?? [];
	const list = requests.filter((r) => r.status === tab);
	const approved = requests.filter((r) => r.status === "approved");

	return (
		<SuperadminDashboardShell
			active="gigalearn"
			heading={item?.title ?? t("superadmin.nav.gigalearn")}
			subheading={
				<Link to="/superadmin/gigalearn" className="text-brand-teal-dark hover:underline">
					← {t("superadmin.gigalearn.back")}
				</Link>
			}
			headerAction={
				item && (
					<div className="flex gap-[8px]">
						<button type="button" onClick={() => setEditing(true)} className={adminButtonOutline}>
							{t("superadmin.edit")}
						</button>
						<button type="button" onClick={() => setDeleting(true)} className={`${adminButtonOutline} !border-[#E5484D] !text-[#E5484D]`}>
							{t("superadmin.delete")}
						</button>
					</div>
				)
			}
		>
			{classQuery.isPending ? (
				<SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
			) : !item ? (
				<SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
			) : (
				<>
					<div className="mb-[16px]">
						<AdminCard>
							<div className="flex flex-col gap-[14px] sm:flex-row">
								{item.imageUrl && <img src={item.imageUrl} alt="" className="aspect-[16/9] w-full rounded-[12px] object-cover sm:w-[220px]" />}
								<div className="min-w-0 flex-1">
									<div className="flex flex-wrap gap-[6px]">
										<AdminPill tone={item.status === "published" ? "green" : "grey"}>{t(`superadmin.gigalearn.statuses.${item.status}`)}</AdminPill>
										{item.categoryName && <AdminPill tone="blue">{item.categoryName}</AdminPill>}
										{item.badge && <AdminPill tone="gold">{item.badge}</AdminPill>}
									</div>
									<p className="mt-[8px] text-xs text-[#4B5468]">
										{[range(item.startsAt, item.endsAt), item.location, item.providerName].filter(Boolean).join(" · ")}
									</p>
									{item.description && <p className="mt-[8px] line-clamp-4 whitespace-pre-wrap text-sm text-[#4B5468]">{item.description}</p>}
								</div>
							</div>
						</AdminCard>
					</div>
					<AdminTabs
						value={tab}
						onChange={setTab}
						tabs={[
							{ key: "pending", label: t("superadmin.gigalearn.requests.pending"), count: requests.filter((r) => r.status === "pending").length },
							{ key: "approved", label: t("superadmin.gigalearn.requests.approved") },
							{ key: "declined", label: t("superadmin.gigalearn.requests.declined") },
							{ key: "checkIn", label: t("superadmin.gigalearn.checkIn") },
						]}
					/>
					{tab === "checkIn" ? (
						<AdminCard title={t("superadmin.gigalearn.checkIn")} db="admin.gigalearn.checkIn">
							<p className="mb-[14px] text-xs text-[#4B5468]">
								{t("superadmin.gigalearn.here", { here: approved.filter((r) => r.checkedInAt).length, total: approved.length })}
							</p>
							<LearnCheckIn classId={classId} />
						</AdminCard>
					) : (
						<AdminCard
							title={t(`superadmin.gigalearn.requests.${tab}`)}
							count={list.length}
							db="admin.gigalearn.requests"
							action={
								list.length > 0 && (
									<button
										type="button"
										onClick={() =>
											downloadCsv(
												"gigalearn-requests.csv",
												["Name", "Email", "Job title", "Location", "Affiliation", "Status", "Pass", "Asked on", "Checked in"],
												list.map((r) => [r.name, r.email, r.jobTitle, r.location, r.affiliation, r.status, r.ticketId, r.requestedAt, r.checkedInAt]),
											)
										}
										className={`${adminButtonOutline} h-[32px] px-[14px] text-xs`}
									>
										{t("superadmin.leads.export")}
									</button>
								)
							}
						>
							{list.length === 0 ? (
								<AdminEmpty>{requestsQuery.isPending ? t("nav.loading") : t("superadmin.gigalearn.noRequests")}</AdminEmpty>
							) : (
								<ul className="flex flex-col gap-[8px]">
									{list.map((r) => (
										<li key={r.id} className={`flex flex-wrap items-center gap-[10px] ${adminRow}`}>
											{r.photoUrl ? (
												<img src={r.photoUrl} alt="" className="h-[36px] w-[36px] shrink-0 rounded-full object-cover" />
											) : (
												<span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-brand-teal-soft text-sm text-brand-teal-dark">
													{r.name.charAt(0).toUpperCase()}
												</span>
											)}
											<div className="min-w-[180px] flex-1">
												<p className="truncate text-sm text-[#141B2E]">{r.name}</p>
												<p className="text-xs text-[#9AA3B2]">
													{[
														r.email,
														r.affiliation ? t(`gigalearn.affiliations.${r.affiliation}`) : null,
														t("superadmin.gigalearn.asked", { when: dateTime(r.requestedAt) }),
													]
														.filter(Boolean)
														.join(" · ")}
												</p>
												{r.ticketId && (
													<p className="text-xs text-[#4B5468]">
														<span className="font-mono">{r.ticketId}</span>
														{r.checkedInAt ? ` · ${t("superadmin.gigalearn.arrived", { when: dateTime(r.checkedInAt) })}` : ""}
													</p>
												)}
											</div>
											<AdminPill tone={r.checkedInAt ? "blue" : (TONE[r.status] ?? "grey")}>
												{r.checkedInAt ? t("superadmin.gigalearn.checkedIn") : t(`superadmin.gigalearn.requests.${r.status}`)}
											</AdminPill>
											{r.status !== "approved" && (
												<button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "approve" })} className={adminRowButton}>
													{t("superadmin.gigalearn.approve")}
												</button>
											)}
											{r.status === "approved" && (
												<button type="button" disabled={resend.isPending} onClick={() => resend.mutate({ id: r.id })} className={adminRowButton}>
													{t("superadmin.gigalearn.resend")}
												</button>
											)}
											{r.status !== "declined" ? (
												<button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "decline" })} className={adminRowButtonDanger}>
													{t("superadmin.gigalearn.decline")}
												</button>
											) : (
												<button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "reset" })} className={adminRowButton}>
													{t("superadmin.gigalearn.reset")}
												</button>
											)}
										</li>
									))}
								</ul>
							)}
						</AdminCard>
					)}
				</>
			)}
			{editing && item && <LearnClassModal item={item} onClose={() => setEditing(false)} />}
			{deleting && item && (
				<ConfirmModal
					title={t("superadmin.gigalearn.deleteTitle", { title: item.title })}
					body={t("superadmin.gigalearn.deleteBody", { count: requests.length })}
					confirmLabel={t("superadmin.delete")}
					danger
					pending={remove.isPending}
					error={error}
					onConfirm={() => remove.mutate({ id: classId })}
					onClose={() => setDeleting(false)}
				/>
			)}
		</SuperadminDashboardShell>
	);
}
