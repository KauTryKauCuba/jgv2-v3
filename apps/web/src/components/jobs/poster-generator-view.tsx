import type { PosterStyle } from "@jobgiga-app/api/shared/posters";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { EmployerDashboardShell } from "@/components/dashboard/employer-dashboard-shell";
import { CheckIcon } from "@/components/landing/icons";
import { SiriOrb } from "@/components/landing/siri-orb";
import { formatSalary } from "@/lib/jobs/format";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

// The redesign's PosterGeneratorView (src/components/PosterGeneratorView.tsx):
// pick a live posting and a style, generate a 9:16 poster, browse earlier
// ones and download. Generation runs on the server (icreat.ai, or a labelled
// sample poster without a key); the page polls until it's done, and the
// "generating" state lives on the posting, so it survives leaving the page.

const STYLE_SWATCH: Record<PosterStyle, string> = {
	playful: "linear-gradient(135deg, #BEE3F8, #FFFFFF)",
	photo_corporate: "linear-gradient(135deg, #141B2E, #1FA6C9)",
};

// Purely cosmetic: rotates the status text while polling.
const GENERATING_MESSAGES = [
	{ atSeconds: 0, key: "reading" },
	{ atSeconds: 8, key: "sketching" },
	{ atSeconds: 20, key: "generating" },
	{ atSeconds: 45, key: "almost" },
] as const;

const POLL_INTERVAL_MS = 4000;

export function PosterGeneratorView() {
	const { t } = useTranslation("common");
	return (
		<EmployerDashboardShell active="jobs" heading={t("poster.heading")} subheading={t("poster.subheading")}>
			<div className="mt-[16px]">
				<PosterGeneratorCard />
			</div>
		</EmployerDashboardShell>
	);
}

