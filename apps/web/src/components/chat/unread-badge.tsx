import { useQuery } from "@tanstack/react-query";
import { orpc } from "@/utils/orpc";

/** The Messages menu item's unread count — checked every 30s and on focus. */
export function ChatUnreadBadge({ side, className = "" }: { side: "employer" | "jobseeker"; className?: string }) {
  const { data } = useQuery({
    ...orpc.chat.unreadCount.queryOptions({ input: { side } }),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
    meta: { suppressErrorToast: true },
  });
  const count = data?.count ?? 0;
  if (count === 0) return null;
  return (
    <span
      data-db="chat.unread"
      className={`flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#E5484D] px-[5px] text-[10px] leading-none text-white ${className}`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
