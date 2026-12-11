// Email settings, read once by the entrypoint (apps/server app.ts) like the
// other keys. Resend, as v1 and the redesign: RESEND_API_KEY and
// RESEND_FROM_EMAIL. Without them nothing is sent — each email is printed in
// the API terminal instead (dev mode), the same as the sign-in code was.

export type EmailConfig = {
	apiKey: string | null;
	from: string | null;
	// v1's separate sender for email blasts (RESEND_BLAST_FROM_EMAIL), so
	// complaints about marketing don't hurt everyday mail. Else `from`.
	blastFrom: string | null;
	// The web app's address, for the links in emails (WEB_URL, else the first CORS_ORIGIN).
	webOrigin: string;
	// This API's own address (BETTER_AUTH_URL), for one-click unsubscribe.
	apiOrigin: string | null;
};

export type EmailLanguage = "en" | "ms";

export function emailConfig(env: {
	RESEND_API_KEY?: string;
	RESEND_FROM_EMAIL?: string;
	RESEND_BLAST_FROM_EMAIL?: string;
	WEB_URL?: string;
	CORS_ORIGIN?: string;
	BETTER_AUTH_URL?: string;
}): EmailConfig {
	const webOrigin = (env.WEB_URL?.trim() || (env.CORS_ORIGIN ?? "http://localhost:4400").split(",")[0]!.trim()).replace(/\/$/, "");
	return {
		apiKey: env.RESEND_API_KEY?.trim() || null,
		from: env.RESEND_FROM_EMAIL?.trim() || null,
		blastFrom: env.RESEND_BLAST_FROM_EMAIL?.trim() || null,
		webOrigin,
		apiOrigin: env.BETTER_AUTH_URL?.trim().replace(/\/$/, "") || null,
	};
}

/** "en" or "ms" from anything (a header, a stored value); null if it's neither. */
export function toEmailLanguage(value: string | null | undefined): EmailLanguage | null {
	const v = value?.trim().toLowerCase().slice(0, 2);
	return v === "ms" ? "ms" : v === "en" ? "en" : null;
}