function PosterGeneratorCard() {
	const { t } = useTranslation("common");
	const queryClient = useQueryClient();
	const pageQuery = useQuery({ ...orpc.posters.page.queryOptions(), meta: { suppressErrorToast: true } });
	const postings = pageQuery.data?.postings ?? [];
	const styles = pageQuery.data?.styles ?? (["playful", "photo_corporate"] as const);

	const [selectedId, setSelectedId] = useState("");
	const [selectedStyle, setSelectedStyle] = useState<PosterStyle>("playful");
	const [nowMs, setNowMs] = useState(() => Date.now());
	const [startError, setStartError] = useState<string | null>(null);
	// Which poster is previewed, tied to its posting — switching postings
	// (or a new poster replacing the latest) drops it on its own.
	const [viewedPoster, setViewedPoster] = useState<{ postingId: string; url: string } | null>(null);

	const selected = postings.find((p) => p.id === selectedId) ?? null;
	// Source of truth for "is anything generating": the posting itself.
	const generatingPosting = postings.find((p) => p.posterGeneratingSince) ?? null;

	const updatePosting = (id: string, patch: Partial<(typeof postings)[number]>) =>
		queryClient.setQueryData(orpc.posters.page.queryKey(), (old) =>
			old ? { ...old, postings: old.postings.map((p) => (p.id === id ? { ...p, ...patch } : p)) } : old,
		);

	// While one generates: tick the elapsed time every second and ask the
	// server every few seconds — straight away too, so a poster that finished
	// while the page was closed shows at once.
	useEffect(() => {
		if (!generatingPosting) return;
		const postingId = generatingPosting.id;
		let cancelled = false;
		const poll = () => {
			queryClient
				.fetchQuery({ ...orpc.posters.status.queryOptions({ input: { jobId: postingId } }), staleTime: 0 })
				.then((data) => {
					if (cancelled || data.generating) return;
					updatePosting(postingId, { posterUrl: data.posterUrl, posterGeneratingSince: null });
					if (!data.posterUrl && data.error) setStartError(data.error);
					queryClient.invalidateQueries({ queryKey: orpc.posters.history.queryKey({ input: { jobId: postingId } }) });
				})
				.catch(() => {
					// A blip — the next tick retries.
				});
		};
		poll();
		const tick = setInterval(() => setNowMs(Date.now()), 1000);
		const timer = setInterval(poll, POLL_INTERVAL_MS);
		return () => {
			cancelled = true;
			clearInterval(tick);
			clearInterval(timer);
		};
		// Keyed on the id alone, so the timers don't restart on every update.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [generatingPosting?.id]);

	const historyQuery = useQuery({
		...orpc.posters.history.queryOptions({ input: { jobId: selectedId } }),
		enabled: !!selectedId,
		meta: { suppressErrorToast: true },
	});
	const history = historyQuery.data?.posters ?? [];

	const start = useMutation(
		orpc.posters.start.mutationOptions({
			onMutate: () => setStartError(null),
			onSuccess: (data, input) => {
				updatePosting(input.jobId, { posterGeneratingSince: data.posterGeneratingSince, posterUrl: null });
				setNowMs(Date.now());
			},
			onError: (err) => setStartError(err.message || t("poster.startFailed")),
			meta: { suppressErrorToast: true },
		}),
	);

	function generate() {
		if (!selected || generatingPosting || start.isPending) return;
		start.mutate({ jobId: selected.id, style: selectedStyle });
	}

	async function download(title: string, url: string) {
		// Fetched first: the file lives on the API, and a cross-origin
		// <a download> would just open it instead of saving.
		try {
			const res = await fetch(url, { credentials: "include" });
			const blob = await res.blob();
			const extension = blob.type === "image/svg+xml" ? "svg" : blob.type === "image/jpeg" ? "jpg" : "png";
			const href = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = href;
			link.download = `${title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-poster.${extension}`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(href), 1000);
		} catch {
			window.open(url, "_blank", "noopener");
		}
	}

	const elapsedSeconds =
		selected?.posterGeneratingSince && selected.id === generatingPosting?.id
			? Math.max(0, Math.floor((nowMs - new Date(selected.posterGeneratingSince).getTime()) / 1000))
			: 0;
	const messageKey = [...GENERATING_MESSAGES].reverse().find((m) => elapsedSeconds >= m.atSeconds)?.key ?? "reading";

	const salaryOf = (p: (typeof postings)[number]) =>
		(p.showSalary && formatSalary(t, p.salaryMin, p.salaryMax, p.salaryPeriod)) || t("landing.jobs.salary.notDisclosed");

	if (pageQuery.isPending) {
		return <p className="text-sm text-[#9AA3B2]">{t("poster.loading")}</p>;
	}
	if (pageQuery.isError) {
		return <p className="text-sm text-red-500">{pageQuery.error.message || t("poster.loadFailed")}</p>;
	}

	return (
		<div className="flex flex-col gap-[16px] lg:flex-row lg:items-start">
			<div className={`animate-fade-in-up min-w-0 lg:flex-1 ${gradientFrameClass("teal")}`} data-db="poster.posting">
				<div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
					<p className="text-sm text-[#141B2E]">{t("poster.postingTitle")}</p>
					<p className="mt-[2px] text-xs text-[#9AA3B2]">{t("poster.postingHint")}</p>

					{postings.length === 0 ? (
						<p className="mt-[16px] rounded-[12px] bg-[#F8FAFB] p-[14px] text-xs text-[#9AA3B2]">{t("poster.noPostings")}</p>
					) : (
						<div role="radiogroup" aria-label={t("poster.postingTitle")} className="mt-[16px] flex flex-col gap-[6px]">
							{postings.map((p) => {
								const isSelected = selected?.id === p.id;
								const isGenerating = p.id === generatingPosting?.id;
								const isReady = !!p.posterUrl;
								return (
									<button
										key={p.id}
										type="button"
										role="radio"
										aria-checked={isSelected}
										onClick={() => setSelectedId(p.id)}
										className={`flex items-start justify-between gap-[8px] rounded-[12px] border px-[14px] py-[10px] text-left transition-colors ${
											isSelected
												? "border-brand-teal-dark bg-brand-teal-soft"
												: isReady
													? "border-[#B9EAC0] bg-[#F1FBF2] hover:bg-[#E7F8E9]"
													: "border-black/[0.1] hover:bg-black/[0.03]"
										}`}
									>
										<div className="min-w-0 flex-1">
											<div className="flex flex-wrap items-center gap-[6px]">
												<p className={`truncate text-sm ${isSelected ? "text-brand-teal-dark" : "text-[#141B2E]"}`}>{p.title}</p>
												{isReady && (
													<span className="flex shrink-0 items-center gap-[3px] rounded-full bg-[#E3F9E5] px-[8px] py-[1px] text-xs text-[#1F7A3F]">
														<CheckIcon className="h-[9px] w-[9px]" />
														{t("poster.ready")}
													</span>
												)}
												{isGenerating && (
													<span className="flex shrink-0 items-center gap-[4px] rounded-full bg-[#F1F4F8] px-[8px] py-[1px] text-xs text-[#4B5468]">
														<span className="h-[6px] w-[6px] shrink-0 animate-pulse rounded-full bg-brand-teal-dark" />
														{t("poster.generatingBadge")}
													</span>
												)}
											</div>
											<p className="mt-[2px] truncate text-xs text-[#9AA3B2]">{p.location || t("poster.locationNotSet")}</p>
											<p className="truncate text-xs text-[#9AA3B2]">{salaryOf(p)}</p>
										</div>
										{isSelected && <CheckIcon className="mt-[3px] h-[11px] w-[11px] shrink-0 text-brand-teal-dark" />}
									</button>
								);
							})}
						</div>
					)}
				</div>
			</div>

			<div className={`min-w-0 lg:sticky lg:top-[85px] lg:w-[340px] lg:shrink-0 ${gradientFrameClass("teal")}`} data-db="poster.generator">
				<div className="flex flex-col gap-[14px] rounded-[19px] bg-white p-[16px] sm:p-[22px]">
					<div>
						<p className="text-sm text-[#141B2E]">{t("poster.generatorTitle")}</p>
						<p className="mt-[2px] text-xs text-[#9AA3B2]">{t("poster.generatorHint")}</p>
					</div>

					{postings.length > 0 && selected && selected.id !== generatingPosting?.id && (
						<div role="radiogroup" aria-label={t("poster.styleLabel")} className="flex flex-col gap-[6px]">
							{styles.map((key) => (
								<button
									key={key}
									type="button"
									role="radio"
									aria-checked={selectedStyle === key}
									onClick={() => setSelectedStyle(key)}
									className={`flex items-center gap-[10px] rounded-[12px] border px-[10px] py-[8px] text-left transition-colors ${
										selectedStyle === key ? "border-brand-teal-dark bg-brand-teal-soft" : "border-black/[0.1] hover:bg-black/[0.03]"
									}`}
								>
									<span className="h-[28px] w-[28px] shrink-0 rounded-[8px]" style={{ background: STYLE_SWATCH[key] }} aria-hidden />
									<span className="min-w-0 flex-1">
										<span className={`block text-xs ${selectedStyle === key ? "text-brand-teal-dark" : "text-[#141B2E]"}`}>
											{t(`poster.styles.${key}.label`)}
										</span>
										<span className="block truncate text-[11px] text-[#9AA3B2]">{t(`poster.styles.${key}.description`)}</span>
									</span>
									{selectedStyle === key && <CheckIcon className="h-[11px] w-[11px] shrink-0 text-brand-teal-dark" />}
								</button>
							))}
						</div>
					)}

					{postings.length === 0 ? null : !selected ? (
						<p className="text-xs text-[#9AA3B2]">{t("poster.selectPosting")}</p>
					) : selected.id === generatingPosting?.id ? (
						<div className="flex flex-col items-center gap-[10px] rounded-[14px] bg-[#F8FAFB] p-[18px] text-center">
							<SiriOrb className="h-[22px] w-[22px]" active />
							<p className="text-xs text-[#141B2E]">{t(`poster.messages.${messageKey}`)}</p>
							<div className="h-[6px] w-full overflow-hidden rounded-full bg-black/[0.06]">
								<div className="poster-progress-indeterminate h-full w-1/3 rounded-full bg-brand-teal-dark" />
							</div>
							<p className="text-xs text-[#9AA3B2]">{t("poster.elapsed", { seconds: elapsedSeconds })}</p>
							<p className="text-xs text-[#9AA3B2]">{t("poster.leaveHint")}</p>
						</div>
					) : selected.posterUrl ? (
						<>
							{(() => {
								const displayedUrl = viewedPoster?.postingId === selected.id ? viewedPoster.url : selected.posterUrl;
								const isLatest = displayedUrl === selected.posterUrl;
								return (
									<>
										<div className="overflow-hidden rounded-[14px] border border-[#EAEDF2]">
											<img
												src={displayedUrl}
												alt={t("poster.alt", { title: selected.title })}
												className="aspect-[9/16] w-full object-cover"
											/>
										</div>
										{!isLatest && (
											<p className="text-xs text-[#9AA3B2]">
												{t("poster.viewingPrevious")}{" "}
												<button
													type="button"
													onClick={() => setViewedPoster(null)}
													className="text-brand-teal-dark underline underline-offset-2"
												>
													{t("poster.backToLatest")}
												</button>
											</p>
										)}
										<button
											type="button"
											onClick={() => download(selected.title, displayedUrl)}
											className="flex h-[38px] items-center justify-center rounded-full bg-brand-teal-dark text-sm text-white transition-opacity hover:opacity-90"
										>
											{t("poster.download")}
										</button>
									</>
								);
							})()}
							<button
								type="button"
								onClick={generate}
								disabled={!!generatingPosting || start.isPending}
								className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-[#141B2E] hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-50"
							>
								{t("poster.generateAnother")}
							</button>
							{startError && <p className="text-xs text-red-500">{startError}</p>}

							{history.length > 1 && (
								<div>
									<p className="text-xs text-[#9AA3B2]">{t("poster.history")}</p>
									<div className="mt-[6px] flex gap-[8px] overflow-x-auto pb-[2px]">
										{history.map((h) => {
											const shown = (viewedPoster?.postingId === selected.id ? viewedPoster.url : selected.posterUrl) === h.posterUrl;
											return (
												<button
													key={h.id}
													type="button"
													onClick={() => setViewedPoster({ postingId: selected.id, url: h.posterUrl })}
													className={`shrink-0 overflow-hidden rounded-[8px] border-2 transition-colors ${
														shown ? "border-brand-teal-dark" : "border-transparent hover:border-black/[0.1]"
													}`}
													title={new Date(h.createdAt).toLocaleString()}
												>
													<img src={h.posterUrl} alt="" className="aspect-[9/16] h-[70px] object-cover" />
												</button>
											);
										})}
									</div>
								</div>
							)}
						</>
					) : (
						<>
							<button
								type="button"
								onClick={generate}
								disabled={!!generatingPosting || start.isPending}
								className="flex h-[38px] items-center justify-center rounded-full bg-brand-teal-dark text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
							>
								{start.isPending ? t("poster.starting") : t("poster.generate")}
							</button>
							<p className="text-xs text-[#9AA3B2]">
								{generatingPosting ? t("poster.oneAtATime", { title: generatingPosting.title }) : t("poster.timeHint")}
							</p>
							{startError && <p className="text-xs text-red-500">{startError}</p>}
						</>
					)}
				</div>
			</div>
		</div>
	);
}
