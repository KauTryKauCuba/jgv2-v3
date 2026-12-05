import {
	COVER_LETTER_LANGUAGES,
	COVER_LETTER_LENGTHS,
	COVER_LETTER_TONES,
	type CoverLetterOptions,
	DEFAULT_COVER_LETTER_OPTIONS,
	htmlToLines,
	isBlankHtml,
	MAX_JOB_POSTING_TEXT_LENGTH,
} from "@jobgiga-app/api/shared/cover-letter-options";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { JobseekerDashboardShell } from "@/components/dashboard/jobseeker-dashboard-shell";
import { RichTextEditor } from "@/components/form/rich-text-editor";
import { useRegisterUnsavedChangesGuard } from "@/components/form/unsaved-changes-guard";
import { Dropdown } from "@/components/landing/dropdown";
import { CopyIcon, TrashIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { gradientFrameClass, inputClass, textareaClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

type CoverLetterRow = {
	id: string;
	jobId: string | null;
	companyName: string;
	jobTitle: string;
	jobPostingText: string;
	content: string;
	createdAt: string;
};

// Rich-text HTML -> plain text with paragraph breaks, for "Copy".
function htmlToPlainText(html: string) {
	const doc = new DOMParser().parseFromString(
		html.replace(/<\/(p|li|h[1-6])>/gi, "</$1>\n\n").replace(/<br\s*\/?>/gi, "\n"),
		"text/html",
	);
	return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

function fileSafe(text: string, fallback: string) {
	return text.replace(/[\\/:*?"<>|]+/g, "").trim() || fallback;
}

function escapeHtml(text: string) {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// A minimal, print-friendly page wrapping the letter — used for both the
// Word download and the PDF (print) view.
function letterDocument(title: string, html: string) {
	return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font-family:Calibri,Arial,sans-serif;font-size:12pt;line-height:1.5;color:#141B2E;max-width:680px;margin:48px auto;padding:0 24px}p{margin:0 0 12pt}</style>
</head><body>${html}</body></html>`;
}

/** Lets the page's state guard the sidebar links — the guard has to be registered from inside the shell. */
function GuardRegistrar({ guard }: { guard: (proceed: () => void) => void }) {
	useRegisterUnsavedChangesGuard(guard);
	return null;
}

function OptionsRow({
	options,
	onChange,
	idPrefix,
}: {
	options: CoverLetterOptions;
	onChange: (options: CoverLetterOptions) => void;
	idPrefix: string;
}) {
	const { t } = useTranslation("common");
	return (
		<div className="flex flex-col gap-[12px]">
			<div>
				<label data-db="jobseeker.coverLetters" htmlFor={`${idPrefix}-tone`} className="mb-[6px] block text-xs text-[#4B5468]">
					{t("coverLetters.toneLabel")}
				</label>
				<Dropdown
					id={`${idPrefix}-tone`}
					label={t("coverLetters.toneLabel")}
					accent="gold"
					value={options.tone}
					options={COVER_LETTER_TONES.map((v) => ({ value: v, label: t(`coverLetters.tone.${v}`) }))}
					onChange={(tone) => onChange({ ...options, tone })}
				/>
			</div>
			<div>
				<label data-db="jobseeker.coverLetters" htmlFor={`${idPrefix}-length`} className="mb-[6px] block text-xs text-[#4B5468]">
					{t("coverLetters.lengthLabel")}
				</label>
				<Dropdown
					id={`${idPrefix}-length`}
					label={t("coverLetters.lengthLabel")}
					accent="gold"
					value={options.length}
					options={COVER_LETTER_LENGTHS.map((v) => ({ value: v, label: t(`coverLetters.length.${v}`) }))}
					onChange={(length) => onChange({ ...options, length })}
				/>
			</div>
			<div>
				<label data-db="jobseeker.coverLetters" htmlFor={`${idPrefix}-language`} className="mb-[6px] block text-xs text-[#4B5468]">
					{t("coverLetters.languageLabel")}
				</label>
				<Dropdown
					id={`${idPrefix}-language`}
					label={t("coverLetters.languageLabel")}
					accent="gold"
					value={options.language}
					options={COVER_LETTER_LANGUAGES.map((v) => ({ value: v, label: t(`coverLetters.language.${v}`) }))}
					onChange={(language) => onChange({ ...options, language })}
				/>
			</div>
		</div>
	);
}

/**
 * The redesign's CoverLetterGeneratorView (/jobseeker/cover-letters): write a
 * letter from the profile for any job, then edit, copy, download (PDF via the
 * browser's print dialog, Word as an HTML .doc — both in the browser, as in
 * the redesign), rewrite in another style, or delete it.
 *
 * Data: coverLetters.list / create / update / delete / regenerate.
 * Added for v3: "Write for a job on JobGiga" fills the form from one of the
 * live postings (job.listPublic) and links the letter to it.
 */
export function CoverLetterGeneratorView() {
	const { t, i18n } = useTranslation("common");
	const queryClient = useQueryClient();
	const listQuery = useQuery({ ...orpc.coverLetters.list.queryOptions(), staleTime: 0 });
	const resumeQuery = useQuery(orpc.jobseeker.myResume.queryOptions());
	const postingsQuery = useQuery({ ...orpc.job.listPublic.queryOptions(), meta: { suppressErrorToast: true } });
	const createMutation = useMutation({ ...orpc.coverLetters.create.mutationOptions(), meta: { suppressErrorToast: true } });
	const updateMutation = useMutation({ ...orpc.coverLetters.update.mutationOptions(), meta: { suppressErrorToast: true } });
	const deleteMutation = useMutation({ ...orpc.coverLetters.delete.mutationOptions(), meta: { suppressErrorToast: true } });
	const regenerateMutation = useMutation({
		...orpc.coverLetters.regenerate.mutationOptions(),
		meta: { suppressErrorToast: true },
	});

	const dateLocale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-MY";
	const formatDate = (iso: string) =>
		new Date(iso).toLocaleDateString(dateLocale, { day: "numeric", month: "short", year: "numeric" });

	const [letters, setLetters] = useState<CoverLetterRow[] | null>(null);
	const [jobId, setJobId] = useState<string>("");
	const [companyName, setCompanyName] = useState("");
	const [jobTitle, setJobTitle] = useState("");
	const [jobPostingText, setJobPostingText] = useState("");
	const [generateOptions, setGenerateOptions] = useState<CoverLetterOptions>(DEFAULT_COVER_LETTER_OPTIONS);
	const generating = createMutation.isPending;
	const [error, setError] = useState<string | null>(null);

	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [draftContent, setDraftContent] = useState("");
	const [draftCompany, setDraftCompany] = useState("");
	const [draftTitle, setDraftTitle] = useState("");
	const saving = updateMutation.isPending;
	const [saveStatus, setSaveStatus] = useState<{ kind: "saved" | "error"; message: string } | null>(null);
	const [copied, setCopied] = useState(false);

	const [regenerateOptions, setRegenerateOptions] = useState<CoverLetterOptions>(DEFAULT_COVER_LETTER_OPTIONS);
	const regenerating = regenerateMutation.isPending;
	const [confirmRegenerate, setConfirmRegenerate] = useState(false);

	const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
	const [deleteError, setDeleteError] = useState<string | null>(null);

	// Same "save / discard / keep editing" prompt as My Profile — shown before
	// anything that would throw away unsaved edits (switching letters, leaving).
	const [pendingProceed, setPendingProceed] = useState<(() => void) | null>(null);

	// The first load fills the list and opens the newest letter, as the
	// redesign's server render did; after that the list is kept here.
	useEffect(() => {
		if (letters !== null || !listQuery.data) return;
		const initial = listQuery.data.coverLetters;
		setLetters(initial);
		loadLetter(initial[0] ?? null);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [listQuery.data, letters]);

	const postings = postingsQuery.data ?? [];
	const postingOptions = useMemo(
		() => [
			{ value: "", label: t("coverLetters.pickJob.none") },
			...postings.map((row) => ({
				value: row.posting.id,
				label: `${row.posting.title} · ${row.companyName}`,
				keywords: [row.companyName, row.posting.title],
			})),
		],
		[postings, t],
	);

	const list = letters ?? [];
	const selected = list.find((l) => l.id === selectedId) ?? null;
	const isDirty =
		!!selected &&
		(draftContent !== selected.content ||
			draftCompany.trim() !== selected.companyName ||
			draftTitle.trim() !== selected.jobTitle);
	const canSave = isDirty && !isBlankHtml(draftContent) && !!draftCompany.trim() && !!draftTitle.trim();

	function guardNavigation(proceed: () => void) {
		if (isDirty) setPendingProceed(() => proceed);
		else proceed();
	}

	useEffect(() => {
		if (!isDirty) return;
		const handler = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", handler);
		return () => window.removeEventListener("beforeunload", handler);
	}, [isDirty]);

	function loadLetter(letter: CoverLetterRow | null) {
		setSelectedId(letter?.id ?? null);
		setDraftContent(letter?.content ?? "");
		setDraftCompany(letter?.companyName ?? "");
		setDraftTitle(letter?.jobTitle ?? "");
		setSaveStatus(null);
		setCopied(false);
	}

	function selectLetter(letter: CoverLetterRow) {
		if (letter.id === selectedId) return;
		guardNavigation(() => loadLetter(letter));
	}

	// v3: picking a live posting fills the form with its company, title and
	// text (which the jobseeker can still edit before generating).
	function pickPosting(id: string) {
		setJobId(id);
		setError(null);
		const row = postings.find((r) => r.posting.id === id);
		if (!row) return;
		const p = row.posting;
		const parts = [
			htmlToLines(p.description, 200).join("\n"),
			p.responsibilities ? `${t("coverLetters.pickJob.responsibilities")}\n${htmlToLines(p.responsibilities, 200).join("\n")}` : "",
			p.skills.length ? `${t("coverLetters.pickJob.skills")} ${p.skills.join(", ")}` : "",
		].filter((s) => s.trim());
		setCompanyName(row.companyName);
		setJobTitle(p.title);
		setJobPostingText(parts.join("\n\n").slice(0, MAX_JOB_POSTING_TEXT_LENGTH));
	}

	function refreshList() {
		void queryClient.invalidateQueries({ queryKey: orpc.coverLetters.list.key() });
	}

	async function handleGenerate() {
		if (!companyName.trim() || !jobTitle.trim() || !jobPostingText.trim()) {
			setError(t("coverLetters.fillAll"));
			return;
		}
		setError(null);
		try {
			const data = await createMutation.mutateAsync({
				companyName,
				jobTitle,
				jobPostingText,
				options: generateOptions,
				jobId: jobId || null,
			});
			const created: CoverLetterRow = data.coverLetter;
			setLetters((prev) => [created, ...(prev ?? [])]);
			// Don't clobber unsaved edits on the letter currently open.
			guardNavigation(() => loadLetter(created));
			setJobId("");
			setCompanyName("");
			setJobTitle("");
			setJobPostingText("");
			refreshList();
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : t("coverLetters.couldntGenerate"));
		}
	}

	async function handleSave(): Promise<boolean> {
		if (!selected || !canSave) return false;
		setSaveStatus(null);
		try {
			const data = await updateMutation.mutateAsync({
				id: selected.id,
				content: draftContent,
				companyName: draftCompany,
				jobTitle: draftTitle,
			});
			const saved: CoverLetterRow = data.coverLetter;
			setLetters((prev) => (prev ?? []).map((l) => (l.id === saved.id ? saved : l)));
			// Re-sync drafts to what the server stored (it trims/sanitizes).
			setDraftContent(saved.content);
			setDraftCompany(saved.companyName);
			setDraftTitle(saved.jobTitle);
			setSaveStatus({ kind: "saved", message: t("coverLetters.saved") });
			refreshList();
			return true;
		} catch (err) {
			setSaveStatus({ kind: "error", message: err instanceof Error && err.message ? err.message : t("coverLetters.couldntSave") });
			return false;
		}
	}

	async function handleRegenerate() {
		if (!selected) return;
		setConfirmRegenerate(false);
		setSaveStatus(null);
		try {
			const data = await regenerateMutation.mutateAsync({ id: selected.id, options: regenerateOptions });
			const updated: CoverLetterRow = data.coverLetter;
			setLetters((prev) => (prev ?? []).map((l) => (l.id === updated.id ? updated : l)));
			setDraftContent(updated.content);
			setDraftCompany(updated.companyName);
			setDraftTitle(updated.jobTitle);
			setSaveStatus({ kind: "saved", message: t("coverLetters.rewritten") });
			refreshList();
		} catch (err) {
			setSaveStatus({
				kind: "error",
				message: err instanceof Error && err.message ? err.message : t("coverLetters.couldntRegenerate"),
			});
		}
	}

	async function handleDelete(id: string) {
		setDeleteError(null);
		try {
			await deleteMutation.mutateAsync({ id });
			const remaining = list.filter((l) => l.id !== id);
			setLetters(remaining);
			setConfirmDeleteId(null);
			if (selectedId === id) loadLetter(remaining[0] ?? null);
			refreshList();
		} catch {
			setDeleteError(t("coverLetters.couldntDelete"));
		}
	}

	async function handleCopy() {
		const plain = htmlToPlainText(draftContent);
		try {
			// Rich copy where supported (keeps paragraphs when pasted into Word or
			// Gmail), plain text everywhere else.
			if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
				await navigator.clipboard.write([
					new ClipboardItem({
						"text/html": new Blob([draftContent], { type: "text/html" }),
						"text/plain": new Blob([plain], { type: "text/plain" }),
					}),
				]);
			} else {
				await navigator.clipboard.writeText(plain);
			}
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			setSaveStatus({ kind: "error", message: t("coverLetters.couldntCopy") });
		}
	}

	function downloadName() {
		return fileSafe(t("coverLetters.fileName", { company: draftCompany, title: draftTitle }), t("coverLetters.fileFallback"));
	}

	function handleDownloadWord() {
		// Word opens an HTML document saved as .doc natively, keeping paragraphs.
		const blob = new Blob(["﻿", letterDocument(downloadName(), draftContent)], { type: "application/msword" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `${downloadName()}.doc`;
		a.click();
		URL.revokeObjectURL(url);
	}

	function handleDownloadPdf() {
		// Opens a clean print view; the browser's print dialog saves it as PDF.
		const win = window.open("", "_blank");
		if (!win) {
			setSaveStatus({ kind: "error", message: t("coverLetters.allowPopups") });
			return;
		}
		win.document.write(letterDocument(downloadName(), draftContent));
		win.document.close();
		win.focus();
		win.print();
	}

	const toolButton =
		"flex h-[32px] items-center gap-[6px] rounded-full border border-black/[0.1] px-[12px] text-xs text-[#141B2E] hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-40";

	return (
		<JobseekerDashboardShell
			active="coverLetters"
			headingDb="jobseeker.coverLetters"
			resume={resumeQuery.data ?? null}
			heading={t("coverLetters.heading")}
			subheading={t("coverLetters.subheading")}
		>
			<GuardRegistrar guard={guardNavigation} />
			<div className="grid gap-[20px] lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
				<div className="flex flex-col gap-[16px]">
					<div className={gradientFrameClass("gold")}>
						<div className="flex flex-col gap-[12px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
							<div>
								<label data-db="jobseeker.coverLetters" htmlFor="cover-letter-job" className="mb-[6px] block text-xs text-[#4B5468]">
									{t("coverLetters.pickJob.label")}
								</label>
								<Dropdown
									id="cover-letter-job"
									label={t("coverLetters.pickJob.label")}
									accent="gold"
									searchable
									value={jobId}
									options={postingOptions}
									onChange={pickPosting}
									disabled={postingsQuery.isPending}
								/>
								<p className="mt-[4px] text-xs text-[#9AA3B2]">{t("coverLetters.pickJob.hint")}</p>
							</div>
							<div>
								<label data-db="jobseeker.coverLetters" className="mb-[6px] block text-xs text-[#4B5468]">{t("coverLetters.companyName")}</label>
								<input
									className={inputClass("gold")}
									value={companyName}
									onChange={(e) => setCompanyName(e.target.value)}
									placeholder={t("coverLetters.companyPlaceholder")}
								/>
							</div>
							<div>
								<label data-db="jobseeker.coverLetters" className="mb-[6px] block text-xs text-[#4B5468]">{t("coverLetters.jobTitle")}</label>
								<input
									className={inputClass("gold")}
									value={jobTitle}
									onChange={(e) => setJobTitle(e.target.value)}
									placeholder={t("coverLetters.jobTitlePlaceholder")}
								/>
							</div>
							<div>
								<label data-db="jobseeker.coverLetters" className="mb-[6px] block text-xs text-[#4B5468]">{t("coverLetters.postingText")}</label>
								<textarea
									className={`${textareaClass("gold")} min-h-[160px]`}
									value={jobPostingText}
									onChange={(e) => setJobPostingText(e.target.value)}
									placeholder={t("coverLetters.postingPlaceholder")}
								/>
							</div>
							<OptionsRow options={generateOptions} onChange={setGenerateOptions} idPrefix="generate" />
							{error && <p className="text-xs text-red-600">{error}</p>}
							<button
								type="button"
								onClick={handleGenerate}
								disabled={generating}
								className="h-[40px] rounded-full bg-brand-gold-dark text-sm text-white transition-opacity hover:opacity-90 disabled:opacity-60"
							>
								{generating ? t("coverLetters.generating") : t("coverLetters.generate")}
							</button>
						</div>
					</div>

					{deleteError && <p className="text-xs text-red-600">{deleteError}</p>}
					{list.length > 0 && (
						<div className="flex flex-col gap-[8px]">
							{list.map((letter) => (
								<div
									key={letter.id}
									data-testid="cover-letter-item"
									className={`flex items-center justify-between gap-[8px] rounded-[12px] border p-[12px] text-left transition-colors ${
										letter.id === selectedId
											? "border-brand-gold-dark bg-brand-gold-soft"
											: "border-black/[0.08] bg-white hover:bg-black/[0.02]"
									}`}
								>
									<button type="button" onClick={() => selectLetter(letter)} className="min-w-0 flex-1 text-left">
										<p data-db="jobseeker.coverLetters" className="truncate text-sm text-[#141B2E]">{letter.jobTitle}</p>
										<p className="truncate text-xs text-[#9AA3B2]">
											{letter.companyName} · {formatDate(letter.createdAt)}
										</p>
									</button>
									{confirmDeleteId === letter.id ? (
										<div className="flex shrink-0 items-center gap-[6px]">
											<button
												type="button"
												onClick={() => handleDelete(letter.id)}
												className="rounded-full bg-red-500 px-[10px] py-[4px] text-xs text-white hover:opacity-90"
											>
												{t("coverLetters.delete")}
											</button>
											<button
												type="button"
												onClick={() => setConfirmDeleteId(null)}
												className="rounded-full px-[8px] py-[4px] text-xs text-[#4B5468] hover:bg-black/[0.04]"
											>
												{t("coverLetters.cancel")}
											</button>
										</div>
									) : (
										<button
											type="button"
											onClick={() => {
												setDeleteError(null);
												setConfirmDeleteId(letter.id);
											}}
											aria-label={t("coverLetters.deleteLabel")}
											className="shrink-0 rounded-full p-[6px] text-[#9AA3B2] hover:bg-black/[0.04] hover:text-red-600"
										>
											<TrashIcon className="h-[14px] w-[14px]" />
										</button>
									)}
								</div>
							))}
						</div>
					)}
				</div>

				<div className={`animate-fade-in-up h-full ${gradientFrameClass("gold")}`} style={{ animationDelay: "60ms" }}>
					<div className="flex h-full min-h-[400px] flex-col gap-[12px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
						{letters === null ? (
							<div className="flex flex-1 items-center justify-center text-center text-sm text-[#9AA3B2]">
								{t("nav.loading")}
							</div>
						) : selected ? (
							<>
								<div className="grid grid-cols-1 gap-[8px] sm:grid-cols-2">
									<div>
										<label data-db="jobseeker.coverLetters" className="mb-[4px] block text-xs text-[#4B5468]">{t("coverLetters.jobTitle")}</label>
										<input
											className={inputClass("gold")}
											value={draftTitle}
											onChange={(e) => setDraftTitle(e.target.value)}
										/>
									</div>
									<div>
										<label data-db="jobseeker.coverLetters" className="mb-[4px] block text-xs text-[#4B5468]">{t("coverLetters.company")}</label>
										<input
											className={inputClass("gold")}
											value={draftCompany}
											onChange={(e) => setDraftCompany(e.target.value)}
										/>
									</div>
								</div>

								<div className="flex flex-wrap items-center gap-[6px]">
									<button type="button" onClick={handleCopy} disabled={isBlankHtml(draftContent)} className={toolButton}>
										<CopyIcon className="h-[12px] w-[12px]" />
										{copied ? t("coverLetters.copied") : t("coverLetters.copy")}
									</button>
									<button type="button" onClick={handleDownloadPdf} disabled={isBlankHtml(draftContent)} className={toolButton}>
										{t("coverLetters.downloadPdf")}
									</button>
									<button type="button" onClick={handleDownloadWord} disabled={isBlankHtml(draftContent)} className={toolButton}>
										{t("coverLetters.downloadWord")}
									</button>
									<div className="ml-auto flex items-center gap-[8px]">
										{saveStatus && (
											<span
												role={saveStatus.kind === "error" ? "alert" : undefined}
												className={`text-xs ${saveStatus.kind === "error" ? "text-red-600" : "text-brand-gold-dark"}`}
											>
												{saveStatus.message}
											</span>
										)}
										<button
											type="button"
											onClick={handleSave}
											disabled={saving || !canSave}
											className="h-[32px] shrink-0 rounded-full bg-brand-gold-dark px-[16px] text-xs text-white transition-opacity hover:opacity-90 disabled:opacity-40"
										>
											{saving ? t("coverLetters.saving") : t("coverLetters.saveChanges")}
										</button>
									</div>
								</div>

								<RichTextEditor accent="gold" value={draftContent} onChange={setDraftContent} />

								<div className="rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]">
									<p className="text-xs text-[#141B2E]">{t("coverLetters.rewriteTitle")}</p>
									<p className="mt-[2px] text-xs text-[#9AA3B2]">{t("coverLetters.rewriteBody")}</p>
									<div className="mt-[10px] flex flex-col gap-[8px]">
										<OptionsRow options={regenerateOptions} onChange={setRegenerateOptions} idPrefix="regenerate" />
										<button
											type="button"
											onClick={() => setConfirmRegenerate(true)}
											disabled={regenerating}
											className="h-[34px] rounded-full border border-brand-gold-dark text-sm text-brand-gold-dark transition-opacity hover:opacity-90 disabled:opacity-60"
										>
											{regenerating ? t("coverLetters.rewriting") : t("coverLetters.regenerate")}
										</button>
									</div>
								</div>
							</>
						) : (
							<div className="flex flex-1 items-center justify-center text-center text-sm text-[#9AA3B2]">
								{t("coverLetters.empty")}
							</div>
						)}
					</div>
				</div>
			</div>

			{pendingProceed && (
				<Modal ariaLabel={t("coverLetters.leaveTitle")} onClose={() => setPendingProceed(null)}>
					<h2 className="text-lg font-semibold text-[#141B2E]">{t("coverLetters.leaveTitle")}</h2>
					<p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">{t("coverLetters.leaveBody")}</p>
					<div className="mt-[18px] flex flex-col gap-[8px]">
						<button
							type="button"
							disabled={saving || !canSave}
							onClick={async () => {
								const proceed = pendingProceed;
								if (await handleSave()) {
									setPendingProceed(null);
									proceed();
								}
							}}
							className="flex h-[38px] items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
						>
							{saving ? t("coverLetters.saving") : t("coverLetters.saveChanges")}
						</button>
						<button
							type="button"
							onClick={() => {
								const proceed = pendingProceed;
								setPendingProceed(null);
								proceed();
							}}
							className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-red-500 hover:bg-red-50"
						>
							{t("coverLetters.discard")}
						</button>
						<button
							type="button"
							onClick={() => setPendingProceed(null)}
							className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
						>
							{t("coverLetters.keepEditing")}
						</button>
					</div>
				</Modal>
			)}

			{confirmRegenerate && (
				<Modal ariaLabel={t("coverLetters.regenerateTitle")} onClose={() => setConfirmRegenerate(false)}>
					<h2 className="text-lg font-semibold text-[#141B2E]">{t("coverLetters.regenerateTitle")}</h2>
					<p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">
						{t(isDirty ? "coverLetters.regenerateBodyUnsaved" : "coverLetters.regenerateBody", {
							length: t(`coverLetters.lengthLower.${regenerateOptions.length}`),
							tone: t(`coverLetters.toneLower.${regenerateOptions.tone}`),
							language: t(`coverLetters.language.${regenerateOptions.language}`),
						})}
					</p>
					<div className="mt-[18px] flex flex-col gap-[8px]">
						<button
							type="button"
							onClick={handleRegenerate}
							className="flex h-[38px] items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] transition-opacity hover:opacity-90"
						>
							{t("coverLetters.regenerate")}
						</button>
						<button
							type="button"
							onClick={() => setConfirmRegenerate(false)}
							className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
						>
							{t("coverLetters.cancel")}
						</button>
					</div>
				</Modal>
			)}
		</JobseekerDashboardShell>
	);
}
