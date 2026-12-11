import { useTranslation } from "react-i18next";
import { SearchIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { gradientFrameClass } from "@/lib/landing/form-styles";

// The pieces the superadmin's list pages share, in the style of Users.

export const adminPill = "rounded-full px-[9px] py-[3px] text-xs";
export const adminRow = "rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]";
export const adminButton =
	"flex h-[38px] shrink-0 items-center justify-center gap-[6px] rounded-full bg-brand-teal-dark px-[18px] text-sm text-white hover:opacity-90 disabled:opacity-60";
export const adminButtonOutline =
	"flex h-[38px] shrink-0 items-center justify-center gap-[6px] rounded-full border border-black/[0.1] bg-white px-[18px] text-sm text-[#141B2E] hover:bg-black/[0.03] disabled:opacity-60";
/** A small button in a row. */
export const adminRowButton =
	"shrink-0 rounded-full border border-black/[0.1] bg-white px-[12px] py-[4px] text-xs text-[#141B2E] hover:bg-black/[0.03] disabled:opacity-60";
export const adminRowButtonDanger =
	"shrink-0 rounded-full border border-[#E5484D] bg-white px-[12px] py-[4px] text-xs text-[#E5484D] hover:bg-[#FDE8E8] disabled:opacity-60";

export const PILL_TONE = {
	blue: "bg-brand-teal-soft text-brand-teal-dark",
	gold: "bg-[#FFF3D6] text-[#A67C00]",
	green: "bg-[#E7F6EC] text-[#2F9E56]",
	red: "bg-[#FDECEC] text-[#C0362C]",
	grey: "bg-[#F1F4F8] text-[#4B5468]",
} as const;
export type PillTone = keyof typeof PILL_TONE;

export function AdminPill({ tone, children, db }: { tone: PillTone; children: React.ReactNode; db?: string }) {
	return (
		<span data-db={db} className={`${adminPill} ${PILL_TONE[tone]}`}>
			{children}
		</span>
	);
}

/** The signature white card with its gradient border. */
export function AdminCard({
	title,
	count,
	action,
	db,
	className = "",
	children,
}: {
	title?: React.ReactNode;
	count?: number;
	action?: React.ReactNode;
	/** Development-only DB map key for the title. */
	db?: string;
	className?: string;
	children: React.ReactNode;
}) {
	return (
		<div className={`${gradientFrameClass("teal")} ${className}`}>
			<div className="h-full rounded-[19px] bg-white p-[16px] sm:p-[22px]">
				{title !== undefined && (
					<div className="mb-[14px] flex flex-wrap items-center gap-[8px]">
						<p data-db={db} className="text-sm text-[#141B2E]">
							{title}
						</p>
						{count !== undefined && <span className="rounded-full bg-brand-teal-soft px-[10px] py-[3px] text-xs text-brand-teal-dark">{count}</span>}
						{action && <div className="ml-auto flex flex-wrap gap-[8px]">{action}</div>}
					</div>
				)}
				{children}
			</div>
		</div>
	);
}

export function AdminSearch({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
	return (
		<div className="flex flex-1 items-center gap-[8px] rounded-[12px] border border-black/[0.1] px-[12px] focus-within:border-brand-teal-dark">
			<SearchIcon className="h-[13px] w-[13px] shrink-0 text-[#9AA3B2]" />
			<input
				type="search"
				value={value}
				onChange={(e) => onChange(e.target.value)}
				placeholder={placeholder}
				aria-label={placeholder}
				className="h-[38px] w-full bg-transparent text-sm text-[#141B2E] outline-none placeholder:text-[#9AA3B2]"
			/>
		</div>
	);
}

export function AdminTabs<T extends string>({
	tabs,
	value,
	onChange,
}: {
	tabs: { key: T; label: string; count?: number }[];
	value: T;
	onChange: (key: T) => void;
}) {
	return (
		<div role="tablist" className="scrollbar-hide mb-[16px] flex w-fit max-w-full gap-[4px] overflow-x-auto rounded-full bg-[#F1F4F8] p-[4px]">
			{tabs.map((tab) => (
				<button
					key={tab.key}
					type="button"
					role="tab"
					aria-selected={tab.key === value}
					onClick={() => onChange(tab.key)}
					className="flex shrink-0 items-center gap-[6px] whitespace-nowrap rounded-full px-[16px] py-[8px] text-sm text-[#4B5468] transition-colors hover:bg-black/[0.03] aria-selected:bg-white aria-selected:text-[#141B2E] aria-selected:shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
				>
					{tab.label}
					{!!tab.count && <span className="rounded-full bg-brand-teal-dark px-[7px] py-[1px] text-[11px] text-white">{tab.count}</span>}
				</button>
			))}
		</div>
	);
}

/** A number with its label. */
export function AdminStat({ label, value }: { label: string; value: React.ReactNode }) {
	return (
		<div className="rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px]">
			<p className="text-xs text-[#4B5468]">{label}</p>
			<p className="mt-[4px] text-xl font-semibold text-[#141B2E]">{value}</p>
		</div>
	);
}

export function AdminEmpty({ children }: { children: React.ReactNode }) {
	return <p className="rounded-[14px] bg-[#F8FAFB] p-[16px] text-sm text-[#9AA3B2]">{children}</p>;
}

/** "Not working yet" notes, in the gold used for warnings. */
export function AdminNote({ children }: { children: React.ReactNode }) {
	return <p className="mb-[16px] rounded-[14px] border border-[#F1DFA8] bg-[#FFF9E8] p-[14px] text-xs leading-[18px] text-[#7A5B00]">{children}</p>;
}

/** A question with one action. */
export function ConfirmModal({
	title,
	body,
	confirmLabel,
	danger = false,
	pending,
	disabled = false,
	error,
	onConfirm,
	onClose,
	children,
}: {
	title: string;
	body?: React.ReactNode;
	confirmLabel: string;
	danger?: boolean;
	pending: boolean;
	disabled?: boolean;
	error?: string | null;
	onConfirm: () => void;
	onClose: () => void;
	children?: React.ReactNode;
}) {
	const { t } = useTranslation("common");
	return (
		<Modal onClose={pending ? undefined : onClose} ariaLabel={title}>
			<p className="text-sm font-semibold text-[#141B2E]">{title}</p>
			{body && <p className="mt-[4px] text-xs leading-[17px] text-[#4B5468]">{body}</p>}
			{children && <div className="mt-[12px] flex flex-col gap-[12px]">{children}</div>}
			{error && <p className="mt-[8px] text-xs text-red-500">{error}</p>}
			<div className="mt-[14px] flex gap-[8px]">
				<button
					type="button"
					disabled={pending || disabled}
					onClick={onConfirm}
					className={`flex h-[40px] flex-1 items-center justify-center rounded-full text-sm text-white hover:opacity-90 disabled:opacity-60 ${
						danger ? "bg-[#E5484D]" : "bg-brand-teal-dark"
					}`}
				>
					{confirmLabel}
				</button>
				<button
					type="button"
					disabled={pending}
					onClick={onClose}
					className="flex h-[40px] flex-1 items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03]"
				>
					{t("superadmin.cancel")}
				</button>
			</div>
		</Modal>
	);
}
