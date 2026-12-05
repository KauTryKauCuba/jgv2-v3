import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChatIcon } from "@/components/landing/icons";
import { client } from "@/utils/orpc";

/**
 * v1's "Chat" button (applicants, Search talent): opens the chat with this
 * jobseeker — the existing one if there is one — on the Messages page.
 */
export function StartChatButton({
  applicationId,
  profileId,
  className = "",
}: {
  applicationId?: string;
  profileId?: string;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () => client.chat.start({ applicationId, profileId }),
    onSuccess: ({ conversationId }) => navigate({ to: "/employer/messages", search: { c: conversationId } }),
    onError: (err) => setError(err instanceof Error && err.message ? err.message : t("chat.startError")),
  });
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        data-db="chat.start"
        disabled={start.isPending}
        onClick={() => {
          setError(null);
          start.mutate();
        }}
        className={`inline-flex items-center gap-[6px] rounded-full border border-brand-teal-dark/30 px-[12px] py-[5px] text-xs text-brand-teal-dark hover:bg-brand-teal-soft disabled:opacity-60 ${className}`}
      >
        <ChatIcon className="h-[13px] w-[13px]" />
        {t("chat.message")}
      </button>
      {error && <span className="mt-[2px] text-[10px] text-red-500">{error}</span>}
    </span>
  );
}
