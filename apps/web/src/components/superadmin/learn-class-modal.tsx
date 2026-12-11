import { LEARN_LEVELS, LEARN_MAX_SPEAKERS, type LearnLevel } from "@jobgiga-app/api/shared/learn";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DateTimeField } from "@/components/form/date-time-field";
import { Dropdown } from "@/components/landing/dropdown";
import { Field } from "@/components/landing/field";
import { Modal } from "@/components/landing/modal";
import { inputClass, textareaClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";
import { ImagePick } from "./image-pick";
import { adminButton, adminButtonOutline, adminRow, adminRowButton, adminRowButtonDanger } from "./superadmin-ui";

export type LearnClass = Awaited<ReturnType<typeof orpc.learn.adminList.call>>[number];
type Speaker = { key: string; id?: string; name: string; title: string; url: string | null; photo: File | null; removePhoto: boolean };
type Picture = { file: File | null; url: string | null; removed: boolean };

const picture = (url: string | null | undefined): Picture => ({ file: null, url: url ?? null, removed: false });

/** v1's class form: add one, or edit one. */
export function LearnClassModal({ item, category, onClose }: { item: LearnClass | null; category?: string; onClose: () => void }) {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const categories = useQuery(orpc.learn.adminCategories.queryOptions());
	const [form, setForm] = useState({
		title: item?.title ?? "",
		description: item?.description ?? "",
		location: item?.location ?? "",
		startsAt: item?.startsAt ?? "",
		endsAt: item?.endsAt ?? "",
		providerName: item?.providerName ?? "",
		duration: item?.duration ?? "",
		badge: item?.badge ?? "",
		price: item?.priceSen ? String(item.priceSen / 100) : "",
	});
	const [chosenCategory, setChosenCategory] = useState(item?.category ?? category ?? "");
	const [level, setLevel] = useState<LearnLevel | "">((item?.level as LearnLevel | null) ?? "");
	const [image, setImage] = useState(picture(item?.imageUrl));
	const [logo, setLogo] = useState(picture(item?.providerLogoUrl));
	const [speakers, setSpeakers] = useState<Speaker[]>(() =>
		(item?.speakers ?? []).map((s) => ({ key: s.id, id: s.id, name: s.name, title: s.title ?? "", url: s.photoUrl, photo: null, removePhoto: false })),
	);
	const [error, setError] = useState<string | null>(null);
	const categoryId = chosenCategory || categories.data?.[0]?.id || "";
	const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
	const setSpeaker = (key: string, values: Partial<Speaker>) => setSpeakers(speakers.map((s) => (s.key === key ? { ...s, ...values } : s)));
	const options = {
		meta: { suppressErrorToast: true },
		onSuccess: async () => {
			onClose();
			await queryClient.invalidateQueries({ queryKey: orpc.learn.key() });
		},
		onError: (err: Error) => setError(err.message),
	};
	const create = useMutation({ ...orpc.learn.adminCreate.mutationOptions(), ...options });
	const update = useMutation({ ...orpc.learn.adminUpdate.mutationOptions(), ...options });
	const pending = create.isPending || update.isPending;
	const price = Number(form.price);
	const priceOk = !form.price.trim() || (Number.isFinite(price) && price >= 0);
	const ready = form.title.trim() && categoryId && priceOk && speakers.every((s) => s.name.trim());

	function save(status: "draft" | "published") {
		setError(null);
		const input = {
			category: categoryId,
			title: form.title,
			description: form.description,
			location: form.location,
			startsAt: form.startsAt || null,
			endsAt: form.endsAt || null,
			status,
			providerName: form.providerName,
			level: level || null,
			duration: form.duration,
			badge: form.badge,
			priceSen: form.price.trim() ? Math.round(price * 100) : null,
			image: image.file ?? undefined,
			removeImage: image.removed && !image.file,
			providerLogo: logo.file ?? undefined,
			removeProviderLogo: logo.removed && !logo.file,
			speakers: speakers.map((s) => ({ id: s.id, name: s.name, title: s.title, photo: s.photo ?? undefined, removePhoto: s.removePhoto && !s.photo })),
		};
		if (item) update.mutate({ id: item.id, ...input });
		else create.mutate(input);
	}

	const input = inputClass("teal");
	const heading = t(item ? "superadmin.gigalearn.editClass" : "superadmin.gigalearn.addClass");
	const pick = (value: Picture, onChange: (next: Picture) => void) => ({
		file: value.file,
		url: value.removed ? null : value.url,
		onFile: (file: File) => onChange({ ...value, file }),
		onRemove: () => onChange({ ...value, file: null, removed: true }),
	});
	return (
		<Modal large onClose={pending ? undefined : onClose} ariaLabel={heading}>
			<p className="text-base font-semibold text-[#141B2E]">{heading}</p>
			<div className="mt-[16px] grid grid-cols-1 gap-[12px] sm:grid-cols-2">
				<Field label={t("superadmin.gigalearn.fields.title")} htmlFor="lc-title" required className="sm:col-span-2" db="admin.gigalearn.class">
					<input id="lc-title" value={form.title} onChange={set("title")} maxLength={200} className={input} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.category")} htmlFor="lc-category" required>
					<Dropdown
						id="lc-category"
						label={t("superadmin.gigalearn.fields.category")}
						value={categoryId}
						onChange={setChosenCategory}
						options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
					/>
				</Field>
				<Field label={t("superadmin.gigalearn.fields.level")} htmlFor="lc-level">
					<Dropdown
						id="lc-level"
						label={t("superadmin.gigalearn.fields.level")}
						value={level}
						onChange={setLevel}
						options={[
							{ value: "" as const, label: t("superadmin.gigalearn.noLevel") },
							...LEARN_LEVELS.map((value) => ({ value, label: t(`gigalearn.levels.${value}`) })),
						]}
					/>
				</Field>
				<Field label={t("superadmin.gigalearn.fields.description")} htmlFor="lc-description" className="sm:col-span-2">
					<textarea id="lc-description" value={form.description} onChange={set("description")} rows={5} maxLength={5000} className={textareaClass("teal")} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.startsAt")} htmlFor="lc-starts" className="sm:col-span-2">
					<DateTimeField id="lc-starts" value={form.startsAt} onChange={(startsAt) => setForm({ ...form, startsAt })} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.endsAt")} htmlFor="lc-ends" className="sm:col-span-2">
					<DateTimeField id="lc-ends" value={form.endsAt} defaultTime="17:00" onChange={(endsAt) => setForm({ ...form, endsAt })} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.location")} htmlFor="lc-location" className="sm:col-span-2">
					<input id="lc-location" value={form.location} onChange={set("location")} maxLength={200} className={input} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.duration")} htmlFor="lc-duration">
					<input id="lc-duration" value={form.duration} onChange={set("duration")} maxLength={60} className={input} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.price")} htmlFor="lc-price">
					<input id="lc-price" inputMode="decimal" value={form.price} onChange={set("price")} placeholder={t("gigalearn.free")} className={input} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.badge")} htmlFor="lc-badge">
					<input id="lc-badge" value={form.badge} onChange={set("badge")} maxLength={40} className={input} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.provider")} htmlFor="lc-provider">
					<input id="lc-provider" value={form.providerName} onChange={set("providerName")} maxLength={120} className={input} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.image")} htmlFor="lc-image">
					<ImagePick {...pick(image, setImage)} label={t("superadmin.gigalearn.fields.chooseImage")} />
				</Field>
				<Field label={t("superadmin.gigalearn.fields.providerLogo")} htmlFor="lc-logo">
					<ImagePick {...pick(logo, setLogo)} label={t("superadmin.gigalearn.fields.chooseImage")} className="h-[72px] w-[72px]" />
				</Field>
			</div>

			<p className="mt-[18px] text-xs text-[#4B5468]">{t("superadmin.gigalearn.speakers")}</p>
			<div className="mt-[6px] flex flex-col gap-[8px]">
				{speakers.map((s) => (
					<div key={s.key} className={`flex items-start gap-[10px] ${adminRow}`}>
						<ImagePick
							file={s.photo}
							url={s.removePhoto ? null : s.url}
							label={t("superadmin.gigalearn.fields.photo")}
							className="h-[60px] w-[60px] !rounded-full"
							onFile={(photo) => setSpeaker(s.key, { photo })}
							onRemove={() => setSpeaker(s.key, { photo: null, removePhoto: true })}
						/>
						<div className="flex min-w-0 flex-1 flex-col gap-[6px]">
							<input
								value={s.name}
								onChange={(e) => setSpeaker(s.key, { name: e.target.value })}
								maxLength={120}
								placeholder={t("superadmin.gigalearn.fields.speakerName")}
								aria-label={t("superadmin.gigalearn.fields.speakerName")}
								className={input}
							/>
							<input
								value={s.title}
								onChange={(e) => setSpeaker(s.key, { title: e.target.value })}
								maxLength={120}
								placeholder={t("superadmin.gigalearn.fields.speakerTitle")}
								aria-label={t("superadmin.gigalearn.fields.speakerTitle")}
								className={input}
							/>
						</div>
						<button type="button" onClick={() => setSpeakers(speakers.filter((x) => x.key !== s.key))} className={adminRowButtonDanger}>
							{t("superadmin.gigalearn.removeSpeaker")}
						</button>
					</div>
				))}
				{speakers.length < LEARN_MAX_SPEAKERS && (
					<button
						type="button"
						onClick={() => setSpeakers([...speakers, { key: crypto.randomUUID(), name: "", title: "", url: null, photo: null, removePhoto: false }])}
						className={`${adminRowButton} self-start`}
					>
						{t("superadmin.gigalearn.addSpeaker")}
					</button>
				)}
			</div>

			{error && <p className="mt-[10px] text-xs text-red-500">{error}</p>}
			<div className="mt-[18px] flex flex-wrap gap-[8px]">
				<button type="button" disabled={!ready || pending} onClick={() => save("published")} className={`${adminButton} flex-1`}>
					{t(item?.status === "published" ? "referrals.save" : "superadmin.gigalearn.publish")}
				</button>
				<button type="button" disabled={!ready || pending} onClick={() => save("draft")} className={`${adminButtonOutline} flex-1`}>
					{t(item?.status === "published" ? "superadmin.gigalearn.unpublish" : "superadmin.gigalearn.saveDraft")}
				</button>
				<button type="button" disabled={pending} onClick={onClose} className={`${adminButtonOutline} flex-1`}>
					{t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}
