// The redesign's POSTER_STYLES (lib/poster-content.ts), shared with the web.
export const POSTER_STYLES = ["playful", "photo_corporate"] as const;
export type PosterStyle = (typeof POSTER_STYLES)[number];

export function isPosterStyle(value: unknown): value is PosterStyle {
	return typeof value === "string" && (POSTER_STYLES as readonly string[]).includes(value);
}

/** Past posters kept per posting in the history strip (newest first). */
export const POSTER_HISTORY_LIMIT = 20;
