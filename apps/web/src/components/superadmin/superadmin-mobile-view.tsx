import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DateTimeField, toLocalDateTime } from "@/components/form/date-time-field";
import { Dropdown } from "@/components/landing/dropdown";
import { Field } from "@/components/landing/field";
import { Modal } from "@/components/landing/modal";
import { Switch } from "@/components/landing/switch";
import { inputClass, textareaClass } from "@/lib/landing/form-styles";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { ImagePick } from "./image-pick";
import { SuperadminDashboardShell, SuperadminPageMessage } from "./superadmin-dashboard-shell";
import {
	AdminCard,
	AdminEmpty,
	AdminPill,
	AdminTabs,
	adminButton,
	adminButtonOutline,
	adminRow,
	adminRowButton,
	adminRowButtonDanger,
	ConfirmModal,
	type PillTone,
} from "./superadmin-ui";

type Flag = Awaited<ReturnType<typeof orpc.mobileConfig.list.call>>[number];
type Content = Awaited<ReturnType<typeof orpc.mobileConfig.popupList.call>>[number];
const VALUE_TYPES = ["boolean", "string", "number", "json"] as const;
type ValueType = (typeof VALUE_TYPES)[number];
const STATUSES = ["draft", "published", "cancelled"] as const;
const FREQUENCIES = ["once", "session", "always"] as const;
const TONE: Record<string, PillTone> = { draft: "grey", published: "green", cancelled: "red" };
const quiet = { meta: { suppressErrorToast: true } };

/** v1's admin mobile-config: the phone app's switches, popups and banners. */
export function SuperadminMobileView() {
	const { t } = useTranslation("common");
	const [tab, setTab] = useState<"flags" | "popups" | "banners">("flags");
	return (
		<SuperadminDashboardShell active="mobile" heading={t("superadmin.nav.mobile")} subheading={t("superadmin.mobile.subheading")}>
			<AdminTabs
				value={tab}
				onChange={setTab}
				tabs={(["flags", "popups", "banners"] as const).map((key) => ({ key, label: t(`superadmin.mobile.tabs.${key}`) }))}
			/>
			{tab === "flags" ? <Flags /> : <ContentList key={tab} kind={tab === "popups" ? "popup" : "banner"} />}
		</SuperadminDashboardShell>
	);
}

// ── Switches (v1's feature flags) ───────────────────────────────────────────

