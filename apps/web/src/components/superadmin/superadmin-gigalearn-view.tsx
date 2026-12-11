import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon, StackIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { Switch } from "@/components/landing/switch";
import { inputClass } from "@/lib/landing/form-styles";
import { useClassDate } from "@/lib/use-class-date";
import { orpc } from "@/utils/orpc";
import { LearnCheckIn } from "./learn-check-in";
import { LearnClassModal } from "./learn-class-modal";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import { AdminCard, AdminPill, AdminStat, AdminTabs, adminButton, adminButtonOutline, adminRow, adminRowButtonDanger } from "./superadmin-ui";

type Category = Awaited<ReturnType<typeof orpc.learn.adminCategories.call>>[number];
const quiet = { meta: { suppressErrorToast: true } };

/** v1's admin jobgiga-learn: GigaLearn's classes, categories and who's coming. */
export function SuperadminGigalearnView() {
	const { t } = useTranslation("common");
	const { range } = useClassDate();
	const queryClient = useQueryClient();
	const classesQuery = useQuery({ ...orpc.learn.adminList.queryOptions({ input: {} }), ...quiet, staleTime: 0 });
	const categoriesQuery = useQuery({ ...orpc.learn.adminCategories.queryOptions(), ...quiet, staleTime: 0 });
	const joinStats = useQuery({ ...orpc.learn.adminJoinStats.queryOptions(), ...quiet, staleTime: 0 });
	const banner = useQuery({ ...orpc.learn.profileBanner.queryOptions(), ...quiet, staleTime: 0 });
	const [category, setCategory] = useState("all");
	const [adding, setAdding] = useState(false);
	const [managing, setManaging] = useState(false);
	const [checkingIn, setCheckingIn] = useState(false);
	const setBanner = useMutation({
		...orpc.learn.adminSetProfileBanner.mutationOptions(),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.learn.profileBanner.key() }),
	});
	const classes = classesQuery.data ?? [];
	const categories = categoriesQuery.data ?? [];
	const names = new Map(categories.map((c) => [c.id, c.name]));
	const active = category === "all" || names.has(category) ? category : "all";
	const visible = classes.filter((c) => active === "all" || c.category === active);

	return (
		<SuperadminDashboardShell
			active="gigalearn"
			heading={t("superadmin.nav.gigalearn")}
			subheading={t("superadmin.gigalearn.subheading")}
			headerAction={
				<div className="flex flex-wrap gap-[8px]">
					<button type="button" onClick={() => setCheckingIn(true)} className={adminButtonOutline}>
						{t("superadmin.gigalearn.checkIn")}
					</button>
					<button type="button" onClick={() => setAdding(true)} className={adminButton}>
						{t("superadmin.gigalearn.addClass")}
					</button>
				</div>
			}
		>
			{classesQuery.isPending || categoriesQuery.isPending ? (
				<SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>
			) : classesQuery.isError || categoriesQuery.isError ? (
				<SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>
			) : (
				<>
					<div className="mb-[16px] grid grid-cols-2 gap-[10px] sm:grid-cols-3">
						<AdminStat label={t("superadmin.gigalearn.stats.classes")} value={classes.length} />
						<AdminStat label={t("superadmin.gigalearn.stats.published")} value={classes.filter((c) => c.status === "published").length} />
						<AdminStat label={t("superadmin.gigalearn.stats.waiting")} value={joinStats.data?.pending ?? 0} />
					</div>
					<div className="mb-[16px]">
						<AdminCard>
							<div className="flex items-center gap-[14px]">
								<div className="min-w-0 flex-1">
									<p data-db="admin.gigalearn.banner" className="text-sm text-[#141B2E]">
										{t("superadmin.gigalearn.banner")}
									</p>
									<p className="mt-[2px] text-xs text-[#4B5468]">{t("superadmin.gigalearn.bannerHint")}</p>
								</div>
								<Switch
									on={banner.data?.enabled ?? false}
									accent="teal"
									label={t("superadmin.gigalearn.banner")}
									disabled={setBanner.isPending || !banner.data}
									onChange={() => setBanner.mutate({ enabled: !banner.data?.enabled })}
								/>
							</div>
						</AdminCard>
					</div>
					<AdminTabs
						value={active}
						onChange={setCategory}
						tabs={[{ key: "all", label: t("superadmin.gigalearn.allCategories") }, ...categories.map((c) => ({ key: c.id, label: c.name }))]}
					/>
					<AdminCard
						title={active === "all" ? t("superadmin.gigalearn.classesTitle") : names.get(active)}
						count={visible.length}
						db="admin.gigalearn.classes"
						action={
							<button type="button" onClick={() => setManaging(true)} className={`${adminButtonOutline} h-[32px] px-[14px] text-xs`}>
								{t("superadmin.gigalearn.manageCategories")}
							</button>
						}
					>
						{visible.length === 0 ? (
							<p className="text-sm text-[#9AA3B2]">{t("superadmin.gigalearn.empty")}</p>
						) : (
							<ul className="flex flex-col gap-[8px]">
								{visible.map((c) => {
									const waiting = joinStats.data?.byClass[c.id] ?? 0;
									return (
										<li key={c.id}>
											<Link
												to="/superadmin/gigalearn/$classId"
												params={{ classId: c.id }}
												className={`flex flex-wrap items-center gap-[12px] hover:bg-[#F1F4F8] ${adminRow}`}
											>
												{c.imageUrl ? (
													<img src={c.imageUrl} alt="" className="h-[48px] w-[72px] shrink-0 rounded-[8px] object-cover" />
												) : (
													<span className="flex h-[48px] w-[72px] shrink-0 items-center justify-center rounded-[8px] bg-brand-teal-soft text-brand-teal-dark">
														<StackIcon className="h-[18px] w-[18px]" />
													</span>
												)}
												<div className="min-w-[180px] flex-1">
													<p className="truncate text-sm text-[#141B2E]">{c.title}</p>
													<p className="truncate text-xs text-[#9AA3B2]">
														{[names.get(c.category) ?? c.category, range(c.startsAt, c.endsAt), c.location].filter(Boolean).join(" · ")}
													</p>
												</div>
												{waiting > 0 && <AdminPill tone="gold">{t("superadmin.gigalearn.waiting", { count: waiting })}</AdminPill>}
												<AdminPill tone={c.status === "published" ? "green" : "grey"}>{t(`superadmin.gigalearn.statuses.${c.status}`)}</AdminPill>
											</Link>
										</li>
									);
								})}
							</ul>
						)}
					</AdminCard>
				</>
			)}
			{adding && <LearnClassModal item={null} category={active === "all" ? undefined : active} onClose={() => setAdding(false)} />}
			{managing && <CategoriesModal categories={categories} onClose={() => setManaging(false)} />}
			{checkingIn && (
				<Modal large onClose={() => setCheckingIn(false)} ariaLabel={t("superadmin.gigalearn.checkIn")}>
					<p className="mb-[14px] text-base font-semibold text-[#141B2E]">{t("superadmin.gigalearn.checkIn")}</p>
					<LearnCheckIn />
					<button type="button" onClick={() => setCheckingIn(false)} className={`${adminButtonOutline} mt-[16px] w-full`}>
						{t("superadmin.gigalearn.done")}
					</button>
				</Modal>
			)}
		</SuperadminDashboardShell>
	);
}

