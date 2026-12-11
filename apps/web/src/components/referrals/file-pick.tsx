import { useId } from "react";
import { PaperclipIcon, XIcon } from "@/components/landing/icons";

/** A one-file picker: a dashed button, then the file's name. */
export function FilePick({
	file,
	onChange,
	label,
	accept,
	removeLabel,
}: {
	file: File | null;
	onChange: (file: File | null) => void;
	label: string;
	accept: string;
	removeLabel: string;
}) {
	const id = useId();
	return file ? (
		<div className="flex h-[38px] items-center gap-[8px] rounded-[12px] border border-black/[0.1] px-[14px] text-sm text-[#141B2E]">
			<PaperclipIcon className="h-[14px] w-[14px] shrink-0 text-[#9AA3B2]" />
			<span className="min-w-0 flex-1 truncate">{file.name}</span>
			<button type="button" onClick={() => onChange(null)} aria-label={removeLabel} className="shrink-0 text-[#9AA3B2] hover:text-[#141B2E]">
				<XIcon className="h-[12px] w-[12px]" />
			</button>
		</div>
	) : (
		<label
			htmlFor={id}
			className="flex h-[38px] cursor-pointer items-center justify-center gap-[8px] rounded-[12px] border border-dashed border-black/[0.2] text-sm text-[#4B5468] hover:bg-black/[0.02]"
		>
			<PaperclipIcon className="h-[14px] w-[14px]" />
			{label}
			<input
				id={id}
				type="file"
				accept={accept}
				className="sr-only"
				onChange={(e) => {
					onChange(e.target.files?.[0] ?? null);
					e.target.value = "";
				}}
			/>
		</label>
	);
}
