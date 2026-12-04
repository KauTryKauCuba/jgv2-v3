import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "@/components/landing/modal";
import { authClient } from "@/lib/auth-client";
import { gradientFrameClass, inputClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";

type AdminsData = Awaited<ReturnType<typeof orpc.admin.listAdmins.call>>;
type AdminEntry = AdminsData["admins"][number];

/** Their photo, or their initial — also when the stored photo no longer loads (e.g. an old Google photo link). */
function AdminAvatar({ url, label }: { url: string | null; label: string }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? (
    <img src={url} alt="" onError={() => setFailed(true)} className="h-[32px] w-[32px] shrink-0 rounded-full object-cover" />
  ) : (
    <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full bg-brand-teal-soft text-xs font-semibold text-brand-teal-dark">
      {label.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * The redesign's SuperadminAdminsView: who has superadmin access. Owners
 * (SUPERADMIN_EMAILS on the server) can add and remove admins; other admins
 * see the list read-only. In v3 an admin is v1's user.role = "admin", so
 * only someone with an account can be added (admin.listAdmins / addAdmin /
 * removeAdmin).
 */
export function SuperadminAdminsView() {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const listQuery = useQuery({ ...orpc.admin.listAdmins.queryOptions(), meta: { suppressErrorToast: true } });
  const addMutation = useMutation(orpc.admin.addAdmin.mutationOptions({ meta: { suppressErrorToast: true } }));
  const removeMutation = useMutation(orpc.admin.removeAdmin.mutationOptions({ meta: { suppressErrorToast: true } }));
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [addedNote, setAddedNote] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<AdminEntry | null>(null);
  const busy = addMutation.isPending || removeMutation.isPending;
  const myEmail = session?.user.email.toLowerCase() ?? "";

  function show(data: { admins: AdminEntry[] }) {
    queryClient.setQueryData<AdminsData>(orpc.admin.listAdmins.queryKey(), (prev) => (prev ? { ...prev, admins: data.admins } : prev));
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const typed = email.trim();
    if (!typed) return;
    setError(null);
    setAddedNote(null);
    try {
      show(await addMutation.mutateAsync({ email: typed }));
      setEmail("");
      setAddedNote(t("superadmin.admins.added", { email: typed.toLowerCase() }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("superadmin.admins.error"));
    }
  }

  async function remove(admin: AdminEntry) {
    setConfirmRemove(null);
    setAddedNote(null);
    setError(null);
    if (!admin.userId) return;
    try {
      show(await removeMutation.mutateAsync({ userId: admin.userId }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("superadmin.admins.error"));
    }
  }

  const data = listQuery.data;
  const admins = data?.admins ?? [];
  const canManage = data?.canManage ?? false;

  return (
    <SuperadminDashboardShell active="admins" heading={t("superadmin.nav.admins")} subheading={t("superadmin.admins.subheading")}>
      {listQuery.isPending ? (
        <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
      ) : listQuery.isError || !data ? (
        <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
      ) : (
        <div className="flex flex-col gap-[20px]">
          {canManage ? (
            <div className={`animate-fade-in-up ${gradientFrameClass("teal")}`}>
              <form onSubmit={add} className="flex flex-col gap-[10px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
                <div>
                  <p data-db="superadmin.admins.add" className="text-sm text-[#141B2E]">
                    {t("superadmin.admins.addTitle")}
                  </p>
                  <p className="mt-[2px] text-xs text-[#4B5468]">{t("superadmin.admins.addHint")}</p>
                </div>
                <div className="flex flex-col gap-[10px] sm:flex-row">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    aria-label={t("superadmin.admins.emailLabel")}
                    disabled={busy}
                    className={`${inputClass("teal")} sm:flex-1`}
                  />
                  <button
                    type="submit"
                    disabled={busy || !email.trim()}
                    className="h-[38px] shrink-0 rounded-full bg-brand-teal-dark px-[18px] text-sm text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {addMutation.isPending ? t("superadmin.admins.saving") : t("superadmin.admins.addButton")}
                  </button>
                </div>
                {error && <p className="text-sm text-red-500">{error}</p>}
                {addedNote && <p className="text-sm text-brand-teal-dark">{addedNote}</p>}
              </form>
            </div>
          ) : (
            <p className="rounded-[14px] border border-[#EAEDF2] bg-white p-[14px] text-sm text-[#4B5468]">
              {t("superadmin.admins.ownersOnly")}
            </p>
          )}

          <div className={`animate-fade-in-up ${gradientFrameClass("teal")}`} style={{ animationDelay: "60ms" }}>
            <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
              <p data-db="superadmin.admins.list" className="text-sm text-[#141B2E]">
                {t("superadmin.admins.count", { count: admins.length })}
              </p>
              {!canManage && error && <p className="mt-[8px] text-sm text-red-500">{error}</p>}
              <ul className="mt-[12px] flex flex-col gap-[8px]">
                {admins.map((admin) => {
                  const isYou = admin.email === myEmail;
                  const label = admin.account?.name || admin.email;
                  return (
                    <li
                      key={admin.userId ?? `owner-${admin.email}`}
                      className="flex flex-col gap-[10px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px] sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-[10px]">
                        <AdminAvatar url={admin.account?.avatarUrl ?? null} label={label} />
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-[6px] text-sm text-[#141B2E]">
                            <span className="truncate">{label}</span>
                            <span
                              className={`rounded-full px-[7px] py-[1px] text-[11px] ${
                                admin.kind === "owner" ? "bg-[#FFF3D6] text-[#9A6B00]" : "bg-brand-teal-soft text-brand-teal-dark"
                              }`}
                            >
                              {admin.kind === "owner" ? t("superadmin.admins.owner") : t("superadmin.admins.admin")}
                            </span>
                            {isYou && <span className="text-xs text-[#9AA3B2]">{t("superadmin.admins.you")}</span>}
                          </p>
                          <p className="truncate text-xs text-[#9AA3B2]">
                            {admin.account?.name ? `${admin.email} · ` : ""}
                            {!admin.account ? (
                              <span className="text-[#9A6B00]">{t("superadmin.admins.noAccount")}</span>
                            ) : admin.hasAdminRole ? (
                              t("superadmin.admins.hasAccount")
                            ) : (
                              <span className="text-[#9A6B00]">{t("superadmin.admins.notAdminYet")}</span>
                            )}
                          </p>
                          {admin.kind === "owner" && <p className="text-xs text-[#9AA3B2]">{t("superadmin.admins.ownerNote")}</p>}
                        </div>
                      </div>
                      {canManage && admin.kind === "admin" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmRemove(admin)}
                          className="h-[34px] shrink-0 self-start rounded-full border border-black/[0.1] bg-white px-[14px] text-sm text-[#4B5468] hover:bg-black/[0.03] disabled:opacity-50 sm:self-center"
                        >
                          {t("superadmin.admins.remove")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      )}

      {confirmRemove && (
        <Modal onClose={() => setConfirmRemove(null)} ariaLabel={t("superadmin.admins.removeLabel")}>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t("superadmin.admins.removeTitle")}</h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">
            {t("superadmin.admins.removeBody", { name: confirmRemove.account?.name || confirmRemove.email })}
          </p>
          <div className="mt-[20px] flex flex-col gap-[8px] sm:flex-row-reverse">
            <button
              type="button"
              onClick={() => remove(confirmRemove)}
              className="h-[38px] rounded-full bg-[#C0362C] px-[18px] text-sm text-white hover:opacity-90"
            >
              {t("superadmin.admins.removeConfirm")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmRemove(null)}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("superadmin.cancel")}
            </button>
          </div>
        </Modal>
      )}
    </SuperadminDashboardShell>
  );
}
