import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StartChatButton } from "@/components/chat/start-chat-button";
import { ApplicantProfileDetails } from "@/components/applicants/applicant-profile-details";
import { optionLabel } from "@/components/applicants/applicant-detail-modal";
import { EmployerDashboardShell } from "@/components/dashboard/employer-dashboard-shell";
import { Dropdown } from "@/components/landing/dropdown";
import { CheckIcon, SearchIcon, UserIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

// v1's Search talent (hr-manager/search-talent) in the redesign's style:
// jobseekers who fit the company's live jobs — they applied, or want a job
// title like one of them — with filters for the job, how they want to work
// and where, and each one's match. "View profile" opens their full profile.
// Free for now (v1 needed a plan); v1's Chat button waits for chat.

const ALL = "__all__";

function matchBand(score: number): { bg: string; text: string } {
	if (score >= 80) return { bg: "bg-[#E7F6EC]", text: "text-[#2F9E56]" };
	if (score >= 60) return { bg: "bg-brand-teal-soft", text: "text-brand-teal-dark" };
	return { bg: "bg-[#F1F4F8]", text: "text-[#4B5468]" };
}

function Avatar({ url }: { url: string | null }) {
	if (!url) {
		return (
			<div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-brand-teal-soft text-brand-teal-dark">
				<UserIcon className="h-[18px] w-[18px]" />
			</div>
		);
	}
	return <img src={url} alt="" className="h-[42px] w-[42px] shrink-0 rounded-full object-cover" />;
}

export function SearchTalentView() {
	const { t } = useTranslation("common");
	const [jobId, setJobId] = useState<string>(ALL);
	const [arrangement, setArrangement] = useState<string>(ALL);
	const [location, setLocation] = useState<string>(ALL);
	const [search, setSearch] = useState("");
	const [viewing, setViewing] = useState<string | null>(null);

	const query = useQuery({
		...orpc.talent.search.queryOptions({ input: { jobId: jobId === ALL ? undefined : jobId } }),
		meta: { suppressErrorToast: true },
	});
	const jobs = query.data?.jobs ?? [];
	const candidates = query.data?.candidates ?? [];

	const locationOptions = useMemo(
		() => [...new Set(candidates.map((c) => c.location).filter(Boolean))].sort(),
		[candidates],
	);
	const term = search.trim().toLowerCase();
	const visible = candidates.filter((c) => {
		if (arrangement !== ALL && c.workArrangement !== arrangement) return false;
		if (location !== ALL && c.location !== location) return false;
		if (!term) return true;
		return [c.name, c.targetRole, c.location, ...c.skills].some((v) => v?.toLowerCase().includes(term));
	});

	return (
		<EmployerDashboardShell active="searchTalent" heading={t("talent.heading")} subheading={t("talent.subheading")}>
			<div className="flex flex-col gap-[16px]">
				<div className={`animate-fade-in-up ${gradientFrameClass("teal")}`}>
					<div className="grid grid-cols-1 gap-[10px] rounded-[19px] bg-white p-[16px] sm:grid-cols-2 sm:p-[22px] xl:grid-cols-4">
						<div data-db="job.title">
							<Dropdown
								label={t("talent.filters.job")}
								value={jobId}
								onChange={setJobId}
								options={[{ value: ALL, label: t("talent.filters.allJobs") }, ...jobs.map((j) => ({ value: j.id, label: j.title }))]}
							/>
						</div>
						<div data-db="onboarding.jobseeker.workArrangement">
							<Dropdown
								label={t("talent.filters.arrangement")}
								value={arrangement}
								onChange={setArrangement}
								options={[
									{ value: ALL, label: t("talent.filters.allArrangements") },
									...["onsite", "hybrid", "remote"].map((v) => ({ value: v, label: optionLabel(t, "dashboard.workArrangements", v) })),
								]}
							/>
						</div>
						<div data-db="onboarding.jobseeker.location">
							<Dropdown
								label={t("talent.filters.location")}
								value={location}
								onChange={setLocation}
								searchable
								options={[{ value: ALL, label: t("talent.filters.allLocations") }, ...locationOptions.map((l) => ({ value: l, label: l }))]}
							/>
						</div>
						<div>
							<div className="relative">
								<SearchIcon className="pointer-events-none absolute left-[12px] top-1/2 h-[14px] w-[14px] -translate-y-1/2 text-[#9AA3B2]" />
								<input
									type="search"
									value={search}
									onChange={(e) => setSearch(e.target.value)}
									placeholder={t("talent.filters.searchPlaceholder")}
									aria-label={t("talent.filters.search")}
									className={`${inputClass("teal")} pl-[34px]`}
								/>
							</div>
						</div>
					</div>
				</div>

				<div className={`animate-fade-in-up ${gradientFrameClass("teal")}`} style={{ animationDelay: "60ms" }}>
					<div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
						<div className="flex flex-wrap items-baseline justify-between gap-[8px]">
							<p data-db="talent.search" className="text-sm text-[#141B2E]">
								{t("talent.resultsTitle")}
								<span className="ml-[8px] rounded-full bg-brand-teal-soft px-[9px] py-[2px] text-xs text-brand-teal-dark">
									{visible.length}
								</span>
							</p>
							<p className="text-xs text-[#9AA3B2]">{t("talent.resultsHint")}</p>
						</div>

						{query.isPending ? (
							<p className="mt-[14px] text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
						) : query.isError ? (
							<p className="mt-[14px] text-xs text-red-500">{query.error.message || t("talent.loadError")}</p>
						) : jobs.length === 0 ? (
							<p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">{t("talent.noLiveJobs")}</p>
						) : visible.length === 0 ? (
							<p className="mt-[14px] rounded-[14px] bg-[#F8FAFB] p-[16px] text-xs text-[#9AA3B2]">{t("talent.empty")}</p>
						) : (
							<div className="mt-[14px] flex flex-col gap-[10px]">
								{visible.map((c) => {
									const band = matchBand(c.score);
									return (
										<div
											key={c.profileId}
											className="@container flex flex-col gap-[10px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px] sm:flex-row sm:items-center"
										>
											<div className="flex min-w-0 flex-1 items-start gap-[12px]">
												<Avatar url={c.avatarUrl} />
												<div className="min-w-0 flex-1">
													<p className="flex flex-wrap items-center gap-[6px] text-sm text-[#141B2E]">
														<span data-db="onboarding.jobseeker.fullName">{c.name}</span>
														{c.icVerified && (
															<span data-db="icVerification.badge" className="inline-flex items-center gap-[4px] rounded-full bg-[#E7F6EC] px-[8px] py-[1px] text-xs text-[#2F9E56]">
																<CheckIcon className="h-[8px] w-[8px]" />
																{t("icVerification.badge")}
															</span>
														)}
														{c.applied && (
															<span className="rounded-full bg-[#F1ECFB] px-[8px] py-[1px] text-xs text-[#7C5CD1]">{t("talent.applied")}</span>
														)}
														{c.sample && (
															<span className="rounded-full bg-[#F1F4F8] px-[8px] py-[1px] text-xs text-[#9AA3B2]">{t("talent.sample")}</span>
														)}
													</p>
													{c.targetRole && (
														<p data-db="onboarding.jobseeker.targetRole" className="truncate text-xs text-[#4B5468]">
															{c.targetRole}
														</p>
													)}
													<p className="mt-[4px] flex flex-wrap gap-x-[8px] text-xs text-[#9AA3B2]">
														<span data-db="onboarding.jobseeker.location">{c.location || t("dashboard.locationNotSet")}</span>
														<span>·</span>
														<span data-db="onboarding.jobseeker.yearsExperience">
															{t("applicants.yearsExperience", { count: c.yearsExperience })}
														</span>
														{c.workArrangement && (
															<>
																<span>·</span>
																<span data-db="onboarding.jobseeker.workArrangement">
																	{optionLabel(t, "dashboard.workArrangements", c.workArrangement)}
																</span>
															</>
														)}
													</p>
													{c.skills.length > 0 && (
														<div data-db="onboarding.jobseeker.skills" className="mt-[8px] flex flex-wrap gap-[6px]">
															{c.skills.slice(0, 6).map((skill) => (
																<span key={skill} className="rounded-full bg-brand-teal-soft px-[9px] py-[3px] text-xs text-brand-teal-dark">
																	{skill}
																</span>
															))}
														</div>
													)}
												</div>
											</div>
											<div className="flex flex-wrap items-center gap-[6px] border-t border-[#EAEDF2] pt-[10px] sm:shrink-0 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
												<span data-db="application.match" className={`rounded-full px-[10px] py-[3px] text-xs ${band.bg} ${band.text}`}>
													{t("talent.match", { score: c.score })}
												</span>
												{!c.eligible && (
													<span className="rounded-full bg-[#FDEDE8] px-[10px] py-[3px] text-xs text-[#C2410C]">
														{t("dashboard.matches.failedScreening")}
													</span>
												)}
												<span className="max-w-[220px] truncate text-xs text-[#9AA3B2]">{t("talent.forJob", { title: c.job.title })}</span>
												<StartChatButton profileId={c.profileId} />
												<button
													type="button"
													onClick={() => setViewing(c.profileId)}
													className="rounded-full bg-brand-teal-dark px-[14px] py-[6px] text-xs text-white hover:opacity-90"
												>
													{t("talent.viewProfile")}
												</button>
											</div>
										</div>
									);
								})}
							</div>
						)}
					</div>
				</div>
			</div>

			{viewing && <TalentProfileModal profileId={viewing} onClose={() => setViewing(null)} />}
		</EmployerDashboardShell>
	);
}

function TalentProfileModal({ profileId, onClose }: { profileId: string; onClose: () => void }) {
	const { t } = useTranslation("common");
	const query = useQuery({
		...orpc.talent.profile.queryOptions({ input: { profileId } }),
		meta: { suppressErrorToast: true },
	});
	const candidate = query.data?.candidate;
	return (
		<Modal onClose={onClose} ariaLabel={candidate?.name ?? t("talent.viewProfile")} large>
			{query.isPending ? (
				<p className="text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
			) : query.isError || !query.data ? (
				<p className="text-xs text-red-500">{query.error?.message || t("talent.loadError")}</p>
			) : (
				<div className="flex flex-col gap-[16px]">
					<div className="flex items-start justify-between gap-[12px]">
						<div className="flex min-w-0 items-center gap-[12px]">
							<Avatar url={candidate?.avatarUrl ?? null} />
							<div className="min-w-0">
								<p className="text-lg font-semibold text-[#141B2E]">{candidate?.name}</p>
								<p className="text-xs text-[#4B5468]">
									{[candidate?.targetRole, candidate?.location].filter(Boolean).join(" · ")}
								</p>
								{candidate && (
									<p className="mt-[4px] text-xs text-[#9AA3B2]">
										{t("talent.match", { score: candidate.score })} · {t("talent.forJob", { title: candidate.job.title })}
									</p>
								)}
							</div>
						</div>
						<button type="button" onClick={onClose} aria-label={t("common.close")} className="text-lg text-[#9AA3B2] hover:text-[#4B5468]">
							×
						</button>
					</div>
					<div>
						<StartChatButton profileId={profileId} />
					</div>
					<ApplicantProfileDetails profile={query.data.profile} />
				</div>
			)}
		</Modal>
	);
}
