import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { AnimatedRibbon } from "@/components/landing/animated-ribbon";
import { Footer } from "@/components/landing/footer";
import { JobPostingHighlights } from "@/components/landing/jobseeker/job-posting-highlights";
import { Navbar } from "@/components/landing/navbar";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

/** Job Bonanza's page: the campaign's live jobs, or a note that it's not on. */
export function BonanzaPageView({ data, pending }: { data: Awaited<ReturnType<typeof orpc.bonanza.jobs.call>> | null; pending: boolean }) {
	const { t } = useTranslation("common");
	const { data: session } = authClient.useSession();
	const signedIn = !!session;
	const quiet = { enabled: signedIn, meta: { suppressErrorToast: true } };
	const applied = useQuery({ ...orpc.application.appliedJobIds.queryOptions(), ...quiet });
	const saved = useQuery({ ...orpc.job.bookmark.listSavedJobs.queryOptions(), ...quiet });
	const appliedJobIds = useMemo(() => applied.data ?? [], [applied.data]);
	const savedJobIds = useMemo(() => (saved.data ?? []).map((s) => s.jobId), [saved.data]);
	const rows = data?.rows ?? [];

	return (
		<main id="top" className="flex min-h-[100svh] flex-col overflow-x-clip bg-brand-gold-page">
			<Navbar pageRole="jobseeker" />
			<div className="pt-[clamp(40px,8vh,80px)]">
				{pending ? (
					<p className="shell py-[80px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
				) : rows.length === 0 ? (
					<div className="shell py-[60px] text-center">
						<h1 data-db="bonanza.jobs" className="text-[28px] font-semibold text-[#141B2E]">
							{t("bonanza.title")}
						</h1>
						<p className="mx-auto mt-[12px] max-w-[440px] text-sm leading-[22px] text-[#4B5468]">{t(data?.enabled ? "bonanza.noJobs" : "bonanza.off")}</p>
						<Link
							to="/jobseeker"
							hash="job-search"
							className="mt-[22px] inline-flex h-[42px] items-center rounded-full bg-brand-gold px-[22px] text-sm text-[#141B2E] hover:opacity-90"
						>
							{t("bonanza.allJobs")}
						</Link>
					</div>
				) : (
					<div data-db="bonanza.jobs">
						<JobPostingHighlights
							postings={rows}
							canApply={signedIn}
							appliedJobIds={appliedJobIds}
							savedJobIds={savedJobIds}
							samples={false}
							eyebrow={t("bonanza.eyebrow")}
							title={t("bonanza.title")}
						/>
					</div>
				)}
			</div>
			<div className="flex-1" />
			<Footer accent="gold" />
			<div className="h-[80px] overflow-hidden sm:h-[110px] lg:h-[150px]">
				<AnimatedRibbon accent="gold" />
			</div>
		</main>
	);
}
