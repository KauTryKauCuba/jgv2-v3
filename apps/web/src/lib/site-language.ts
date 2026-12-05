import i18n from "@/i18n";

// Sent with every API and sign-in call (x-jobgiga-lang): the server keeps
// each person's language (user.language) for their emails, and uses it for
// the sign-in code and the invites they send.
export const LANGUAGE_HEADER = "x-jobgiga-lang";

export function siteLanguage(): "en" | "ms" {
	return (i18n.resolvedLanguage ?? i18n.language ?? "en").startsWith("ms") ? "ms" : "en";
}