/** v1's categories dialog: rename, hide, reorder, add and delete. */
function CategoriesModal({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const [names, setNames] = useState<Record<string, string>>({});
	const [newName, setNewName] = useState("");
	const [error, setError] = useState<string | null>(null);
	const options = {
		...quiet,
		onSuccess: async () => {
			setError(null);
			await queryClient.invalidateQueries({ queryKey: orpc.learn.key() });
		},
		onError: (err: Error) => setError(err.message),
	};
	const create = useMutation({ ...orpc.learn.adminCreateCategory.mutationOptions(), ...options });
	const update = useMutation({ ...orpc.learn.adminUpdateCategory.mutationOptions(), ...options });
	const reorder = useMutation({ ...orpc.learn.adminReorderCategories.mutationOptions(), ...options });
	const remove = useMutation({ ...orpc.learn.adminDeleteCategory.mutationOptions(), ...options });
	const pending = create.isPending || update.isPending || reorder.isPending || remove.isPending;
	function move(index: number, by: -1 | 1) {
		const ids = categories.map((c) => c.id);
		const [id] = ids.splice(index, 1);
		ids.splice(index + by, 0, id!);
		reorder.mutate({ ids });
	}
	function rename(c: Category) {
		const name = names[c.id]?.trim();
		if (name && name !== c.name) update.mutate({ id: c.id, name, isPublic: c.isPublic });
	}
	return (
		<Modal large onClose={pending ? undefined : onClose} ariaLabel={t("superadmin.gigalearn.manageCategories")}>
			<p className="text-base font-semibold text-[#141B2E]">{t("superadmin.gigalearn.manageCategories")}</p>
			<p className="mt-[2px] text-xs text-[#4B5468]">{t("superadmin.gigalearn.categoriesHint")}</p>
			<ul className="mt-[14px] flex flex-col gap-[8px]">
				{categories.map((c, i) => (
					<li key={c.id} className={`flex items-center gap-[8px] ${adminRow}`}>
						<div className="flex flex-col">
							<button type="button" disabled={i === 0 || pending} onClick={() => move(i, -1)} aria-label={t("superadmin.gigalearn.moveUp")} className="text-[#9AA3B2] hover:text-[#141B2E] disabled:opacity-30">
								<ChevronDownIcon className="h-[12px] w-[12px] rotate-180" />
							</button>
							<button
								type="button"
								disabled={i === categories.length - 1 || pending}
								onClick={() => move(i, 1)}
								aria-label={t("superadmin.gigalearn.moveDown")}
								className="text-[#9AA3B2] hover:text-[#141B2E] disabled:opacity-30"
							>
								<ChevronDownIcon className="h-[12px] w-[12px]" />
							</button>
						</div>
						<input
							value={names[c.id] ?? c.name}
							onChange={(e) => setNames({ ...names, [c.id]: e.target.value })}
							onBlur={() => rename(c)}
							onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
							maxLength={60}
							aria-label={t("superadmin.gigalearn.categoryName")}
							className={`${inputClass("teal")} min-w-0 flex-1`}
						/>
						<label className="flex shrink-0 items-center gap-[6px] text-xs text-[#4B5468]">
							<Switch
								on={c.isPublic}
								accent="teal"
								label={t("superadmin.gigalearn.shown", { name: c.name })}
								disabled={pending}
								onChange={() => update.mutate({ id: c.id, name: names[c.id]?.trim() || c.name, isPublic: !c.isPublic })}
							/>
						</label>
						<button type="button" disabled={pending} onClick={() => remove.mutate({ id: c.id })} className={adminRowButtonDanger}>
							{t("superadmin.delete")}
						</button>
					</li>
				))}
			</ul>
			<form
				className="mt-[12px] flex gap-[8px]"
				onSubmit={(e) => {
					e.preventDefault();
					if (!newName.trim()) return;
					create.mutate({ name: newName }, { onSuccess: () => setNewName("") });
				}}
			>
				<input
					value={newName}
					onChange={(e) => setNewName(e.target.value)}
					maxLength={60}
					placeholder={t("superadmin.gigalearn.newCategory")}
					aria-label={t("superadmin.gigalearn.newCategory")}
					className={inputClass("teal")}
				/>
				<button type="submit" disabled={!newName.trim() || pending} className={adminButton}>
					{t("superadmin.gigalearn.addCategory")}
				</button>
			</form>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			<button type="button" disabled={pending} onClick={onClose} className={`${adminButtonOutline} mt-[16px] w-full`}>
				{t("superadmin.gigalearn.done")}
			</button>
		</Modal>
	);
}
