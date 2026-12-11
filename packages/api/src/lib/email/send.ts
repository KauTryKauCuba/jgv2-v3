import type { EmailConfig } from "./config";

// One email through Resend's HTTP API (what the resend SDK in v1 and the
// redesign calls) — plain fetch, so it runs the same on Workers and Bun.

export type OutgoingEmail = {
	to: string;
	subject: string;
	html: string;
	text: string;
	/** Another sender than config.from (email blasts). */
	from?: string | null;
	headers?: Record<string, string>;
};
export type SendResult = { ok: true; id: string | null } | { ok: false; error: string };

/** v1's formatResendFrom: always "JobGiga <address>". */
export function formatFrom(raw: string, displayName = "JobGiga"): string {
	const cleaned = raw.replace(/[\r\n\0]/g, "").trim();
	const match = cleaned.match(/^(.+?)\s*<([^<>]+)>$/);
	return `${displayName} <${(match?.[2] ?? cleaned).trim()}>`;
}

export async function sendEmail(config: EmailConfig, email: OutgoingEmail): Promise<SendResult> {
	if (!config.apiKey || !config.from) {
		// Dev mode: show it in the API terminal so flows stay testable.
		console.log(`[email] (not sent — no RESEND_API_KEY) to ${email.to}: ${email.subject}\n${email.text}\n`);
		return { ok: true, id: null };
	}
	try {
		const res = await fetch("https://api.resend.com/emails", {
			method: "POST",
			headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
			body: JSON.stringify({
				from: formatFrom(email.from || config.from),
				to: [email.to],
				subject: email.subject.replace(/[\r\n]+/g, " "),
				html: email.html,
				text: email.text,
				...(email.headers ? { headers: email.headers } : {}),
			}),
		});
		const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
		// Resend answers errors (bad address, unverified domain) with a non-2xx and a message.
		if (!res.ok) return { ok: false, error: `${res.status} ${body.message ?? res.statusText}`.slice(0, 500) };
		return { ok: true, id: body.id ?? null };
	} catch (err) {
		return { ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 500) };
	}
}
