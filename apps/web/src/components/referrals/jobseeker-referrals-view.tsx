import type { ReferralRejectReason } from "@jobgiga-app/api/shared/referrals";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { JobseekerDashboardShell } from "@/components/dashboard/jobseeker-dashboard-shell";
import { CheckIcon, UserIcon, UsersIcon } from "@/components/landing/icons";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import { forgetReferralCode, readReferralCode } from "@/lib/referral-code";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { ReferralCodeCard } from "./code-card";

/**
 * v1's My Referrals in the redesign's style: your code (once JobGiga has
 * switched it on), how close you are to each milestone, and who joined with
 * it. Newcomers can enter a friend's code here for a few days.
 */
export function JobseekerReferralsView() {
	const { t } = useTranslation("common");
	const { date } = useDateFormat();
	const overviewQuery = useQuery({ ...orpc.jobseeker.getReferralOverview.queryOptions(), staleTime: 0 });
	const resumeQuery = useQuery(orpc.jobseeker.myResume.queryOptions());
	const overview = overviewQuery.data;

	return (
		<JobseekerDashboardShell
			active="referrals"
			heading={t("referrals.jobseeker.heading")}
			subheading={t("referrals.jobseeker.subheading")}
			resume={resumeQuery.data ?? null}
		>
			<div className="flex flex-col gap-[20px]">
				<EnterCodeCard />
				{overviewQuery.isPending ? (
					<p className="rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
				) : !overview ? (
					<p className="rounded-[14px] border border-[#EAD9D6] bg-[#FBF3F1] p-[16px] text-center text-sm text-[#A66A61]">{t("superadmin.loadError")}</p>
				) : !overview.referralActive || !overview.referralCode ? (
					<div className={`animate-fade-in-up ${gradientFrameClass("gold")}`}>
						<div className="flex items-start gap-[12px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
							<span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-brand-gold-soft text-brand-gold-dark">
								<UsersIcon className="h-[16px] w-[16px]" />
							</span>
							<div>
								<p data-db="referral.jobseeker.code" className="text-sm text-[#141B2E]">
									{t("referrals.jobseeker.offTitle")}
								</p>
								<p className="mt-[2px] text-xs text-[#4B5468]">{t("referrals.jobseeker.offBody")}</p>
							</div>
						</div>
					</div>
				) : (
					<>
						<ReferralCodeCard
							accent="gold"
							code={overview.referralCode}
							title={t("referrals.yourCode")}
							hint={t("referrals.jobseeker.codeHint")}
							db="referral.jobseeker.code"
							shareText={t("referrals.jobseeker.shareText", { code: overview.referralCode })}
						/>
						{overview.tiers.length > 0 && <Milestones tiers={overview.tiers} joined={overview.totalReferred} />}
						<div className={`animate-fade-in-up ${gradientFrameClass("gold")}`} style={{ animationDelay: "120ms" }}>
							<div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
								<div className="flex items-center gap-[8px]">
									<p data-db="referral.jobseeker.joined" className="text-sm text-[#141B2E]">
										{t("referrals.jobseeker.joinedTitle")}
									</p>
									<span className="rounded-full bg-brand-gold-soft px-[10px] py-[3px] text-xs text-brand-gold-dark">{overview.totalReferred}</span>
								</div>
								{overview.referredPeople.length === 0 ? (
									<p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">{t("referrals.jobseeker.joinedEmpty")}</p>
								) : (
									<ul className="mt-[14px] flex flex-col gap-[8px]">
										{overview.referredPeople.map((p) => (
											<li key={p.id} className="flex items-center gap-[10px] rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]">
												{p.avatarUrl ? (
													<img src={p.avatarUrl} alt="" className="h-[36px] w-[36px] shrink-0 rounded-full object-cover" />
												) : (
													<span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-brand-gold-soft text-brand-gold-dark">
														<UserIcon className="h-[15px] w-[15px]" />
													</span>
												)}
												<span className="min-w-0 flex-1 truncate text-sm text-[#141B2E]">{p.name || t("referrals.newMember")}</span>
												<span className="shrink-0 text-xs text-[#9AA3B2]">{t("referrals.joinedOn", { date: date(p.joinedAt) })}</span>
											</li>
										))}
									</ul>
								)}
							</div>
						</div>
					</>
				)}
			</div>
		</JobseekerDashboardShell>
	);
}