function Flags() {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const query = useQuery({ ...orpc.mobileConfig.list.queryOptions(), ...quiet, staleTime: 0 });
	const [editing, setEditing] = useState<Flag | "new" | null>(null);
	const [deleting, setDeleting] = useState<Flag | null>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.mobileConfig.list.key() });
	const toggle = useMutation({ ...orpc.mobileConfig.update.mutationOptions(), onSuccess: refresh });
	const remove = useMutation({
		...orpc.mobileConfig.delete.mutationOptions(),
		onSuccess: async () => {
			setDeleting(null);
			await refresh();
		},
	});
	if (query.isPending) return <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>;
	if (query.isError) return <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>;
	return (
		<>
			<AdminCard
				title={t("superadmin.mobile.tabs.flags")}
				count={query.data.length}
				db="admin.mobile.flags"
				action={
					<button type="button" onClick={() => setEditing("new")} className={`${adminButton} h-[32px] px-[14px] text-xs`}>
						{t("superadmin.mobile.addFlag")}
					</button>
				}
			>
				{query.data.length === 0 ? (
					<AdminEmpty>{t("superadmin.mobile.flagsEmpty")}</AdminEmpty>
				) : (
					<ul className="flex flex-col gap-[8px]">
						{query.data.map((f) => (
							<li key={f.id} className={`flex flex-wrap items-center gap-[10px] ${adminRow}`}>
								<div className="min-w-[180px] flex-1">
									<p className="text-sm text-[#141B2E]">{f.label}</p>
									<p className="truncate text-xs text-[#9AA3B2]">
										<code>{f.key}</code>
										{f.valueType !== "boolean" && f.value ? ` = ${f.value}` : ""}
										{f.description ? ` · ${f.description}` : ""}
									</p>
								</div>
								{f.valueType === "boolean" ? (
									<Switch
										on={f.enabled}
										accent="teal"
										label={f.label}
										disabled={toggle.isPending}
										onChange={() => toggle.mutate({ id: f.id, enabled: !f.enabled })}
									/>
								) : (
									<AdminPill tone="grey">{t(`superadmin.mobile.valueTypes.${f.valueType}`)}</AdminPill>
								)}
								<button type="button" onClick={() => setEditing(f)} className={adminRowButton}>
									{t("superadmin.edit")}
								</button>
								<button type="button" onClick={() => setDeleting(f)} className={adminRowButtonDanger}>
									{t("superadmin.delete")}
								</button>
							</li>
						))}
					</ul>
				)}
			</AdminCard>
			{editing && <FlagModal flag={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
			{deleting && (
				<ConfirmModal
					title={t("superadmin.mobile.deleteTitle", { name: deleting.label })}
					body={t("superadmin.mobile.deleteFlagBody")}
					confirmLabel={t("superadmin.delete")}
					danger
					pending={remove.isPending}
					onConfirm={() => remove.mutate({ id: deleting.id })}
					onClose={() => setDeleting(null)}
				/>
			)}
		</>
	);
}

function FlagModal({ flag, onClose, onSaved }: { flag: Flag | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
	const { t } = useTranslation("common");
	const [key, setKey] = useState(flag?.key ?? "");
	const [label, setLabel] = useState(flag?.label ?? "");
	const [description, setDescription] = useState(flag?.description ?? "");
	const [type, setType] = useState<ValueType>((flag?.valueType as ValueType) ?? "boolean");
	const [value, setValue] = useState(flag?.value ?? "");
	const [error, setError] = useState<string | null>(null);
	const options = {
		...quiet,
		onSuccess: async () => {
			onClose();
			await onSaved();
		},
		onError: (err: Error) => setError(err.message),
	};
	const create = useMutation({ ...orpc.mobileConfig.create.mutationOptions(), ...options });
	const update = useMutation({ ...orpc.mobileConfig.update.mutationOptions(), ...options });
	const pending = create.isPending || update.isPending;
	const input = inputClass("teal");
	const title = flag ? t("superadmin.mobile.editFlag") : t("superadmin.mobile.addFlag");
	return (
		<ConfirmModal
			title={title}
			confirmLabel={t("referrals.save")}
			pending={pending}
			disabled={!label.trim() || !key.trim()}
			error={error}
			onConfirm={() => {
				setError(null);
				const fields = { label, description, valueType: type, value: type === "boolean" ? undefined : value };
				if (flag) update.mutate({ id: flag.id, ...fields });
				else create.mutate({ key, ...fields });
			}}
			onClose={onClose}
		>
			<Field label={t("superadmin.mobile.fields.label")} htmlFor="flag-label" required>
				<input id="flag-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} className={input} />
			</Field>
			<Field label={t("superadmin.mobile.fields.key")} htmlFor="flag-key" required>
				<input
					id="flag-key"
					value={key}
					disabled={!!flag}
					onChange={(e) => setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]+/g, "_"))}
					maxLength={80}
					placeholder="show_new_home"
					className={input}
				/>
			</Field>
			<Field label={t("superadmin.mobile.fields.description")} htmlFor="flag-description">
				<input id="flag-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} className={input} />
			</Field>
			<Field label={t("superadmin.mobile.fields.valueType")} htmlFor="flag-type">
				<Dropdown
					id="flag-type"
					label={t("superadmin.mobile.fields.valueType")}
					value={type}
					onChange={setType}
					options={VALUE_TYPES.map((v) => ({ value: v, label: t(`superadmin.mobile.valueTypes.${v}`) }))}
				/>
			</Field>
			{type !== "boolean" && (
				<Field label={t("superadmin.mobile.fields.value")} htmlFor="flag-value">
					<textarea id="flag-value" value={value} onChange={(e) => setValue(e.target.value)} rows={type === "json" ? 4 : 1} maxLength={5000} className={textareaClass("teal")} />
				</Field>
			)}
		</ConfirmModal>
	);
}

// ── Popups and banners ──────────────────────────────────────────────────────

const CALLS = {
	popup: {
		list: orpc.mobileConfig.popupList,
		create: orpc.mobileConfig.popupCreate,
		update: orpc.mobileConfig.popupUpdate,
		delete: orpc.mobileConfig.popupDelete,
	},
	banner: {
		list: orpc.mobileConfig.bannerList,
		create: orpc.mobileConfig.bannerCreate,
		update: orpc.mobileConfig.bannerUpdate,
		delete: orpc.mobileConfig.bannerDelete,
	},
} as const;
type ContentKind = keyof typeof CALLS;

