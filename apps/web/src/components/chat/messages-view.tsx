// v1's chat pages (hr-manager/chat, job-seeker/chat) in the redesign's
// style: the chat list on the left, the open chat on the right (one at a
// time on a phone). New messages arrive by checking every few seconds (the
// user's choice — v1 used WebSockets), so it works the same everywhere.
// Data: chat.list / chat.thread / chat.send / chat.archive / chat.remove.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChatIcon, PaperclipIcon, PaperPlaneIcon, SearchIcon, UserIcon } from "@/components/landing/icons";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import { client, orpc } from "@/utils/orpc";

type Side = "employer" | "jobseeker";
type Message = Awaited<ReturnType<typeof client.chat.thread>>["messages"][number];

const THREAD_POLL_MS = 3_000;
const LIST_POLL_MS = 15_000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,image/jpeg,image/png,image/webp,application/pdf";

function Avatar({ url, size = 40 }: { url: string | null; size?: number }) {
  const style = { width: size, height: size };
  if (!url) {
    return (
      <span style={style} className="flex shrink-0 items-center justify-center rounded-full bg-[#F1F4F8] text-[#9AA3B2]">
        <UserIcon className="h-[16px] w-[16px]" />
      </span>
    );
  }
  return <img src={url} alt="" style={style} className="shrink-0 rounded-full border border-black/[0.06] bg-white object-cover" />;
}

function fileSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function MessagesView({ side, initialId }: { side: Side; initialId: number | null }) {
  const { t, i18n } = useTranslation("common");
  const locale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-MY";
  const navigate = useNavigate();
  const gold = side === "jobseeker";
  const accent = gold ? "gold" : "teal";
  const selectedBg = gold ? "bg-brand-gold-soft" : "bg-brand-teal-soft";
  const mineBubble = gold ? "bg-brand-gold text-[#141B2E]" : "bg-brand-teal-dark text-white";
  const accentBtn = gold ? "bg-brand-gold text-[#141B2E]" : "bg-brand-teal-dark text-white";

  const [archived, setArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<number | null>(initialId);
  const listOptions = orpc.chat.list.queryOptions({ input: { side, archived } });
  const list = useQuery({ ...listOptions, refetchInterval: LIST_POLL_MS, meta: { suppressErrorToast: true } });
  const term = search.trim().toLowerCase();
  const chats = (list.data ?? []).filter(
    (c) => !term || [c.name, c.companyName, c.jobTitle].some((v) => v?.toLowerCase().includes(term)),
  );

  function open(id: number | null) {
    setOpenId(id);
    navigate({ to: side === "employer" ? "/employer/messages" : "/jobseeker/messages", search: id ? { c: id } : {}, replace: true });
  }

  const time = (iso: string) => {
    const d = new Date(iso);
    const today = new Date().toDateString() === d.toDateString();
    return today
      ? d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })
      : d.toLocaleDateString(locale, { day: "numeric", month: "short" });
  };

  return (
    <div className="grid grid-cols-1 gap-[16px] xl:grid-cols-[320px_1fr]">
      <div className={`${openId ? "hidden xl:block" : ""} animate-fade-in-up ${gradientFrameClass(accent)}`}>
        <div className="flex h-[calc(100svh-250px)] min-h-[480px] flex-col rounded-[19px] bg-white p-[12px]">
          <div className="flex gap-[4px] rounded-full bg-[#F1F4F8] p-[3px]" role="tablist">
            {[false, true].map((a) => (
              <button
                key={String(a)}
                type="button"
                role="tab"
                aria-selected={archived === a}
                onClick={() => setArchived(a)}
                className={`flex-1 rounded-full px-[10px] py-[6px] text-xs ${archived === a ? "bg-white text-[#141B2E] shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-[#4B5468]"}`}
              >
                {a ? t("chat.archived") : t("chat.inbox")}
              </button>
            ))}
          </div>
          <div className="relative mt-[10px]">
            <SearchIcon className="pointer-events-none absolute left-[12px] top-1/2 h-[14px] w-[14px] -translate-y-1/2 text-[#9AA3B2]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("chat.search")}
              aria-label={t("chat.search")}
              className={`${inputClass(accent)} pl-[34px]`}
            />
          </div>
          <div data-db="chat.list" className="mt-[10px] flex-1 overflow-y-auto">
            {list.isPending ? (
              <p className="p-[10px] text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
            ) : chats.length === 0 ? (
              <p className="p-[10px] text-xs leading-[18px] text-[#9AA3B2]">
                {archived ? t("chat.noArchived") : side === "employer" ? t("chat.emptyEmployer") : t("chat.emptyJobseeker")}
              </p>
            ) : (
              chats.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => open(c.id)}
                  aria-current={c.id === openId ? "true" : undefined}
                  className={`flex w-full items-start gap-[10px] rounded-[12px] p-[10px] text-left transition-colors ${
                    c.id === openId ? selectedBg : "hover:bg-black/[0.03]"
                  }`}
                >
                  <Avatar url={c.avatarUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-[6px]">
                      <span className={`truncate text-sm ${c.unread ? "text-[#141B2E]" : "text-[#141B2E]/90"}`}>
                        {side === "jobseeker" ? (c.companyName ?? c.name) : c.name}
                      </span>
                      <span className="shrink-0 text-[10px] text-[#9AA3B2]">{time(c.lastMessageAt)}</span>
                    </span>
                    <span className="block truncate text-xs text-[#9AA3B2]">
                      {side === "jobseeker" ? [c.name, c.jobTitle].filter(Boolean).join(" · ") : c.jobTitle}
                    </span>
                    <span className="mt-[2px] flex items-center justify-between gap-[6px]">
                      <span className={`truncate text-xs ${c.unread ? "text-[#141B2E]" : "text-[#4B5468]"}`}>
                        {c.last
                          ? `${c.last.mine ? `${t("chat.you")}: ` : ""}${
                              c.last.type === "image" && !c.last.text ? t("chat.photo") : (c.last.text ?? t("chat.file"))
                            }`
                          : t("chat.noMessages")}
                      </span>
                      {c.unread > 0 && (
                        <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#E5484D] px-[5px] text-[10px] text-white">
                          {c.unread}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      <div className={`${openId ? "" : "hidden xl:block"} animate-fade-in-up ${gradientFrameClass(accent)}`}>
        <div className="flex h-[calc(100svh-250px)] min-h-[480px] flex-col rounded-[19px] bg-white">
          {openId ? (
            <Thread
              key={openId}
              side={side}
              conversationId={openId}
              onBack={() => open(null)}
              onGone={() => open(null)}
              mineBubble={mineBubble}
              accentBtn={accentBtn}
              accent={accent}
              locale={locale}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-[8px] p-[24px] text-center">
              <ChatIcon className="h-[28px] w-[28px] text-[#9AA3B2]" />
              <p className="text-sm text-[#4B5468]">{t("chat.pick")}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Thread({
  side,
  conversationId,
  onBack,
  onGone,
  mineBubble,
  accentBtn,
  accent,
  locale,
}: {
  side: Side;
  conversationId: number;
  onBack: () => void;
  onGone: () => void;
  mineBubble: string;
  accentBtn: string;
  accent: "teal" | "gold";
  locale: string;
}) {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const first = useQuery({
    ...orpc.chat.thread.queryOptions({ input: { side, conversationId } }),
    staleTime: Number.POSITIVE_INFINITY,
    meta: { suppressErrorToast: true },
  });
  const [messages, setMessages] = useState<Message[]>([]);
  const [header, setHeader] = useState<NonNullable<typeof first.data>["header"] | null>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id;
  const refreshList = () => {
    queryClient.invalidateQueries({ queryKey: orpc.chat.list.key() });
    queryClient.invalidateQueries({ queryKey: orpc.chat.unreadCount.key() });
  };

  // First load, then only what's new every few seconds.
  useEffect(() => {
    if (first.data) {
      setMessages(first.data.messages);
      setHeader(first.data.header);
      refreshList();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first.data]);
  useEffect(() => {
    if (!first.data) return;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const next = await client.chat.thread({ side, conversationId, afterId: lastId ?? 0 });
        setHeader(next.header);
        if (next.messages.length) {
          setMessages((m) => [...m, ...next.messages.filter((x) => !m.some((y) => y.id === x.id))]);
          refreshList();
        }
      } catch {
        // A blip — the next check tries again.
      }
    }, THREAD_POLL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first.data, lastId, side, conversationId]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const send = useMutation({
    mutationFn: (input: { text?: string; file?: File }) => client.chat.send({ side, conversationId, ...input }),
    onSuccess: ({ message }) => {
      setMessages((m) => (m.some((x) => x.id === message.id) ? m : [...m, message]));
      setText("");
      setFile(null);
      refreshList();
    },
    onError: (err) => setError(err instanceof Error && err.message ? err.message : t("chat.sendError")),
  });
  const archive = useMutation({
    mutationFn: (archived: boolean) => client.chat.archive({ side, conversationId, archived }),
    onSuccess: () => {
      refreshList();
      onGone();
    },
  });
  const remove = useMutation({
    mutationFn: () => client.chat.remove({ conversationId }),
    onSuccess: () => {
      refreshList();
      onGone();
    },
  });

  const days = useMemo(() => {
    const out: { day: string; items: Message[] }[] = [];
    for (const m of messages) {
      const day = new Date(m.createdAt).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
      const last = out.at(-1);
      if (last?.day === day) last.items.push(m);
      else out.push({ day, items: [m] });
    }
    return out;
  }, [messages, locale]);
  const lastMine = [...messages].reverse().find((m) => m.mine);
  const seen = !!lastMine && !!header?.otherLastRead && header.otherLastRead >= lastMine.id;

  if (first.isPending) return <p className="p-[20px] text-xs text-[#9AA3B2]">{t("nav.loading")}</p>;
  if (first.isError || !header) return <p className="p-[20px] text-xs text-red-500">{t("chat.loadError")}</p>;

  return (
    <>
      <div className="flex items-center gap-[10px] border-b border-[#EAEDF2] px-[16px] py-[12px]">
        <button type="button" onClick={onBack} aria-label={t("chat.back")} className="text-lg text-[#4B5468] xl:hidden">
          ‹
        </button>
        <Avatar url={header.avatarUrl} size={38} />
        <div className="min-w-0 flex-1">
          <p data-db="chat.header" className="truncate text-sm text-[#141B2E]">
            {side === "jobseeker" ? (header.companyName ?? header.name) : header.name}
          </p>
          <p className="truncate text-xs text-[#9AA3B2]">
            {side === "jobseeker" ? [header.name, header.jobTitle].filter(Boolean).join(" · ") : header.jobTitle}
          </p>
        </div>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenu((o) => !o)}
            aria-label={t("chat.more")}
            aria-expanded={menu}
            className="rounded-full px-[10px] py-[4px] text-lg leading-none text-[#4B5468] hover:bg-black/[0.04]"
          >
            ⋯
          </button>
          {menu && (
            <div className="absolute right-0 top-full z-20 mt-[4px] w-[200px] rounded-[12px] border border-black/[0.06] bg-white py-[4px] shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
              <button
                type="button"
                onClick={() => archive.mutate(!header.archived)}
                className="block w-full px-[14px] py-[8px] text-left text-sm text-[#141B2E] hover:bg-black/[0.03]"
              >
                {header.archived ? t("chat.unarchive") : t("chat.archive")}
              </button>
              {side === "employer" && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(t("chat.deleteConfirm"))) remove.mutate();
                  }}
                  className="block w-full px-[14px] py-[8px] text-left text-sm text-red-500 hover:bg-red-50"
                >
                  {t("chat.delete")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div data-db="chat.messages" className="flex-1 overflow-y-auto bg-[#F8FAFB] px-[16px] py-[12px]">
        {messages.length === 0 && <p className="mt-[20px] text-center text-xs text-[#9AA3B2]">{t("chat.startHint")}</p>}
        {days.map((d) => (
          <div key={d.day}>
            <p className="my-[10px] text-center text-[10px] uppercase tracking-wide text-[#9AA3B2]">{d.day}</p>
            {d.items.map((m) => (
              <div key={m.id} className={`mb-[6px] flex ${m.mine ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[80%] rounded-[16px] px-[12px] py-[8px] text-sm ${
                    m.mine ? `${mineBubble} rounded-br-[4px]` : "rounded-bl-[4px] border border-[#EAEDF2] bg-white text-[#141B2E]"
                  }`}
                >
                  {m.attachment && m.type === "image" && (
                    <a href={m.attachment.url} target="_blank" rel="noreferrer">
                      <img src={m.attachment.url} alt={m.attachment.name} className="mb-[4px] max-h-[220px] rounded-[10px] object-cover" />
                    </a>
                  )}
                  {m.attachment && m.type === "file" && (
                    <a
                      href={m.attachment.url}
                      target="_blank"
                      rel="noreferrer"
                      className={`mb-[4px] flex items-center gap-[8px] rounded-[10px] px-[10px] py-[8px] ${m.mine ? "bg-black/10" : "bg-[#F1F4F8]"}`}
                    >
                      <PaperclipIcon className="h-[14px] w-[14px] shrink-0" />
                      <span className="min-w-0">
                        <span className="block truncate text-xs">{m.attachment.name}</span>
                        <span className="block text-[10px] opacity-70">{fileSize(m.attachment.size)}</span>
                      </span>
                    </a>
                  )}
                  {m.text && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</p>}
                  <p className={`mt-[2px] text-right text-[10px] ${m.mine ? "opacity-70" : "text-[#9AA3B2]"}`}>
                    {new Date(m.createdAt).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        ))}
        {seen && <p className="text-right text-[10px] text-[#9AA3B2]">{t("chat.seen")}</p>}
        <div ref={endRef} />
      </div>

      <form
        className="border-t border-[#EAEDF2] p-[12px]"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (!text.trim() && !file) return;
          send.mutate({ text: text.trim() || undefined, file: file ?? undefined });
        }}
      >
        {file && (
          <div className="mb-[8px] flex items-center justify-between gap-[8px] rounded-[10px] bg-[#F1F4F8] px-[10px] py-[6px] text-xs text-[#4B5468]">
            <span className="truncate">
              📎 {file.name} · {fileSize(file.size)}
            </span>
            <button type="button" onClick={() => setFile(null)} className="text-[#9AA3B2] hover:text-[#4B5468]" aria-label={t("chat.removeFile")}>
              ×
            </button>
          </div>
        )}
        {error && <p className="mb-[6px] text-xs text-red-500">{error}</p>}
        <div className="flex items-end gap-[8px]">
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              e.target.value = "";
              if (f && f.size > MAX_FILE_BYTES) {
                setError(t("chat.fileTooLarge"));
                return;
              }
              setFile(f);
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label={t("chat.attach")}
            title={t("chat.attach")}
            className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full border border-black/[0.1] text-[#4B5468] hover:bg-black/[0.03]"
          >
            <PaperclipIcon className="h-[16px] w-[16px]" />
          </button>
          <textarea
            rows={1}
            value={text}
            maxLength={4000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={t("chat.placeholder")}
            aria-label={t("chat.placeholder")}
            className={`${inputClass(accent)} max-h-[120px] min-h-[40px] flex-1 resize-none py-[9px]`}
          />
          <button
            type="submit"
            disabled={send.isPending || (!text.trim() && !file)}
            aria-label={t("chat.send")}
            className={`flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full ${accentBtn} hover:opacity-90 disabled:opacity-40`}
          >
            <PaperPlaneIcon className="h-[16px] w-[16px]" />
          </button>
        </div>
      </form>
    </>
  );
}
