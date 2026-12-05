import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dropdown } from "@/components/landing/dropdown";
import { SearchIcon, UserIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";

type UserRow = Awaited<ReturnType<typeof orpc.admin.listUsers.call>>[number];
type FilterKey = "all" | "employers" | "jobseekers" | "admins" | "banned";
const FILTER_KEYS: FilterKey[] = ["all", "employers", "jobseekers", "admins", "banned"];
const pill = "rounded-full px-[9px] py-[3px] text-xs";

/**
 * v1's admin/users in the superadmin style: every account, what it's used
 * for, and banning (admin.listUsers / admin.setUserBanned). A ban signs them
 * out everywhere and stops sign-in. Making someone an admin stays on Admins.
 */
export function SuperadminUsersView() {
  const { t, i18n } = useTranslation("common");
  const queryClient = useQueryClient();
  const listQuery = useQuery({ ...orpc.admin.listUsers.queryOptions(), meta: { suppressErrorToast: true } });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [banning, setBanning] = useState<UserRow | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const dateLocale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-GB";
  const users = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const term = search.trim().toLowerCase();
  const visible = users.filter((u) => {
    if (filter === "employers" && u.employerOf.length === 0) return false;
    if (filter === "jobseekers" && !u.jobseeker) return false;
    if (filter === "admins" && !u.isAdmin) return false;
    if (filter === "banned" && !u.banned) return false;
    if (!term) return true;
    return [u.name, u.email, ...u.employerOf].some((v) => v?.toLowerCase().includes(term));
  });
  const bannedCount = users.filter((u) => u.banned).length;

  const ban = useMutation({
    ...orpc.admin.setUserBanned.mutationOptions(),
    meta: { suppressErrorToast: true },
    onSuccess: async () => {
      setBanning(null);
      await queryClient.invalidateQueries({ queryKey: orpc.admin.listUsers.key() });
    },
    onError: (err) => setError(err.message || t("superadmin.users.error")),
  });

  return (
    <SuperadminDashboardShell active="users" heading={t("superadmin.nav.users")} subheading={t("superadmin.users.subheading")}>
      {listQuery.isPending ? (
        <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
      ) : listQuery.isError || !listQuery.data ? (
        <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
      ) : (
        <div className="rounded-[20px] bg-gradient-to-br from-brand-teal via-white to-brand-teal p-px shadow-[0_1px_2px_rgba(0,0,0,0.04),0_16px_40px_-24px_rgba(20,27,46,0.2)]">
          <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <div className="flex flex-wrap items-center gap-[8px]">
              <p data-db="admin.users.list" className="text-sm text-[#141B2E]">
                {t("superadmin.users.allTitle")}
              </p>
              <span className="rounded-full bg-brand-teal-soft px-[10px] py-[3px] text-xs text-brand-teal-dark">{users.length}</span>
              {bannedCount > 0 && (
                <button type="button" onClick={() => setFilter("banned")} className={`${pill} bg-[#FDECEC] text-[#C0362C] hover:opacity-80`}>
                  {t("superadmin.users.bannedCount", { count: bannedCount })}
                </button>
              )}
            </div>
            <div className="mt-[14px] flex flex-col gap-[8px] sm:flex-row">
              <div className="flex flex-1 items-center gap-[8px] rounded-[12px] border border-black/[0.1] px-[12px] focus-within:border-brand-teal-dark">
                <SearchIcon className="h-[13px] w-[13px] shrink-0 text-[#9AA3B2]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("superadmin.users.searchPlaceholder")}
                  aria-label={t("superadmin.users.searchPlaceholder")}
                  className="h-[38px] w-full bg-transparent text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2]"
                />
              </div>
              <div className="sm:w-[220px]">
                <Dropdown
                  label={t("superadmin.jobseekers.show")}
                  value={filter}
                  onChange={setFilter}
                  options={FILTER_KEYS.map((value) => ({ value, label: t(`superadmin.users.filter.${value}`) }))}
                />
              </div>
            </div>

            {visible.length === 0 ? (
              <p className="mt-[14px] text-sm text-[#9AA3B2]">{t("superadmin.jobseekers.noMatch")}</p>
            ) : (
              <div className="mt-[14px] flex flex-col gap-[8px]">
                {visible.slice(0, 300).map((u) => (
                  <div
                    key={u.id}
                    className={`flex flex-col gap-[10px] rounded-[12px] border p-[12px] sm:flex-row sm:items-center sm:justify-between ${
                      u.banned ? "border-[#F2C4C4] bg-[#FDF6F6]" : "border-[#EAEDF2] bg-[#F8FAFB]"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-[10px]">
                      {u.avatarUrl ? (
                        <img src={u.avatarUrl} alt="" className="h-[36px] w-[36px] shrink-0 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-brand-teal-soft text-brand-teal-dark">
                          <UserIcon className="h-[15px] w-[15px]" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm text-[#141B2E]">{u.name || u.email}</p>
                        <p className="truncate text-xs text-[#9AA3B2]">{u.email}</p>
                        <div className="mt-[5px] flex flex-wrap gap-[6px]">
                          {u.isAdmin && (
                            <span className={`${pill} bg-brand-teal-soft text-brand-teal-dark`}>
                              {u.isOwner ? t("superadmin.users.owner") : t("superadmin.users.admin")}
                            </span>
                          )}
                          {u.employerOf.map((c) => (
                            <span key={c} className={`${pill} bg-brand-teal-soft text-brand-teal-dark`}>
                              {t("superadmin.users.employerAt", { company: c })}
                            </span>
                          ))}
                          {u.jobseeker && <span className={`${pill} bg-[#FFF3D6] text-[#A67C00]`}>{t("superadmin.users.jobseeker")}</span>}
                          {u.deleted && <span className={`${pill} bg-[#F1F4F8] text-[#9AA3B2]`}>{t("superadmin.users.deleted")}</span>}
                          {u.banned && (
                            <span data-db="admin.users.banned" className={`${pill} bg-[#FDECEC] text-[#C0362C]`}>
                              {t("superadmin.users.banned")}
                              {u.banReason ? ` · ${u.banReason}` : ""}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-[10px] text-xs text-[#9AA3B2] sm:flex-col sm:items-end sm:gap-[4px]">
                      <span>
                        {u.lastSeenAt
                          ? t("superadmin.users.lastSeen", { date: new Date(u.lastSeenAt).toLocaleDateString(dateLocale) })
                          : t("superadmin.users.neverSignedIn")}
                      </span>
                      {!u.isMe && !u.isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setReason("");
                            setBanning(u);
                          }}
                          className={`rounded-full px-[12px] py-[4px] text-xs ${
                            u.banned
                              ? "border border-black/[0.1] text-[#141B2E] hover:bg-black/[0.03]"
                              : "border border-[#E5484D] text-[#E5484D] hover:bg-[#FDE8E8]"
                          }`}
                        >
                          {u.banned ? t("superadmin.users.unban") : t("superadmin.users.ban")}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {visible.length > 300 && <p className="text-xs text-[#9AA3B2]">{t("superadmin.users.narrow", { count: visible.length })}</p>}
              </div>
            )}
          </div>
        </div>
      )}

      {banning && (
        <Modal onClose={ban.isPending ? undefined : () => setBanning(null)} ariaLabel={t("superadmin.users.ban")}>
          <p className="text-sm font-semibold text-[#141B2E]">
            {banning.banned ? t("superadmin.users.unbanTitle", { name: banning.name || banning.email }) : t("superadmin.users.banTitle", { name: banning.name || banning.email })}
          </p>
          <p className="mt-[4px] text-xs leading-[17px] text-[#4B5468]">
            {banning.banned ? t("superadmin.users.unbanBody") : t("superadmin.users.banBody")}
          </p>
          {!banning.banned && (
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder={t("superadmin.users.reasonPlaceholder")}
              aria-label={t("superadmin.users.reasonPlaceholder")}
              className="mt-[12px] w-full resize-none rounded-[12px] border border-black/[0.1] p-[10px] text-sm text-[#141B2E] outline-none focus:border-brand-teal-dark"
            />
          )}
          {error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
          <div className="mt-[14px] flex gap-[8px]">
            <button
              type="button"
              disabled={ban.isPending || (!banning.banned && !reason.trim())}
              onClick={() => {
                setError(null);
                ban.mutate({ userId: banning.id, banned: !banning.banned, reason: reason.trim() || undefined });
              }}
              className={`flex h-[40px] flex-1 items-center justify-center rounded-full text-sm disabled:opacity-60 ${
                banning.banned ? "bg-brand-teal-dark text-white hover:opacity-90" : "bg-[#E5484D] text-white hover:opacity-90"
              }`}
            >
              {banning.banned ? t("superadmin.users.unban") : t("superadmin.users.ban")}
            </button>
            <button
              type="button"
              disabled={ban.isPending}
              onClick={() => setBanning(null)}
              className="flex h-[40px] flex-1 items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03]"
            >
              {t("superadmin.cancel")}
            </button>
          </div>
        </Modal>
      )}
    </SuperadminDashboardShell>
  );
}
