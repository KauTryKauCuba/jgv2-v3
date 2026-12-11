import { LEARN_AFFILIATIONS, type LearnAffiliation } from "@jobgiga-app/api/shared/learn";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "@/components/landing/modal";
import { useClassDate } from "@/lib/use-class-date";
import { orpc } from "@/utils/orpc";
import type { LearnClassItem } from "./types";

/**
 * v1's "Request to join": are you from PETRONAS or not. (Your name, email
 * and phone come from your profile.)
 */
export function LearnJoinModal({ item, onClose, onSent }: { item: LearnClassItem; onClose: () => void; onSent: () => void }) {
	const { t } = useTranslation("common");
	const { range } = useClassDate();
	const queryClient = useQueryClient();
	const [affiliation, setAffiliation] = useState<LearnAffiliation | null>(null);
	const [error, setError] = useState<string | null>(null);
	const join = useMutation({
		...orpc.learn.requestJoin.mutationOptions(),
		meta: { suppressErrorToast: true },
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: orpc.learn.myJoinRequests.key() });
			onSent();
		},
		onError: (err) => setError(err.message),
	});
	return (
		<Modal onClose={join.isPending ? undefined : onClose} ariaLabel={t("gigalearn.join.title")}>
			<p className="text-sm font-semibold text-[#141B2E]">{t("gigalearn.join.title")}</p>
			<p className="mt-[4px] text-sm text-[#141B2E]">{item.title}</p>
			<p className="text-xs text-[#4B5468]">{[range(item.startsAt, item.endsAt), item.location].filter(Boolean).join(" · ")}</p>
			<fieldset className="mt-[16px]">
				<legend className="text-xs text-[#4B5468]">
					{t("gigalearn.join.affiliation")} <span className="text-red-500">*</span>
				</legend>
				<div className="mt-[8px] grid grid-cols-2 gap-[8px]">
					{LEARN_AFFILIATIONS.map((value) => (
						<label
							key={value}
							className={`flex cursor-pointer items-center gap-[8px] rounded-[12px] border p-[12px] text-sm ${
								affiliation === value ? "border-brand-gold-dark bg-brand-gold-soft text-brand-gold-dark" : "border-black/[0.1] text-[#4B5468] hover:bg-black/[0.02]"
							}`}
						>
							<input type="radio" name="affiliation" checked={affiliation === value} onChange={() => setAffiliation(value)} />
							{t(`gigalearn.affiliations.${value}`)}
						</label>
					))}
				</div>
			</fieldset>
			<p className="mt-[12px] text-xs leading-[17px] text-[#9AA3B2]">{t("gigalearn.join.hint")}</p>
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			<div className="mt-[16px] flex gap-[8px]">
				<button
					type="button"
					disabled={!affiliation || join.isPending}
					onClick={() => affiliation && join.mutate({ classId: item.id, affiliation })}
					className="flex h-[40px] flex-1 items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] hover:opacity-90 disabled:opacity-60"
				>
					{t("gigalearn.join.send")}
				</button>
				<button
					type="button"
					disabled={join.isPending}
					onClick={onClose}
					className="flex h-[40px] flex-1 items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03]"
				>
					{t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}
