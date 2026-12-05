// The team's side of v1's outside interviewers, on the applicant: invite
// someone who isn't on the team to this candidate's current interview by
// email, see who's joined, and take them off. Until emails exist the link is
// printed in the API log, like team invites.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { inputClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

export function OutsideInterviewersBox({ applicationId }: { applicationId: string }) {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const listOptions = orpc.outsideInterviewers.list.queryOptions({ input: { applicationId } });
  const query = useQuery({ ...listOptions, meta: { suppressErrorToast: true } });
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: listOptions.queryKey });
  const invite = useMutation({
    ...orpc.outsideInterviewers.invite.mutationOptions(),
    meta: { suppressErrorToast: true },
    onSuccess: (_d, vars) => {
      setSentTo(vars.email.trim().toLowerCase());
      setEmail("");
      refresh();
    },
    onError: (err) => setError(err.message || t("outsideInterviewers.box.error")),
  });
  const remove = useMutation({
    ...orpc.outsideInterviewers.remove.mutationOptions(),
    meta: { suppressErrorToast: true },
    onSuccess: refresh,
    onError: (err) => setError(err.message || t("outsideInterviewers.box.error")),
  });

  const data = query.data;
  if (!data || (!data.canInvite && data.invites.length === 0)) return null;

  return (
    <div data-db="outsideInterviewers.box" className="rounded-[14px] border border-[#EAEDF2] p-[14px]">
      <p className="text-sm text-[#141B2E]">{t("outsideInterviewers.box.title")}</p>
      <p className="mt-[2px] text-xs text-[#4B5468]">{t("outsideInterviewers.box.hint")}</p>
      {data.invites.length > 0 && (
        <ul className="mt-[10px] flex flex-col gap-[6px]">
          {data.invites.map((inv) => (
            <li key={inv.id} className="flex items-center justify-between gap-[8px] rounded-[10px] bg-[#F8FAFB] px-[10px] py-[6px]">
              <span className="min-w-0 truncate text-xs text-[#141B2E]">{inv.email}</span>
              <span className="flex shrink-0 items-center gap-[8px]">
                <span
                  className={`rounded-full px-[8px] py-[1px] text-xs ${
                    inv.status === "accepted"
                      ? "bg-[#E7F6EC] text-[#2F9E56]"
                      : inv.status === "expired"
                        ? "bg-[#F1F4F8] text-[#4B5468]"
                        : "bg-[#FFF8E6] text-[#B7791F]"
                  }`}
                >
                  {t(`outsideInterviewers.box.status.${inv.status}`)}
                </span>
                {data.canInvite && (
                  <button
                    type="button"
                    disabled={remove.isPending}
                    onClick={() => {
                      setError(null);
                      remove.mutate({ applicationId, invitationId: inv.id });
                    }}
                    className="text-xs text-red-500 hover:underline"
                  >
                    {t("outsideInterviewers.box.remove")}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {data.canInvite && (
        <form
          className="mt-[10px] flex flex-col gap-[8px] sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            setSentTo(null);
            if (email.trim()) invite.mutate({ applicationId, email });
          }}
        >
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("outsideInterviewers.box.placeholder")}
            aria-label={t("outsideInterviewers.box.placeholder")}
            className={`${inputClass("teal")} flex-1`}
          />
          <button
            type="submit"
            disabled={invite.isPending || !email.trim()}
            className="h-[40px] shrink-0 rounded-full bg-brand-teal-dark px-[16px] text-sm text-white hover:opacity-90 disabled:opacity-60"
          >
            {t("outsideInterviewers.box.invite")}
          </button>
        </form>
      )}
      {sentTo && <p className="mt-[6px] text-xs text-[#2F9E56]">✓ {t("outsideInterviewers.box.sent", { email: sentTo })}</p>}
      {error && <p className="mt-[6px] text-xs text-red-500">{error}</p>}
    </div>
  );
}
