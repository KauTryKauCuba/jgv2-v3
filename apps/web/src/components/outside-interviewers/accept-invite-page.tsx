// v1's /accept-panel-invite/<id> in the redesign's invite-page style: an
// outside interviewer's link. Shows the job and company; accepting needs a
// JobGiga account signed in with the invited email (the sign-in window comes
// back here), then goes to their Interviewer page.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AuthModal, type AuthMode } from "@/components/landing/auth-modal";
import { Hero } from "@/components/landing/hero";
import { Navbar } from "@/components/landing/navbar";
import Loader from "@/components/loader";
import { authClient } from "@/lib/auth-client";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

const primaryButton =
  "flex h-[44px] w-full items-center justify-center rounded-full bg-brand-teal-dark text-sm text-white transition-opacity hover:opacity-90 disabled:opacity-60";
const secondaryButton =
  "flex h-[44px] w-full items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03] disabled:opacity-60";

export function AcceptPanelInvitePage({ invitationId }: { invitationId: string }) {
  const { t, i18n } = useTranslation("common");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const lookup = useQuery({
    ...orpc.outsideInterviewers.lookup.queryOptions({ input: { invitationId } }),
    meta: { suppressErrorToast: true },
  });
  const accept = useMutation({ ...orpc.outsideInterviewers.accept.mutationOptions(), meta: { suppressErrorToast: true } });
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (lookup.isPending || sessionPending) return <Loader />;
  const invite = lookup.data ?? { state: "invalid" as const };
  const signedInEmail = session?.user.email ?? null;
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-MY";

  async function handleMain() {
    if (invite.state === "invalid" || invite.state === "expired") return;
    setError(null);
    const isInvitee = signedInEmail?.toLowerCase() === invite.email.toLowerCase();
    if (!isInvitee) {
      if (signedInEmail) {
        await authClient.signOut();
        queryClient.clear();
      }
      setAuthMode("sign-in");
      return;
    }
    try {
      if (invite.state === "pending") await accept.mutateAsync({ invitationId });
      await queryClient.invalidateQueries();
      navigate({ to: "/interviewer" });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("outsideInterviewers.accept.error"));
    }
  }

  let heading: React.ReactNode;
  let body: React.ReactNode;
  if (invite.state === "invalid" || invite.state === "expired") {
    // v1 auto-declined a panel invite nobody answered before the interview started.
    const expired = invite.state === "expired";
    heading = expired ? t("outsideInterviewers.accept.expiredHeading") : t("outsideInterviewers.accept.invalidHeading");
    body = (
      <div className={`animate-fade-in-up ${gradientFrameClass("teal")}`}>
        <div data-db={expired ? "outsideInterviewers.invite" : undefined} className="rounded-[19px] bg-white p-[22px] text-center sm:p-[28px]">
          <p className="text-sm text-[#4B5468]">
            {expired
              ? t("outsideInterviewers.accept.expiredBody", { company: invite.companyName, job: invite.jobTitle })
              : t("outsideInterviewers.accept.invalidBody")}
          </p>
          <Link to="/employer" className={`mt-[20px] ${secondaryButton}`}>
            {t("invite.goToJobGiga")}
          </Link>
        </div>
      </div>
    );
  } else {
    const isInvitee = signedInEmail?.toLowerCase() === invite.email.toLowerCase();
    const accepted = invite.state === "accepted";
    heading = accepted ? t("outsideInterviewers.accept.joinedHeading") : t("outsideInterviewers.accept.heading");
    body = (
      <div className={`animate-fade-in-up ${gradientFrameClass("teal")}`}>
        <div data-db="outsideInterviewers.invite" className="rounded-[19px] bg-white p-[22px] text-center sm:p-[28px]">
          <span className="mx-auto flex h-[64px] w-[64px] items-center justify-center rounded-[14px] bg-brand-teal-soft text-2xl text-brand-teal-dark">
            {invite.companyName.charAt(0).toUpperCase()}
          </span>
          <p className="mt-[14px] text-sm leading-[20px] text-[#4B5468]">
            {t("outsideInterviewers.accept.body", { company: invite.companyName, job: invite.jobTitle })}
          </p>
          <p className="mt-[6px] text-xs text-[#4B5468]">
            {new Date(invite.scheduledAt).toLocaleString(locale, {
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "numeric",
              minute: "2-digit",
              timeZone: "Asia/Kuala_Lumpur",
            })}
          </p>
          <p className="mt-[10px] text-xs text-[#9AA3B2]">{t("invite.inviteFor", { email: invite.email })}</p>
          {signedInEmail && !isInvitee && (
            <p className="mt-[16px] rounded-[12px] border border-[#FBE7B3] bg-brand-gold-soft p-[12px] text-left text-xs leading-[18px] text-[#141B2E]">
              {t("outsideInterviewers.accept.wrongAccount", { signedIn: signedInEmail, email: invite.email })}
            </p>
          )}
          {error && <p className="mt-[12px] text-xs text-red-500">{error}</p>}
          <div className="mt-[20px] flex flex-col gap-[8px]">
            <button type="button" disabled={accept.isPending} onClick={handleMain} className={primaryButton}>
              {isInvitee
                ? accepted
                  ? t("outsideInterviewers.accept.open")
                  : t("outsideInterviewers.accept.accept")
                : signedInEmail
                  ? t("invite.switchAccount", { email: invite.email })
                  : t("outsideInterviewers.accept.signIn")}
            </button>
          </div>
          <p className="mt-[12px] text-xs text-[#9AA3B2]">{t("outsideInterviewers.accept.hint")}</p>
        </div>
      </div>
    );
  }

  return (
    <main className="flex min-h-[100svh] flex-col overflow-x-clip bg-brand-teal-page pb-[92px]">
      <Navbar pageRole="employer" onboarding />
      <Hero
        showRoleToggle={false}
        heading={heading}
        subheadingClassName="mb-[40px]"
        subheading={t("outsideInterviewers.accept.subheading")}
        belowNav={<div className="mx-auto w-full max-w-[460px] text-left">{body}</div>}
      />
      {authMode && invite.state !== "invalid" && invite.state !== "expired" && (
        <AuthModal
          mode={authMode}
          role="employer"
          initialEmail={invite.email}
          notice={t("outsideInterviewers.accept.signInNotice", { email: invite.email })}
          redirectTo={`/accept-panel-invite/${invitationId}`}
          onClose={() => setAuthMode(null)}
          onAuthenticated={() => setAuthMode(null)}
          onSwitchToGetStarted={() => setAuthMode("get-started")}
        />
      )}
    </main>
  );
}
