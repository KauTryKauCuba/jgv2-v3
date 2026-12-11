import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { JobseekerOnboardingForm } from "@/components/onboarding/jobseeker-onboarding-form";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";
import { VideoPitchCard } from "@/components/video-interviews/video-pitch-card";
import { DeleteAccountCard } from "./delete-account-card";
import { DiscoverableCard } from "./discoverable-card";
import { IcVerificationCard } from "./ic-verification-card";
import { LearnProfileBanner } from "@/components/learn/profile-banner";
import { JobseekerDashboardShell } from "./jobseeker-dashboard-shell";

/**
 * The redesign's /jobseeker/profile: the onboarding form in edit mode, fed
 * the saved profile (jobseeker.getProfile) and saved with
 * jobseeker.saveProfile — plus the "Danger zone" card the employer's My
 * Profile has (v1's account deletion; a jobseeker with no company is
 * deleted straight away).
 * The video pitch card (VideoPitchCard) sits at the top of the form, as
 * in the redesign.
 */
export function JobseekerProfilePage() {
  const { t } = useTranslation("common");
  const { data: session } = authClient.useSession();
  const profileQuery = useQuery({ ...orpc.jobseeker.getProfile.queryOptions(), staleTime: 0 });
  const resumeQuery = useQuery(orpc.jobseeker.myResume.queryOptions());
  const profile = profileQuery.data?.profile ?? null;
  // So the phone field shows "verified" on its first frame, not after loading.
  const phone = profile?.phone ?? "";
  const phoneStatusQuery = useQuery({
    ...orpc.phone.status.queryOptions({ input: { phone } }),
    enabled: profileQuery.isSuccess && phone !== "",
    meta: { suppressErrorToast: true },
  });
  const email = session?.user.email ?? "";
  // The form reads its starting values once, when it first renders — so
  // only the first load waits (a refetch after saving mustn't unmount it).
  const [ready, setReady] = useState(false);
  const firstLoadDone = profileQuery.isSuccess && !!session && (phone === "" || !phoneStatusQuery.isPending);
  useEffect(() => {
    if (firstLoadDone) setReady(true);
  }, [firstLoadDone]);
  const loading = !ready && !firstLoadDone;

  return (
    <JobseekerDashboardShell
      active="profile"
      heading={t("jobseekerProfile.heading")}
      subheading={t("jobseekerProfile.subheading")}
      resume={resumeQuery.data ?? null}
    >
      {loading ? (
        <p className="rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
      ) : (
        <div className="flex flex-col gap-[20px]">
          <LearnProfileBanner />
          {profile && (
            <JobseekerOnboardingForm
              // A fresh form whenever a different profile arrives.
              key={profile.id}
              mode="edit"
              initialProfile={profile}
              accountEmail={email}
              initialPhoneStatus={phoneStatusQuery.data}
              topSlot={<VideoPitchCard key="video-pitch" />}
            />
          )}
          <IcVerificationCard />
          <DiscoverableCard />
          {email && <DeleteAccountCard email={email} role="jobseeker" />}
        </div>
      )}
    </JobseekerDashboardShell>
  );
}
