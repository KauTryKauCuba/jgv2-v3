// The redesign's src/lib/icreat.ts: the Poster generator's image model on
// icreat.ai. Plain fetch, so it runs on both Bun and Workers.

const ICREAT_BASE = "https://api.icreat.ai/v1";
// "Nano Banana 2" — Google's Gemini 3.1 Flash image model, as the redesign
// settled on after testing (it renders the poster's text correctly).
export const POSTER_IMAGE_MODEL = "google/gemini-3-1-flash-image";
// Validated and honoured by this model (camelCase `aspectRatio` is ignored).
const POSTER_ASPECT_RATIO = "9:16";
// Generation normally takes 1–2 minutes; past 10 a task is treated as
// stuck, so a dropped task can't block the company's posters forever.
export const POSTER_GENERATION_STALE_MS = 10 * 60 * 1000;

export type IcreatTaskResult =
	| { status: "PENDING" }
	| { status: "PROCESSING" }
	| { status: "SUCCEEDED"; imageUrl: string; costUsd: number | null }
	| { status: "FAILED"; error: string };

/** Starts one generation. `images`: reference images at public URLs ending .png/.jpg/.jpeg/.webp (the logo). */
export async function submitPosterImageTask(
	apiKey: string,
	prompt: string,
	images?: string[],
): Promise<{ ok: true; taskId: string } | { ok: false; error: string }> {
	try {
		const res = await fetch(`${ICREAT_BASE}/task/submit/${POSTER_IMAGE_MODEL}`, {
			method: "POST",
			signal: AbortSignal.timeout(15_000),
			headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
			body: JSON.stringify({
				prompt,
				outputFormat: "png",
				watermark: false,
				aspect_ratio: POSTER_ASPECT_RATIO,
				...(images && images.length > 0 ? { image: images.slice(0, 5) } : {}),
			}),
		});
		const data = (await res.json().catch(() => ({}))) as { task_id?: unknown };
		if (!res.ok || typeof data.task_id !== "string") {
			console.error("icreat poster image submit failed:", res.status, data);
			return { ok: false, error: "Couldn't start generating the poster." };
		}
		return { ok: true, taskId: data.task_id };
	} catch (err) {
		console.error("icreat poster image submit failed:", err);
		return { ok: false, error: "Couldn't reach the poster generation service." };
	}
}

export async function getPosterImageTaskResult(apiKey: string, taskId: string): Promise<IcreatTaskResult> {
	try {
		const res = await fetch(`${ICREAT_BASE}/task/result`, {
			method: "POST",
			signal: AbortSignal.timeout(15_000),
			headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
			body: JSON.stringify({ task_id: taskId }),
		});
		// biome-ignore lint: icreat's response is loosely typed.
		const data = (await res.json().catch(() => ({}))) as any;
		if (!res.ok) {
			console.error("icreat poster image result poll failed:", res.status, data);
			return { status: "FAILED", error: "Couldn't check the poster generation status." };
		}
		if (data.status === "SUCCEEDED") {
			const imageUrl = data.result?.[0]?.url;
			if (typeof imageUrl !== "string" || !imageUrl) {
				return { status: "FAILED", error: "Poster generation finished with no image." };
			}
			const cost =
				typeof data.costUSD === "number"
					? data.costUSD
					: typeof data.costUSD === "string"
						? Number.parseFloat(data.costUSD)
						: null;
			return { status: "SUCCEEDED", imageUrl, costUsd: cost !== null && Number.isFinite(cost) ? cost : null };
		}
		if (data.status === "FAILED") {
			console.error("icreat poster image task failed:", data.error_code, data.error_message);
			if (data.error_code === "INSUFFICIENT_BALANCE") {
				return { status: "FAILED", error: "Poster generation is out of credit — top up the icreat.ai account." };
			}
			return { status: "FAILED", error: "Poster generation failed. Try again." };
		}
		// Anything else ("SUBMITTED", a future value) is still in progress.
		return { status: "PROCESSING" };
	} catch (err) {
		console.error("icreat poster image result poll failed:", err);
		return { status: "FAILED", error: "Couldn't reach the poster generation service." };
	}
}
