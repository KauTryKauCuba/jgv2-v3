import {
	highlightColor,
	RESUME_REVIEW_DAILY_LIMIT,
	type ResumeReviewResult,
	type ReviewCheck,
	type ReviewImprovement,
	type ReviewProfileNote,
	scoreBand,
} from "@jobgiga-app/api/shared/resume-review";
import { ORPCError } from "@orpc/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { JobseekerDashboardShell } from "@/components/dashboard/jobseeker-dashboard-shell";
import { CheckIcon, CopyIcon, FileIcon } from "@/components/landing/icons";
import { SiriOrb } from "@/components/landing/siri-orb";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { locateQuote, type PdfPageText } from "@/lib/resume/pdf-highlights";
import { orpc } from "@/utils/orpc";

type Review = { result: ResumeReviewResult; createdAt: string; forCurrentResume: boolean };

const card = "rounded-[19px] bg-white p-[16px] text-left sm:p-[22px]";
const primaryBtn =
	"flex h-[38px] items-center justify-center rounded-full bg-brand-gold px-[18px] text-sm text-[#141B2E] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

// Shown one after another while the review runs, so the wait feels like progress.
const REVIEWING_STEPS = ["reading", "recruiter", "comparing", "writing"] as const;

const PRIORITY_CLASS: Record<ReviewImprovement["priority"], string> = {
	high: "bg-brand-gold-soft text-brand-gold-dark",
	medium: "bg-[#F1F4F8] text-[#4B5468]",
	low: "bg-[#F1F4F8] text-[#9AA3B2]",
};

const BAND_COLOR = { great: "#2F9E56", good: "var(--color-brand-gold-dark)", work: "#C2600A" } as const;

/**
 * The redesign's ResumeReviewView (/jobseeker/resume-review): friendly AI
 * feedback on the uploaded resume, side by side with the resume itself
 * (drawn page by page in the browser with unpdf, each suggestion's line
 * highlighted). Word files show the text read from them.
 *
 * Data: resumeReview.page (resume, newest review, reviews used today) and
 * resumeReview.run. The resume opens from v3's /files route.
 */