function ContentList({ kind }: { kind: ContentKind }) {
	const { t } = useTranslation("common");
	const { dateTime } = useDateFormat();
	const queryClient = useQueryClient();
	const calls = CALLS[kind];
	const query = useQuery({ ...calls.list.queryOptions(), ...quiet, staleTime: 0 });
	const [editing, setEditing] = useState<Content | "new" | null>(null);
	const [deleting, setDeleting] = useState<Content | null>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: calls.list.key() });
	const remove = useMutation({
		...calls.delete.mutationOptions(),
		onSuccess: async () => {
			setDeleting(null);
			await refresh();
		},
	});
	if (query.isPending) return <SuperadminPageMessage>{t("nav.loading")}</SuperadminPageMessage>;
	if (query.isError) return <SuperadminPageMessage error>{t("superadmin.loadError")}</SuperadminPageMessage>;
	return (
		<>
			<AdminCard
				title={t(`superadmin.mobile.tabs.${kind}s`)}
				count={query.data.length}
				db={`admin.mobile.${kind}s`}
				action={
					<button type="button" onClick={() => setEditing("new")} className={`${adminButton} h-[32px] px-[14px] text-xs`}>
						{t(`superadmin.mobile.add.${kind}`)}
					</button>
				}
			>
				{query.data.length === 0 ? (
					<AdminEmpty>{t(`superadmin.mobile.empty.${kind}`)}</AdminEmpty>
				) : (
					<ul className="flex flex-col gap-[8px]">
						{query.data.map((c) => (
							<li key={c.id} className={`flex flex-wrap items-center gap-[12px] ${adminRow}`}>
								{c.imageUrl && <img src={c.imageUrl} alt="" className="h-[44px] w-[70px] shrink-0 rounded-[8px] object-cover" />}
								<div className="min-w-[180px] flex-1">
									<p className="truncate text-sm text-[#141B2E]">{c.title}</p>
									<p className="text-xs text-[#9AA3B2]">
										{[
											kind === "popup" && c.displayFrequency ? t(`superadmin.mobile.frequencies.${c.displayFrequency}`) : null,
											c.startsAt ? t("superadmin.mobile.from", { when: dateTime(c.startsAt) }) : null,
											c.endsAt ? t("superadmin.mobile.until", { when: dateTime(c.endsAt) }) : null,
											c.priority ? t("superadmin.mobile.priority", { value: c.priority }) : null,
										]
											.filter(Boolean)
											.join(" · ")}
									</p>
								</div>
								<AdminPill tone={TONE[c.status] ?? "grey"}>{t(`superadmin.mobile.statuses.${c.status}`)}</AdminPill>
								<button type="button" onClick={() => setEditing(c)} className={adminRowButton}>
									{t("superadmin.edit")}
								</button>
								<button type="button" onClick={() => setDeleting(c)} className={adminRowButtonDanger}>
									{t("superadmin.delete")}
								</button>
							</li>
						))}
					</ul>
				)}
			</AdminCard>
			{editing && <ContentModal kind={kind} content={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
			{deleting && (
				<ConfirmModal
					title={t("superadmin.mobile.deleteTitle", { name: deleting.title })}
					body={t("superadmin.mobile.deleteContentBody")}
					confirmLabel={t("superadmin.delete")}
					danger
					pending={remove.isPending}
					onConfirm={() => remove.mutate({ id: deleting.id })}
					onClose={() => setDeleting(null)}
				/>
			)}
		</>
	);
}

function ContentModal({ kind, content, onClose, onSaved }: { kind: ContentKind; content: Content | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
	const { t } = useTranslation("common");
	const calls = CALLS[kind];
	const [form, setForm] = useState({
		title: content?.title ?? "",
		description: content?.description ?? "",
		ctaLabel: content?.ctaLabel ?? "",
		ctaUrl: content?.ctaUrl ?? "",
		startsAt: toLocalDateTime(content?.startsAt),
		endsAt: toLocalDateTime(content?.endsAt),
		priority: String(content?.priority ?? 0),
	});
	const [status, setStatus] = useState<(typeof STATUSES)[number]>((content?.status as (typeof STATUSES)[number]) ?? "draft");
	const [frequency, setFrequency] = useState<(typeof FREQUENCIES)[number]>((content?.displayFrequency as (typeof FREQUENCIES)[number]) ?? "once");
	const [image, setImage] = useState<File | null>(null);
	const [imageRemoved, setImageRemoved] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
	const options = {
		...quiet,
		onSuccess: async () => {
			onClose();
			await onSaved();
		},
		onError: (err: Error) => setError(err.message),
	};
	const create = useMutation({ ...calls.create.mutationOptions(), ...options });
	const update = useMutation({ ...calls.update.mutationOptions(), ...options });
	const pending = create.isPending || update.isPending;
	function save() {
		setError(null);
		const input = {
			title: form.title,
			description: form.description,
			ctaLabel: form.ctaLabel,
			ctaUrl: form.ctaUrl,
			status,
			displayFrequency: kind === "popup" ? frequency : undefined,
			startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
			endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
			priority: Math.round(Number(form.priority)) || 0,
			image: image ?? undefined,
			removeImage: imageRemoved && !image,
		};
		if (content) update.mutate({ id: content.id, ...input });
		else create.mutate(input);
	}
	const input = inputClass("teal");
	const heading = content ? t(`superadmin.mobile.editContent.${kind}`) : t(`superadmin.mobile.add.${kind}`);
	return (
		<Modal large onClose={pending ? undefined : onClose} ariaLabel={heading}>
			<p className="text-base font-semibold text-[#141B2E]">{heading}</p>
			<div className="mt-[16px] grid grid-cols-1 gap-[12px] sm:grid-cols-2">
				<Field label={t("superadmin.mobile.fields.title")} htmlFor="mc-title" required className="sm:col-span-2">
					<input id="mc-title" value={form.title} onChange={set("title")} maxLength={200} className={input} />
				</Field>
				<Field label={t("superadmin.mobile.fields.text")} htmlFor="mc-description" className="sm:col-span-2">
					<textarea id="mc-description" value={form.description} onChange={set("description")} rows={3} maxLength={1000} className={textareaClass("teal")} />
				</Field>
				<Field label={t("superadmin.mobile.fields.image")} htmlFor="mc-image" className="sm:col-span-2">
					<ImagePick
						file={image}
						url={imageRemoved ? null : (content?.imageUrl ?? null)}
						label={t("superadmin.mobile.fields.chooseImage")}
						onFile={(f) => setImage(f)}
						onRemove={() => {
							setImage(null);
							setImageRemoved(true);
						}}
					/>
				</Field>
				<Field label={t("superadmin.mobile.fields.ctaLabel")} htmlFor="mc-cta">
					<input id="mc-cta" value={form.ctaLabel} onChange={set("ctaLabel")} maxLength={60} className={input} />
				</Field>
				<Field label={t("superadmin.mobile.fields.ctaUrl")} htmlFor="mc-url">
					<input id="mc-url" type="url" value={form.ctaUrl} onChange={set("ctaUrl")} maxLength={500} placeholder="https://" className={input} />
				</Field>
				<Field label={t("superadmin.mobile.fields.startsAt")} htmlFor="mc-starts" className="sm:col-span-2">
					<DateTimeField id="mc-starts" value={form.startsAt} onChange={(startsAt) => setForm({ ...form, startsAt })} />
				</Field>
				<Field label={t("superadmin.mobile.fields.endsAt")} htmlFor="mc-ends" className="sm:col-span-2">
					<DateTimeField id="mc-ends" value={form.endsAt} defaultTime="23:45" onChange={(endsAt) => setForm({ ...form, endsAt })} />
				</Field>
				<Field label={t("superadmin.leads.status")} htmlFor="mc-status">
					<Dropdown
						id="mc-status"
						label={t("superadmin.leads.status")}
						value={status}
						onChange={setStatus}
						openUpward
						options={STATUSES.map((value) => ({ value, label: t(`superadmin.mobile.statuses.${value}`) }))}
					/>
				</Field>
				{kind === "popup" && (
					<Field label={t("superadmin.mobile.fields.frequency")} htmlFor="mc-frequency">
						<Dropdown
							id="mc-frequency"
							label={t("superadmin.mobile.fields.frequency")}
							value={frequency}
							onChange={setFrequency}
							openUpward
							options={FREQUENCIES.map((value) => ({ value, label: t(`superadmin.mobile.frequencies.${value}`) }))}
						/>
					</Field>
				)}
				<Field label={t("superadmin.mobile.fields.priority")} htmlFor="mc-priority">
					<input id="mc-priority" type="number" value={form.priority} onChange={set("priority")} className={input} />
				</Field>
			</div>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			<div className="mt-[16px] flex gap-[8px]">
				<button type="button" disabled={!form.title.trim() || pending} onClick={save} className={`${adminButton} flex-1`}>
					{t("referrals.save")}
				</button>
				<button type="button" disabled={pending} onClick={onClose} className={`${adminButtonOutline} flex-1`}>
					{t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}
