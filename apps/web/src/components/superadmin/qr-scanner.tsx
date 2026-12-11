import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { readQr, readQrFromFile } from "@/lib/qr-reader";
import { adminButton, adminButtonOutline } from "./superadmin-ui";

const EVERY_MS = 250;
/** The same code isn't read again for this long, so one pass isn't scanned over and over. */
const SAME_CODE_MS = 3000;

/**
 * Scans QR codes with the camera, or reads one from a photo (v1's
 * HrgigaForumQrScanner).
 */
export function QrScanner({ onScan }: { onScan: (value: string) => void }) {
	const { t } = useTranslation("common");
	const videoRef = useRef<HTMLVideoElement>(null);
	const last = useRef<{ value: string; at: number } | null>(null);
	const onScanRef = useRef(onScan);
	useEffect(() => {
		onScanRef.current = onScan;
	});
	const [stream, setStream] = useState<MediaStream | null>(null);
	const [starting, setStarting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		const video = videoRef.current;
		if (!stream || !video) return;
		video.srcObject = stream;
		void video.play().catch(() => {});
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		async function look() {
			if (stopped || !video) return;
			const value = await readQr(video, video.videoWidth, video.videoHeight).catch(() => null);
			if (stopped) return;
			if (value && !(last.current?.value === value && Date.now() - last.current.at < SAME_CODE_MS)) {
				last.current = { value, at: Date.now() };
				onScanRef.current(value);
			} else if (value) {
				last.current = { value, at: Date.now() };
			}
			timer = setTimeout(look, EVERY_MS);
		}
		void look();
		return () => {
			stopped = true;
			clearTimeout(timer);
			for (const track of stream.getTracks()) track.stop();
		};
	}, [stream]);

	async function start() {
		setError(null);
		if (!navigator.mediaDevices?.getUserMedia) {
			setError(t("superadmin.scan.noCamera"));
			return;
		}
		setStarting(true);
		try {
			setStream(await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } }));
		} catch (err) {
			const name = err instanceof DOMException ? err.name : "";
			setError(t(name === "NotAllowedError" ? "superadmin.scan.blocked" : name === "NotReadableError" ? "superadmin.scan.busy" : "superadmin.scan.noCamera"));
		} finally {
			setStarting(false);
		}
	}

	async function fromPhoto(file: File) {
		setError(null);
		const value = await readQrFromFile(file).catch(() => null);
		if (value) onScanRef.current(value);
		else setError(t("superadmin.scan.noCode"));
	}

	return (
		<div>
			<div className="relative mx-auto aspect-square w-full max-w-[300px] overflow-hidden rounded-[16px] bg-[#141B2E]">
				{stream ? (
					<>
						<video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
						<span aria-hidden className="pointer-events-none absolute inset-[14%] rounded-[16px] border-2 border-white/80" />
					</>
				) : (
					<p className="flex h-full items-center justify-center p-[20px] text-center text-xs text-white/70">{t("superadmin.scan.off")}</p>
				)}
			</div>
			{error && <p className="mt-[10px] text-center text-xs text-red-500">{error}</p>}
			<div className="mt-[12px] flex flex-wrap justify-center gap-[8px]">
				{stream ? (
					<button type="button" onClick={() => setStream(null)} className={adminButtonOutline}>
						{t("superadmin.scan.stop")}
					</button>
				) : (
					<button type="button" disabled={starting} onClick={() => void start()} className={adminButton}>
						{t("superadmin.scan.start")}
					</button>
				)}
				<label className={`${adminButtonOutline} cursor-pointer`}>
					{t("superadmin.scan.photo")}
					<input
						type="file"
						accept="image/*"
						className="sr-only"
						onChange={(e) => {
							const file = e.target.files?.[0];
							e.target.value = "";
							if (file) void fromPhoto(file);
						}}
					/>
				</label>
			</div>
		</div>
	);
}

/** Typing a code in by hand. */
export function CodeEntry({ label, pending, onSubmit }: { label: string; pending: boolean; onSubmit: (value: string) => void }) {
	const { t } = useTranslation("common");
	const [value, setValue] = useState("");
	return (
		<form
			className="flex gap-[8px]"
			onSubmit={(e) => {
				e.preventDefault();
				if (!value.trim() || pending) return;
				onSubmit(value.trim());
				setValue("");
			}}
		>
			<input
				value={value}
				onChange={(e) => setValue(e.target.value)}
				maxLength={300}
				autoComplete="off"
				placeholder={label}
				aria-label={label}
				className="h-[38px] min-w-0 flex-1 rounded-[12px] border border-black/[0.1] px-[12px] text-sm uppercase text-[#141B2E] outline-none placeholder:normal-case placeholder:text-[#9AA3B2] focus:border-brand-teal-dark"
			/>
			<button type="submit" disabled={!value.trim() || pending} className={adminButton}>
				{t("superadmin.scan.checkIn")}
			</button>
		</form>
	);
}

/** What the last scan did: green, gold or red. */
export function ScanResult({ tone, title, body }: { tone: "green" | "gold" | "red"; title: string; body?: string | null }) {
	const colors = {
		green: "border-[#BFE5CC] bg-[#E7F6EC] text-[#1F7A40]",
		gold: "border-[#F1DFA8] bg-[#FFF9E8] text-[#7A5B00]",
		red: "border-[#F2C9C5] bg-[#FDECEC] text-[#C0362C]",
	}[tone];
	return (
		<div role="status" className={`rounded-[14px] border p-[14px] text-center ${colors}`}>
			<p className="text-sm font-semibold">{title}</p>
			{body && <p className="mt-[2px] text-xs">{body}</p>}
		</div>
	);
}
