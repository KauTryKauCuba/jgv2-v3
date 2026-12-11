import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ImageIcon } from "@/components/landing/icons";

/** A picture to upload, with a preview: the new one, or the one it already has. */
export function ImagePick({
	file,
	url,
	onFile,
	onRemove,
	label,
	className = "aspect-[16/9] w-full max-w-[260px]",
}: {
	file: File | null;
	/** The picture it has now (null = none, or it's being removed). */
	url: string | null;
	onFile: (file: File) => void;
	onRemove: () => void;
	label: string;
	className?: string;
}) {
	const { t } = useTranslation("common");
	const id = useId();
	const [preview, setPreview] = useState<string | null>(null);
	useEffect(() => {
		if (!file) {
			setPreview(null);
			return;
		}
		const next = URL.createObjectURL(file);
		setPreview(next);
		return () => URL.revokeObjectURL(next);
	}, [file]);
	const shown = preview ?? url;
	return (
		<div className="flex flex-col items-start gap-[6px]">
			<label
				htmlFor={id}
				className={`flex cursor-pointer items-center justify-center overflow-hidden rounded-[12px] border border-dashed border-black/[0.2] bg-[#F8FAFB] text-xs text-[#4B5468] hover:bg-[#F1F4F8] ${className}`}
			>
				{shown ? (
					<img src={shown} alt={label} className="h-full w-full object-cover" />
				) : (
					<span className="flex flex-col items-center gap-[4px] p-[6px] text-center">
						<ImageIcon className="h-[16px] w-[16px] text-[#9AA3B2]" />
						{label}
					</span>
				)}
				<input
					id={id}
					type="file"
					accept="image/png,image/jpeg,image/webp"
					className="sr-only"
					aria-label={label}
					onChange={(e) => {
						const picked = e.target.files?.[0];
						if (picked) onFile(picked);
						e.target.value = "";
					}}
				/>
			</label>
			{shown && (
				<button type="button" onClick={onRemove} className="text-xs text-[#E5484D] hover:underline">
					{t("superadmin.imagePick.remove")}
				</button>
			)}
		</div>
	);
}
