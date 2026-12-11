import { QRCodeSVG } from "qrcode.react";
import { useTranslation } from "react-i18next";
import { CalendarIcon, CheckCircleIcon, FlagIcon, XIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { useClassDate } from "@/lib/use-class-date";
import type { LearnClassItem, LearnRequest } from "./types";

/** v1's entry pass: the class on top, a tear line, then the QR code and pass number. */
export function EntryPassModal({ item, request, onClose }: { item: LearnClassItem; request: LearnRequest & { ticketId: string }; onClose: () => void }) {
	const { t } = useTranslation("common");
	const { range, startsIn } = useClassDate();
	return (
		<Modal onClose={onClose} ariaLabel={t("gigalearn.pass.title")}>
			<div className="flex items-start justify-between gap-[10px]">
				<span className="inline-flex items-center gap-[5px] rounded-full bg-brand-gold px-[12px] py-[4px] text-xs text-[#141B2E]">
					<CheckCircleIcon className="h-[12px] w-[12px]" />
					{t(request.checkedInAt ? "gigalearn.pass.checkedIn" : "gigalearn.pass.in")}
				</span>
				<button type="button" onClick={onClose} aria-label={t("gigalearn.close")} className="p-[4px] text-[#9AA3B2] hover:text-[#141B2E]">
					<XIcon className="h-[12px] w-[12px]" />
				</button>
			</div>
			<p className="mt-[14px] text-xs uppercase tracking-[0.04em] text-brand-gold-dark">{t("gigalearn.pass.eyebrow")}</p>
			<h2 className="mt-[4px] text-base font-semibold text-[#141B2E]">{item.title}</h2>
			<div className="mt-[8px] flex flex-col gap-[4px] text-xs text-[#4B5468]">
				<span className="flex items-center gap-[6px]">
					<CalendarIcon className="h-[12px] w-[12px] shrink-0 text-brand-gold-dark" />
					{range(item.startsAt, item.endsAt)}
				</span>
				{item.location && (
					<span className="flex items-center gap-[6px]">
						<FlagIcon className="h-[12px] w-[12px] shrink-0 text-brand-gold-dark" />
						{item.location}
					</span>
				)}
			</div>
			<div aria-hidden className="my-[16px] border-t-2 border-dashed border-brand-gold" />
			<div className="flex flex-col items-center">
				<div className="rounded-[16px] border border-black/[0.06] bg-white p-[14px]">
					<QRCodeSVG value={request.ticketId} size={220} level="M" marginSize={0} aria-label={t("gigalearn.pass.qr", { pass: request.ticketId })} />
				</div>
				<p className="mt-[12px] text-xs text-[#9AA3B2]">{t("gigalearn.pass.id")}</p>
				<p data-db="learn.pass" className="font-mono text-xl font-semibold tracking-[0.12em] text-[#141B2E]">
					{request.ticketId}
				</p>
				<p className="mt-[10px] text-center text-xs leading-[18px] text-[#4B5468]">
					{request.checkedInAt ? t("gigalearn.pass.done") : `${startsIn(item.startsAt)} · ${t("gigalearn.pass.hint")}`}
				</p>
			</div>
		</Modal>
	);
}
