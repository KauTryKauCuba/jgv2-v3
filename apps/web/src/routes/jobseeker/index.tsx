import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AnimatedRibbon } from "@/components/landing/animated-ribbon";
import { Footer } from "@/components/landing/footer";
import { Hero } from "@/components/landing/hero";
import { JobPostingBadges } from "@/components/landing/jobseeker/job-posting-badges";
import { JobPostingHighlights } from "@/components/landing/jobseeker/job-posting-highlights";
import { JobseekerHowItWorks } from "@/components/landing/jobseeker/jobseeker-how-it-works";
import { ResumeUpload } from "@/components/landing/jobseeker/resume-upload";
import { Navbar } from "@/components/landing/navbar";
import { WelcomeModal } from "@/components/landing/welcome-modal";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

export const Route = createFileRoute("/jobseeker/")({
  component: JobseekerLandingPage,
});

// The redesign's /jobseeker page: the live postings (job.listPublic, public,
// samples filling the list until there are 6), and for a signed-in visitor
// which ones they've applied to and saved. Featured jobs are the approved
// job ads running today (ads.live, public), with samples filling the other slots.
function JobseekerLandingPage() {
  const { t } = useTranslation("common");
  const { data: session } = authClient.useSession();
  const signedIn = !!session;
  // No toast if these fail — the samples fill the list / row instead.
  const liveAds = useQuery({ ...orpc.ads.live.queryOptions(), meta: { suppressErrorToast: true } });
  const postings = useQuery({ ...orpc.job.listPublic.queryOptions(), meta: { suppressErrorToast: true } });
  const applied = useQuery({
    ...orpc.application.appliedJobIds.queryOptions(),
    enabled: signedIn,
    meta: { suppressErrorToast: true },
  });
  const saved = useQuery({
    ...orpc.job.bookmark.listSavedJobs.queryOptions(),
    enabled: signedIn,
    meta: { suppressErrorToast: true },
  });
  // A signed-in jobseeker's resume on file: the hero card shows it with the cover letter / designer shortcuts.
  const myResume = useQuery({
    ...orpc.jobseeker.myResume.queryOptions(),
    enabled: signedIn,
    meta: { suppressErrorToast: true },
  });
  const appliedJobIds = useMemo(() => applied.data ?? [], [applied.data]);
  const savedJobIds = useMemo(() => (saved.data ?? []).map((s) => s.jobId), [saved.data]);

  return (
    <main id="top" className="flex min-h-[100svh] flex-col overflow-x-clip bg-brand-gold-page">
      <Navbar pageRole="jobseeker" />
      <WelcomeModal role="jobseeker" image="/welcome/jobseeker.svg" />
      <Hero
        heading={
          <>
            {t("landing.jobseeker.hero.titleLine1")}
            <br />
            {t("landing.jobseeker.hero.titleLine2")}
          </>
        }
        subheading={t("landing.jobseeker.hero.subheading")}
        headingGradient="var(--brand-gradient-jobseeker)"
        overlay={<JobPostingBadges />}
        belowNav={<ResumeUpload existingResume={signedIn ? (myResume.data ?? null) : null} />}
      />
      <JobseekerHowItWorks />
      <AnimatedRibbon accent="gold" />
      {/* Waits for the list, so the samples don't flash before the real postings. */}
      {postings.isPending ? (
        <div className="shell pt-[clamp(32px,5vh,56px)] pb-[128px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</div>
      ) : (
        <JobPostingHighlights
          postings={postings.data ?? []}
          canApply={signedIn}
          appliedJobIds={appliedJobIds}
          savedJobIds={savedJobIds}
          jobAds={liveAds.data?.jobAds}
        />
      )}
      <Footer accent="gold" />
      {/* Clipped to its top half so the ribbon reads as bleeding off the bottom edge. */}
      <div className="h-[80px] overflow-hidden sm:h-[110px] lg:h-[150px]">
        <AnimatedRibbon accent="gold" />
      </div>
    </main>
  );
}