export function ResumeReviewView() {
	const { t, i18n } = useTranslation("common");
	const queryClient = useQueryClient();
	const pageQuery = useQuery({ ...orpc.resumeReview.page.queryOptions(), staleTime: 0 });
	const resumeQuery = useQuery(orpc.jobseeker.myResume.queryOptions());
	const runMutation = useMutation({ ...orpc.resumeReview.run.mutationOptions(), meta: { suppressErrorToast: true } });
	const page = pageQuery.data;

	const [review, setReview] = useState<Review | null>(null);
	const [usedToday, setUsedToday] = useState(0);
	const reviewing = runMutation.isPending;
	const [step, setStep] = useState(0);
	const [error, setError] = useState<string | null>(null);
	const [mobileTab, setMobileTab] = useState<"review" | "resume">("review");

	// New page data (first load, or a new resume uploaded from the sidebar) resets what's shown.
	const [syncedPage, setSyncedPage] = useState<typeof page>(undefined);
	if (page && page !== syncedPage) {
		setSyncedPage(page);
		setReview(page.review);
		setUsedToday(page.usedToday);
	}

	useEffect(() => {
		if (!reviewing) return;
		const timer = setInterval(() => setStep((s) => Math.min(s + 1, REVIEWING_STEPS.length - 1)), 3500);
		return () => clearInterval(timer);
	}, [reviewing]);

	const resumeFileName = page?.resumeFileName ?? null;
	const resumeKind = page?.resumeKind ?? null;
	const hasResume = !!resumeFileName && !!resumeKind;
	const left = Math.max(0, RESUME_REVIEW_DAILY_LIMIT - usedToday);
	const current = review?.forCurrentResume ? review : null;
	const dateLocale = i18n.resolvedLanguage === "ms" ? "ms-MY" : "en-MY";

	// Suggestion ↔ highlight on the resume: which one is picked, and which were found on the page.
	const [activeSuggestion, setActiveSuggestion] = useState<number | null>(null);
	const [locatedIds, setLocatedIds] = useState<number[]>([]);
	const highlights = useMemo(
		() => (current?.result.improvements ?? []).flatMap((item, id) => (item.quote ? [{ id, quote: item.quote }] : [])),
		[current],
	);

	/** From a suggestion card: show its line on the resume (switching to the resume tab on phones). */
	function showOnResume(id: number) {
		setActiveSuggestion(id);
		setMobileTab("resume");
	}

	/** From a highlight on the resume: bring its suggestion into view. */
	function showSuggestion(id: number) {
		setActiveSuggestion(id);
		setMobileTab("review");
		requestAnimationFrame(() =>
			document.getElementById(`suggestion-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }),
		);
	}

	async function runReview() {
		setStep(0);
		setError(null);
		setMobileTab("review");
		try {
			const data = await runMutation.mutateAsync({});
			setUsedToday(data.usedToday);
			setReview({ result: data.result, createdAt: data.createdAt, forCurrentResume: true });
			void queryClient.invalidateQueries({ queryKey: orpc.resumeReview.page.key() });
		} catch (err) {
			const data = err instanceof ORPCError ? (err.data as { usedToday?: unknown } | undefined) : undefined;
			if (typeof data?.usedToday === "number") setUsedToday(data.usedToday);
			setError(err instanceof Error && err.message ? err.message : t("resumeReview.genericError"));
		}
	}

	const reviewButton = (
		<button type="button" onClick={runReview} disabled={!hasResume || reviewing || left === 0} className={primaryBtn}>
			{reviewing ? t("resumeReview.reviewing") : current ? t("resumeReview.reviewAgain") : t("resumeReview.reviewMine")}
		</button>
	);

	const segment = (active: boolean) =>
		`flex-1 rounded-full px-[12px] py-[6px] text-xs transition-colors ${
			active ? "bg-white text-[#141B2E] shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-[#4B5468] hover:text-[#141B2E]"
		}`;

	return (
		<JobseekerDashboardShell
			active="resumeReview"
			headingDb="jobseeker.resumeReview"
			heading={t("resumeReview.heading")}
			subheading={t("resumeReview.subheading")}
			resume={resumeQuery.data ?? null}
			headerAction={hasResume ? reviewButton : undefined}
		>
			{!page ? (
				<p className="rounded-[14px] bg-white/70 p-[16px] text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
			) : !hasResume ? (
				<div className={`animate-fade-in-up ${gradientFrameClass("gold")}`}>
					<div className={`${card} flex flex-col items-center gap-[10px] py-[36px] text-center`}>
						<span className="flex h-[44px] w-[44px] items-center justify-center rounded-full bg-brand-gold-soft text-brand-gold-dark">
							<FileIcon className="h-[20px] w-[20px]" />
						</span>
						{resumeFileName ? (
							// A name with no stored file — e.g. saved before uploads were kept on file.
							<>
								<h2 className="text-lg font-semibold text-[#141B2E]">{t("resumeReview.uploadAgainTitle")}</h2>
								<p className="max-w-[440px] text-sm leading-[20px] text-[#4B5468]">
									{t("resumeReview.uploadAgainBody", { fileName: resumeFileName })}
								</p>
							</>
						) : (
							<>
								<h2 className="text-lg font-semibold text-[#141B2E]">{t("resumeReview.uploadTitle")}</h2>
								<p className="max-w-[440px] text-sm leading-[20px] text-[#4B5468]">{t("resumeReview.uploadBody")}</p>
							</>
						)}
						<p className="text-xs text-[#9AA3B2]">{t("resumeReview.fileTypes")}</p>
					</div>
				</div>
			) : (
				<div className="flex flex-col gap-[14px]">
					{/* Phones/tablets: the review and the resume as two tabs. Desktop: side by side. */}
					<div className="flex w-full max-w-[280px] rounded-full bg-[#F1F4F8] p-[4px] lg:hidden" role="tablist">
						<button
							type="button"
							role="tab"
							aria-selected={mobileTab === "review"}
							onClick={() => setMobileTab("review")}
							className={segment(mobileTab === "review")}
						>
							{t("resumeReview.tabReview")}
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={mobileTab === "resume"}
							onClick={() => setMobileTab("resume")}
							className={segment(mobileTab === "resume")}
						>
							{t("resumeReview.tabResume")}
						</button>
					</div>

					<div className="grid grid-cols-1 items-start gap-[20px] lg:grid-cols-2">
						{/* Sticky here, on the grid item itself — inside a wrapper of its own height it would have nowhere to stick. */}
						<div className={`lg:sticky lg:top-[85px] ${mobileTab === "resume" ? "" : "hidden lg:block"}`}>
							<ResumeViewer
								fileName={resumeFileName}
								kind={resumeKind}
								src={page.resumeFileUrl ?? ""}
								docxText={page.docxText}
								highlights={reviewing ? [] : highlights}
								active={activeSuggestion}
								onSelect={showSuggestion}
								onLocated={setLocatedIds}
							/>
						</div>

						<div className={`flex min-w-0 flex-col gap-[14px] ${mobileTab === "review" ? "" : "hidden lg:flex"}`}>
							{error && !reviewing && (
								<p role="alert" className="rounded-[12px] bg-red-50 px-[14px] py-[10px] text-sm leading-[20px] text-red-600">
									{error}
								</p>
							)}

							{reviewing ? (
								<div className={`animate-fade-in-up ${gradientFrameClass("gold")}`}>
									<div className={`${card} flex flex-col items-center gap-[12px] py-[40px] text-center`} aria-live="polite">
										<SiriOrb className="h-[36px] w-[36px]" active />
										<p className="text-sm text-[#141B2E]">{t(`resumeReview.steps.${REVIEWING_STEPS[step]}`)}</p>
										<p className="text-xs text-[#9AA3B2]">{t("resumeReview.usuallyTakes")}</p>
									</div>
								</div>
							) : current ? (
								<ReviewResult
									review={current}
									left={left}
									dateLocale={dateLocale}
									active={activeSuggestion}
									locatedIds={resumeKind === "pdf" ? locatedIds : []}
									onShow={showOnResume}
								/>
							) : (
								<ReviewIntro outdated={!!review && !review.forCurrentResume} left={left} button={reviewButton} />
							)}
						</div>
					</div>
				</div>
			)}
		</JobseekerDashboardShell>
	);
}

/** A suggestion's quoted line, to highlight on the resume — `id` is the suggestion's position in the list. */
type Highlight = { id: number; quote: string };

const viewerBox =
	"h-[70vh] min-h-[480px] w-full rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] lg:h-auto lg:min-h-0 lg:flex-1";

/**
 * The PDF drawn page by page as images — the browser's own PDF viewer puts a
 * dark frame around the page that a website can't restyle, and looks
 * different in every browser. Falls back to that viewer if drawing fails, so
 * the resume always shows.
 */
function PdfPages({
	src,
	fileName,
	highlights,
	active,
	onSelect,
	onLocated,
}: {
	src: string;
	fileName: string;
	highlights: Highlight[];
	active: number | null;
	onSelect: (id: number) => void;
	onLocated: (ids: number[]) => void;
}) {
	const { t } = useTranslation("common");
	const [pages, setPages] = useState<{ image: string; text: PdfPageText }[] | null>(null);
	const [failed, setFailed] = useState(false);
	const scroller = useRef<HTMLDivElement>(null);

	useEffect(() => {
		let cancelled = false;
		(async () => {
			try {
				const [data, { getDocumentProxy, renderPageAsImage }] = await Promise.all([
					// v3's /files route needs the session cookie (the API is on its own origin).
					fetch(src, { credentials: "include" }).then((res) => {
						if (!res.ok) throw new Error("couldn't load");
						return res.arrayBuffer();
					}),
					import("unpdf"),
				]);
				const pdf = await getDocumentProxy(new Uint8Array(data));
				const loaded: { image: string; text: PdfPageText }[] = [];
				for (let i = 1; i <= pdf.numPages; i++) {
					const pdfPage = await pdf.getPage(i);
					const viewport = pdfPage.getViewport({ scale: 1 });
					const content = await pdfPage.getTextContent();
					loaded.push({
						// 2x for a sharp page on high-density screens.
						image: await renderPageAsImage(pdf, i, { scale: 2, toDataURL: true }),
						text: {
							width: viewport.width,
							height: viewport.height,
							// Where each run of text sits, so a quoted line can be highlighted.
							items: content.items.flatMap((item) =>
								"str" in item && item.str
									? [
											{
												str: item.str,
												x: item.transform[4],
												y: item.transform[5],
												width: item.width,
												fontSize: Math.hypot(item.transform[2], item.transform[3]),
											},
										]
									: [],
							),
							toViewport: (x, y) => viewport.convertToViewportPoint(x, y) as [number, number],
						},
					});
				}
				if (!cancelled) setPages(loaded);
			} catch {
				if (!cancelled) setFailed(true);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [src]);

	// Each suggestion's quoted line, found on the page it's on.
	const located = useMemo(() => {
		if (!pages) return [];
		const texts = pages.map((p) => p.text);
		return highlights.flatMap((h) => {
			const found = locateQuote(texts, h.quote);
			return found ? [{ ...h, ...found }] : [];
		});
	}, [pages, highlights]);

	const locatedKey = located.map((l) => l.id).join(",");
	useEffect(() => {
		if (pages) onLocated(locatedKey ? locatedKey.split(",").map(Number) : []);
		// Only when what's found changes — onLocated is a fresh function every render.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [pages, locatedKey]);

	// Bring the chosen suggestion's highlight into view inside the panel.
	useEffect(() => {
		if (active === null || !scroller.current) return;
		const mark = scroller.current.querySelector<HTMLElement>(`[data-highlight="${active}"]`);
		if (!mark) return;
		const box = scroller.current.getBoundingClientRect();
		const markBox = mark.getBoundingClientRect();
		scroller.current.scrollBy({ top: markBox.top - box.top - box.height / 3, behavior: "smooth" });
	}, [active, located]);

	if (failed) {
		return (
			<iframe
				// Hides the browser PDF viewer's thumbnail strip and toolbar, so the page fills the space.
				src={`${src}#toolbar=0&navpanes=0&view=FitH`}
				title={t("resumeReview.yourResume", { fileName })}
				className={viewerBox}
			/>
		);
	}
	return (
		<div ref={scroller} className={`${viewerBox} overflow-y-auto p-[12px]`} aria-busy={!pages} data-testid="resume-pages">
			{pages ? (
				<div className="flex flex-col gap-[12px]">
					{pages.map((pdfPage, i) => (
						<div key={i} className="relative">
							<img
								src={pdfPage.image}
								alt={i === 0 ? t("resumeReview.yourResume", { fileName }) : t("resumeReview.pageN", { n: i + 1 })}
								className="w-full rounded-[6px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08),0_12px_30px_-20px_rgba(20,27,46,0.35)]"
							/>
							{located
								.filter((l) => l.page === i)
								.map((l) => {
									const color = highlightColor(l.id);
									const isActive = active === l.id;
									const first = l.boxes[0];
									return (
										<div key={l.id} data-highlight={l.id}>
											{l.boxes.map((b, j) => (
												<button
													key={j}
													type="button"
													onClick={() => onSelect(l.id)}
													aria-label={t("resumeReview.suggestionN", { n: l.id + 1 })}
													className="absolute cursor-pointer rounded-[2px] mix-blend-multiply transition-[box-shadow]"
													style={{
														left: `${b.left}%`,
														top: `${b.top}%`,
														width: `${b.width}%`,
														height: `${b.height}%`,
														background: color.fill,
														boxShadow: isActive ? `0 0 0 2px ${color.edge}` : undefined,
													}}
												/>
											))}
											{/* Its number, in the margin just left of the line. */}
											{first && (
												<span
													aria-hidden
													className="pointer-events-none absolute flex h-[16px] w-[16px] -translate-x-[120%] items-center justify-center rounded-full text-[10px] font-semibold text-white"
													style={{ left: `${first.left}%`, top: `${first.top}%`, background: color.edge }}
												>
													{l.id + 1}
												</span>
											)}
										</div>
									);
								})}
						</div>
					))}
				</div>
			) : (
				<div className="flex h-full min-h-[200px] items-center justify-center text-xs text-[#9AA3B2]">
					{t("resumeReview.loadingResume")}
				</div>
			)}
		</div>
	);
}

/** Their resume as uploaded: the PDF itself, or for Word files the text we read from it. */
function ResumeViewer({
	fileName,
	kind,
	src,
	docxText,
	highlights,
	active,
	onSelect,
	onLocated,
}: {
	fileName: string;
	kind: "pdf" | "docx" | null;
	src: string;
	docxText: string | null;
	highlights: Highlight[];
	active: number | null;
	onSelect: (id: number) => void;
	onLocated: (ids: number[]) => void;
}) {
	const { t } = useTranslation("common");
	return (
		// Sized to the window (85px sticky top + 20px bottom) so its bottom edge is never cut off.
		<div className="flex min-w-0 flex-col gap-[12px]">
			<div className={`animate-fade-in-up flex flex-col lg:h-[calc(100vh-105px)] ${gradientFrameClass("gold")}`}>
				<div className="flex min-h-0 flex-1 flex-col gap-[12px] rounded-[19px] bg-white p-[14px] text-left">
					<div className="flex items-center gap-[10px]">
						<span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-brand-gold-soft text-brand-gold-dark">
							<FileIcon className="h-[14px] w-[14px]" />
						</span>
						<p className="min-w-0 flex-1 truncate text-sm text-[#141B2E]">{fileName}</p>
						{kind === "pdf" && (
							<a href={src} target="_blank" rel="noreferrer" className="shrink-0 text-xs text-brand-gold-dark hover:underline">
								{t("resumeReview.openInNewTab")}
							</a>
						)}
					</div>
					{kind === "pdf" ? (
						<PdfPages
							key={src}
							src={src}
							fileName={fileName}
							highlights={highlights}
							active={active}
							onSelect={onSelect}
							onLocated={onLocated}
						/>
					) : (
						<>
							<p className="rounded-[10px] bg-[#F8FAFB] px-[12px] py-[8px] text-xs text-[#4B5468]">{t("resumeReview.wordNote")}</p>
							<div className="h-[70vh] min-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[14px] text-xs leading-[18px] text-[#141B2E] lg:h-auto lg:min-h-0 lg:flex-1">
								{docxText?.trim() || t("resumeReview.noText")}
							</div>
						</>
					)}
				</div>
			</div>
		</div>
	);
}

function ReviewIntro({ outdated, left, button }: { outdated: boolean; left: number; button: React.ReactNode }) {
	const { t } = useTranslation("common");
	const points = ["score", "working", "wins", "skills"] as const;
	return (
		<div className={`animate-fade-in-up ${gradientFrameClass("gold")}`}>
			<div className={`${card} flex flex-col gap-[14px]`}>
				{outdated && (
					<p className="rounded-[10px] border border-[#FBE7B5] bg-[#FFFBF0] px-[12px] py-[8px] text-xs text-[#8A6A1F]">
						{t("resumeReview.outdated")}
					</p>
				)}
				<div>
					<h2 className="text-lg font-semibold text-[#141B2E]">{t("resumeReview.introTitle")}</h2>
					<p className="mt-[4px] text-sm leading-[20px] text-[#4B5468]">{t("resumeReview.introBody")}</p>
				</div>
				<ul className="flex flex-col gap-[8px]">
					{points.map((key) => (
						<li key={key} className="flex gap-[10px]">
							<span className="mt-[2px] flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-full bg-brand-gold-dark">
								<CheckIcon className="h-[8px] w-[8px] text-white" />
							</span>
							<span className="text-sm text-[#141B2E]">
								{t(`resumeReview.introPoints.${key}.title`)}
								<span className="block text-xs text-[#4B5468]">{t(`resumeReview.introPoints.${key}.detail`)}</span>
							</span>
						</li>
					))}
				</ul>
				<div className="flex flex-wrap items-center gap-[12px] border-t border-black/[0.06] pt-[14px]">
					{button}
					<span className="text-xs text-[#9AA3B2]">
						{left > 0 ? t("resumeReview.leftToday", { left, limit: RESUME_REVIEW_DAILY_LIMIT }) : t("resumeReview.usedAll")}
					</span>
				</div>
				<p className="text-xs text-[#9AA3B2]">{t("resumeReview.private")}</p>
			</div>
		</div>
	);
}

function ScoreRing({ score }: { score: number }) {
	const { t } = useTranslation("common");
	const tone = scoreBand(score);
	const r = 34;
	const circumference = 2 * Math.PI * r;
	return (
		<div className="relative h-[84px] w-[84px] shrink-0">
			<svg viewBox="0 0 84 84" className="h-full w-full -rotate-90" aria-hidden>
				<circle cx="42" cy="42" r={r} fill="none" stroke="#EAEDF2" strokeWidth="8" />
				<circle
					cx="42"
					cy="42"
					r={r}
					fill="none"
					strokeWidth="8"
					strokeLinecap="round"
					strokeDasharray={circumference}
					strokeDashoffset={circumference * (1 - score / 100)}
					style={{ stroke: BAND_COLOR[tone] }}
				/>
			</svg>
			<span className="absolute inset-0 flex flex-col items-center justify-center">
				<span className="text-xl font-semibold text-[#141B2E]">{score}</span>
				<span className="text-[10px] text-[#9AA3B2]">{t("resumeReview.outOf100")}</span>
			</span>
		</div>
	);
}

function SectionCard({
	title,
	subtitle,
	children,
	delay,
}: {
	title: string;
	subtitle?: string;
	children: React.ReactNode;
	delay?: number;
}) {
	return (
		<div className={`animate-fade-in-up ${gradientFrameClass("gold")}`} style={delay ? { animationDelay: `${delay}ms` } : undefined}>
			<div className={card}>
				<h2 data-db="jobseeker.resumeReview" className="text-sm font-semibold text-[#141B2E]">{title}</h2>
				{subtitle && <p className="mt-[2px] text-xs text-[#9AA3B2]">{subtitle}</p>}
				<div className="mt-[12px]">{children}</div>
			</div>
		</div>
	);
}

/** A quick check's label and sentence, in the page's language (the redesign's English wording). */
function checkText(t: (key: string, options?: Record<string, unknown>) => string, c: ReviewCheck) {
	const state = c.ok ? "ok" : "notOk";
	if (c.key === "length") {
		if (c.pages !== undefined) {
			return { label: t("resumeReview.checks.length.label"), detail: t(`resumeReview.checks.length.pages_${state}`, { count: c.pages }) };
		}
		return { label: t("resumeReview.checks.length.label"), detail: t("resumeReview.checks.length.words", { count: c.words ?? 0 }) };
	}
	return { label: t(`resumeReview.checks.${c.key}.label`), detail: t(`resumeReview.checks.${c.key}.${state}`) };
}

function profileNoteText(t: (key: string, options?: Record<string, unknown>) => string, note: ReviewProfileNote) {
	if (note.kind === "years") {
		return t("resumeReview.profileNotes.years", { count: note.profileYears, resumeYears: note.resumeYears });
	}
	return t("resumeReview.profileNotes.skills", { count: note.skills.length, skills: note.skills.join(", ") });
}

function ReviewResult({
	review,
	left,
	dateLocale,
	active,
	locatedIds,
	onShow,
}: {
	review: Review;
	left: number;
	dateLocale: string;
	active: number | null;
	/** Suggestions whose line was found on the resume (and so have a highlight to show). */
	locatedIds: number[];
	onShow: (id: number) => void;
}) {
	const { t } = useTranslation("common");
	const { result } = review;
	const tone = scoreBand(result.overall);
	const passed = result.checks.filter((c) => c.ok).length;
	const reviewedAt = new Date(review.createdAt).toLocaleString(dateLocale, {
		day: "numeric",
		month: "short",
		hour: "numeric",
		minute: "2-digit",
	});

	return (
		<>
			{/* Overall */}
			<div className={`animate-fade-in-up ${gradientFrameClass("gold")}`} data-testid="review-result">
				<div className={card}>
					<div className="flex items-center gap-[16px]">
						<ScoreRing score={result.overall} />
						<div className="min-w-0">
							<p className="text-lg font-semibold" style={{ color: BAND_COLOR[tone] }}>
								{t(`resumeReview.band.${tone}`)}
							</p>
							<p className="mt-[4px] text-sm leading-[20px] text-[#4B5468]">{result.summary}</p>
						</div>
					</div>
					<ul className="mt-[16px] flex flex-col gap-[10px] border-t border-black/[0.06] pt-[14px]">
						{result.scores.map((s) => (
							<li key={s.key}>
								<div className="flex items-baseline justify-between gap-[8px] text-xs">
									<span className="text-[#141B2E]">{t(`resumeReview.scores.${s.key}`)}</span>
									<span className="text-[#4B5468]">{s.score}</span>
								</div>
								<div className="mt-[4px] h-[6px] overflow-hidden rounded-full bg-[#F1F4F8]">
									<div className="h-full rounded-full bg-brand-gold-dark" style={{ width: `${Math.max(s.score, 3)}%` }} />
								</div>
								{s.note && <p className="mt-[3px] text-xs text-[#9AA3B2]">{s.note}</p>}
							</li>
						))}
					</ul>
					<p className="mt-[14px] text-xs text-[#9AA3B2]">
						{t("resumeReview.reviewedAt", { date: reviewedAt })} ·{" "}
						{left > 0 ? t("resumeReview.leftToday", { left, limit: RESUME_REVIEW_DAILY_LIMIT }) : t("resumeReview.noneLeft")}
					</p>
				</div>
			</div>

			{result.strengths.length > 0 && (
				<SectionCard title={t("resumeReview.strengthsTitle")} subtitle={t("resumeReview.strengthsSubtitle")} delay={60}>
					<ul className="flex flex-col gap-[10px]">
						{result.strengths.map((s) => (
							<li key={s.title} className="flex gap-[10px]">
								<span className="mt-[2px] flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-full bg-[#2F9E56]">
									<CheckIcon className="h-[8px] w-[8px] text-white" />
								</span>
								<span className="text-sm text-[#141B2E]">
									{s.title}
									<span className="block text-xs leading-[17px] text-[#4B5468]">{s.detail}</span>
								</span>
							</li>
						))}
					</ul>
				</SectionCard>
			)}

			<SectionCard title={t("resumeReview.improvementsTitle")} subtitle={t("resumeReview.improvementsSubtitle")} delay={120}>
				<ul className="flex flex-col gap-[10px]">
					{result.improvements.map((item, i) => (
						<Improvement
							key={i}
							id={i}
							item={item}
							active={active === i}
							onResume={locatedIds.includes(i)}
							onShow={() => onShow(i)}
						/>
					))}
				</ul>
			</SectionCard>

			<SectionCard
				title={t("resumeReview.checksTitle")}
				subtitle={t("resumeReview.checksSubtitle", { passed, total: result.checks.length })}
				delay={180}
			>
				<ul className="flex flex-col gap-[8px]">
					{result.checks.map((c) => {
						const text = checkText(t, c);
						return (
							<li key={c.key} className="flex gap-[10px]">
								<span
									className={`mt-[2px] flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-full ${
										c.ok ? "bg-[#2F9E56]" : "bg-[#C2600A]"
									}`}
								>
									{c.ok ? (
										<CheckIcon className="h-[8px] w-[8px] text-white" />
									) : (
										<span className="text-[10px] font-semibold text-white">!</span>
									)}
								</span>
								<span className="text-sm text-[#141B2E]">
									{text.label}
									<span className="block text-xs leading-[17px] text-[#4B5468]">{text.detail}</span>
								</span>
							</li>
						);
					})}
				</ul>
			</SectionCard>

			<SectionCard
				title={t("resumeReview.skillGapsTitle")}
				subtitle={
					result.skillGaps.jobsLookedAt > 0
						? t("resumeReview.skillGapsSubtitle", { count: result.skillGaps.jobsLookedAt })
						: undefined
				}
				delay={240}
			>
				{result.skillGaps.jobsLookedAt === 0 ? (
					<p className="text-sm text-[#4B5468]">{t("resumeReview.skillGapsNoJobs")}</p>
				) : result.skillGaps.skills.length === 0 ? (
					<p className="text-sm text-[#4B5468]">{t("resumeReview.skillGapsNone")}</p>
				) : (
					<>
						<ul className="flex flex-wrap gap-[6px]">
							{result.skillGaps.skills.map((s) => (
								<li key={s.skill} className="rounded-full bg-brand-gold-soft px-[10px] py-[4px] text-xs text-[#141B2E]">
									{s.skill}
									<span className="text-brand-gold-dark"> · {t("resumeReview.jobsCount", { count: s.jobs })}</span>
								</li>
							))}
						</ul>
						<p className="mt-[10px] text-xs text-[#9AA3B2]">{t("resumeReview.skillGapsHint")}</p>
					</>
				)}
			</SectionCard>

			{result.profileNotes.length > 0 && (
				<SectionCard title={t("resumeReview.profileNotesTitle")} subtitle={t("resumeReview.profileNotesSubtitle")} delay={300}>
					<ul className="flex flex-col gap-[8px]">
						{result.profileNotes.map((note) => (
							<li key={note.kind} className="rounded-[12px] bg-[#F8FAFB] px-[12px] py-[10px] text-sm leading-[20px] text-[#4B5468]">
								{profileNoteText(t, note)}
							</li>
						))}
					</ul>
				</SectionCard>
			)}
		</>
	);
}

function Improvement({
	id,
	item,
	active,
	onResume,
	onShow,
}: {
	id: number;
	item: ReviewImprovement;
	active: boolean;
	/** Its quoted line was found on the resume, so it has a highlight there. */
	onResume: boolean;
	onShow: () => void;
}) {
	const { t } = useTranslation("common");
	const [copied, setCopied] = useState(false);
	const color = highlightColor(id);

	async function copy() {
		let ok = false;
		try {
			await navigator.clipboard.writeText(item.suggestion);
			ok = true;
		} catch {
			// The Clipboard API can be blocked (no window focus, older browsers) —
			// fall back to copying from a hidden text box.
			const box = document.createElement("textarea");
			box.value = item.suggestion;
			box.setAttribute("readonly", "");
			box.style.position = "fixed";
			box.style.opacity = "0";
			document.body.appendChild(box);
			box.select();
			ok = document.execCommand("copy");
			box.remove();
		}
		if (!ok) return;
		setCopied(true);
		setTimeout(() => setCopied(false), 1800);
	}

	return (
		<li
			id={`suggestion-${id}`}
			className="flex scroll-mt-[100px] flex-col gap-[8px] rounded-[14px] border bg-[#F8FAFB] p-[12px] transition-colors"
			// Outlined in its highlight colour while it's the one picked on the resume.
			style={{ borderColor: active ? color.edge : "#EAEDF2" }}
		>
			<div className="flex flex-wrap items-center gap-[6px]">
				<span
					className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
					style={{ background: color.edge }}
				>
					{id + 1}
				</span>
				<span className={`rounded-full px-[8px] py-[2px] text-xs ${PRIORITY_CLASS[item.priority]}`}>
					{t(`resumeReview.priority.${item.priority}`)}
				</span>
				<span className="text-xs text-[#9AA3B2]">{item.section}</span>
				{onResume && (
					<button type="button" onClick={onShow} className="ml-auto text-xs hover:underline" style={{ color: color.edge }}>
						{t("resumeReview.showOnResume")}
					</button>
				)}
			</div>
			{item.quote && (
				<p
					className="rounded-[4px] py-[2px] pl-[10px] pr-[6px] text-xs italic leading-[17px] text-[#4B5468]"
					style={{ borderLeft: `2px solid ${color.edge}`, background: onResume ? color.fill : undefined }}
				>
					&ldquo;{item.quote}&rdquo;
				</p>
			)}
			<p className="text-sm leading-[20px] text-[#141B2E]">{item.issue}</p>
			<div className="rounded-[10px] border border-[#FBE7B5] bg-[#FFFBF0] px-[12px] py-[9px]">
				<div className="flex items-start gap-[8px]">
					<p className="min-w-0 flex-1 text-xs leading-[18px] text-[#5C4A12]">
						<span className="font-semibold">{t("resumeReview.try")} </span>
						{item.suggestion}
					</p>
					<button
						type="button"
						onClick={copy}
						aria-label={t("resumeReview.copySuggestion")}
						className="flex h-[26px] shrink-0 items-center gap-[4px] rounded-full bg-white px-[9px] text-xs text-brand-gold-dark shadow-[0_1px_2px_rgba(0,0,0,0.06)] hover:bg-brand-gold-soft"
					>
						{copied ? <CheckIcon className="h-[10px] w-[10px]" /> : <CopyIcon className="h-[10px] w-[10px]" />}
						{copied ? t("resumeReview.copied") : t("resumeReview.copy")}
					</button>
				</div>
			</div>
		</li>
	);
}
