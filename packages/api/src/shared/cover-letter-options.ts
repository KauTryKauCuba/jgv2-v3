// The redesign's src/lib/cover-letter-options.ts (client-safe): the choices
// shown on the Cover Letters page and accepted by create/regenerate. The
// labels are translated on the web (coverLetters.tone.*, .length.*,
// .language.*), so only the values live here.

export const COVER_LETTER_TONES = ["professional", "friendly", "confident"] as const;
export const COVER_LETTER_LENGTHS = ["standard", "short"] as const;
export const COVER_LETTER_LANGUAGES = ["en", "ms"] as const;

export type CoverLetterOptions = {
	tone: (typeof COVER_LETTER_TONES)[number];
	length: (typeof COVER_LETTER_LENGTHS)[number];
	language: (typeof COVER_LETTER_LANGUAGES)[number];
};

export const DEFAULT_COVER_LETTER_OPTIONS: CoverLetterOptions = {
	tone: "professional",
	length: "standard",
	language: "en",
};

/** True when rich-text HTML has no actual words in it (e.g. "<p></p>"). */
export function isBlankHtml(html: string) {
	return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().length === 0;
}

/** Rich-text HTML → its lines of plain text (the redesign's htmlToLines, lib/poster-content.ts). */
export function htmlToLines(html: string, maxLines: number): string[] {
	const text = html
		.replace(/<\/(p|li|div|br)>/gi, "\n")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">");
	return text
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.slice(0, maxLines);
}

/** The longest job posting text sent to the AI (the redesign's MAX_JOB_POSTING_TEXT_LENGTH). */
export const MAX_JOB_POSTING_TEXT_LENGTH = 6_000;