/** Each milestone, and how far along. */
function Milestones({ tiers, joined }: { tiers: { id: string; target: number }[]; joined: number }) {
	const { t } = useTranslation("common");
	const sorted = [...tiers].sort((a, b) => a.target - b.target);
	return (
		<div className={`animate-fade-in-up ${gradientFrameClass("gold")}`} style={{ animationDelay: "60ms" }}>
			<div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
				<p data-db="referral.jobseeker.milestones" className="text-sm text-[#141B2E]">
					{t("referrals.jobseeker.milestonesTitle")}
				</p>
				<p className="mt-[2px] text-xs text-[#4B5468]">{t("referrals.jobseeker.milestonesHint")}</p>
				<div className="mt-[14px] flex flex-col gap-[12px]">
					{sorted.map(({ id, target }) => {
						const reached = joined >= target;
						return (
							<div key={id}>
								<div className="flex items-center justify-between text-xs">
									<span className="flex items-center gap-[6px] text-[#4B5468]">
										{reached && <CheckIcon className="h-[12px] w-[12px] text-[#2F9E56]" />}
										{t("referrals.jobseeker.milestone", { count: target })}
									</span>
									<span className={reached ? "text-[#2F9E56]" : "text-[#9AA3B2]"}>{t("referrals.jobseeker.progress", { joined: Math.min(joined, target), target })}</span>
								</div>
								<div className="mt-[6px] h-[8px] overflow-hidden rounded-full bg-[#F1F4F8]">
									<div
										className={`h-full rounded-full transition-[width] ${reached ? "bg-[#2F9E56]" : "bg-brand-gold-dark"}`}
										style={{ width: `${Math.min(100, (joined / target) * 100)}%` }}
									/>
								</div>
							</div>
						);
					})}
				</div>
			</div>
		</div>
	);
}

/** "Did someone refer you?" — only while a code can still be entered. */
function EnterCodeCard() {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const statusQuery = useQuery({ ...orpc.jobseeker.getReferralEntryStatus.queryOptions(), staleTime: 0, meta: { suppressErrorToast: true } });
	const [code, setCode] = useState(() => readReferralCode("jobseeker") ?? "");
	const [reason, setReason] = useState<ReferralRejectReason | "error" | null>(null);
	const apply = useMutation({
		...orpc.jobseeker.applyReferralCode.mutationOptions(),
		meta: { suppressErrorToast: true },
		onSuccess: async (result) => {
			if (!result.applied) {
				setReason(result.reason);
				return;
			}
			forgetReferralCode();
			await queryClient.invalidateQueries({ queryKey: orpc.jobseeker.getReferralEntryStatus.key() });
		},
		onError: () => setReason("error"),
	});
	const status = statusQuery.data;
	if (status?.referredByCode) {
		return (
			<p data-db="referral.jobseeker.usedCode" className="animate-fade-in-up flex items-center gap-[8px] rounded-[14px] bg-[#E7F6EC] p-[14px] text-sm text-[#2F9E56]">
				<CheckIcon className="h-[14px] w-[14px] shrink-0" />
				{t("referrals.jobseeker.usedCode", { code: status.referredByCode })}
			</p>
		);
	}
	if (!status?.canEnterCode) return null;
	return (
		<form
			className={`animate-fade-in-up ${gradientFrameClass("gold")}`}
			onSubmit={(e) => {
				e.preventDefault();
				setReason(null);
				apply.mutate({ code: code.trim() });
			}}
		>
			<div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
				<label htmlFor="referral-code" data-db="referral.jobseeker.usedCode" className="text-sm text-[#141B2E]">
					{t("referrals.jobseeker.enterTitle")}
				</label>
				<p className="mt-[2px] text-xs text-[#4B5468]">{t("referrals.jobseeker.enterHint")}</p>
				<div className="mt-[12px] flex flex-col gap-[8px] sm:flex-row">
					<input
						id="referral-code"
						value={code}
						onChange={(e) => {
							setCode(e.target.value.toUpperCase());
							setReason(null);
						}}
						placeholder="JS-XXXXXX"
						autoComplete="off"
						className={`${inputClass("gold")} sm:max-w-[260px]`}
					/>
					<button
						type="submit"
						disabled={!code.trim() || apply.isPending}
						className="flex h-[38px] items-center justify-center rounded-full bg-brand-gold-dark px-[20px] text-sm text-white hover:opacity-90 disabled:opacity-60"
					>
						{t("referrals.jobseeker.enterButton")}
					</button>
				</div>
				{reason && <p className="mt-[8px] text-xs text-red-500">{t(`referrals.reject.${reason}`)}</p>}
			</div>
		</form>
	);
}
