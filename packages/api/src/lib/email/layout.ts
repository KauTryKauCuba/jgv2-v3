import type { EmailLanguage } from "./config";

// The redesign's email look (src/lib/email.ts): one narrow column, grey body
// text, a dark pill button, small grey print — the same for every email.

export function escapeHtml(text: string) {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Plain text with **bold** marks → safe HTML. */
function inline(text: string) {
	return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}
const plain = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "$1");

const FOOTER: Record<EmailLanguage, string> = {
	en: "You're getting this email because of your JobGiga account.",
	ms: "Anda menerima e-mel ini kerana akaun JobGiga anda.",
};

export type EmailBody = {
	language: EmailLanguage;
	subject: string;
	/** Paragraphs; **text** is shown bold. */
	lines: string[];
	button?: { label: string; url: string };
	/** Small grey print under the button. */
	smallPrint?: string[];
	/** A big code (the sign-in code), shown after the first line. */
	code?: string;
};

export function renderEmail(body: EmailBody): { subject: string; html: string; text: string } {
	const p = (text: string) => `<p style="font-size:14px;line-height:1.55;color:#4B5468;margin:0 0 12px">${inline(text)}</p>`;
	const small = (text: string) => `<p style="font-size:13px;line-height:1.5;color:#9AA3B2;margin:0 0 8px">${inline(text)}</p>`;
	const [first, ...rest] = body.lines;
	const html = `<!DOCTYPE html>
<html lang="${body.language}">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(body.subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff">
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;max-width:440px;margin:0 auto;padding:24px">
    <p style="font-size:16px;font-weight:600;color:#141B2E;margin:0 0 20px">JobGiga</p>
    ${first ? p(first) : ""}
    ${body.code ? `<p style="font-size:32px;font-weight:600;letter-spacing:6px;color:#141B2E;margin:12px 0 16px">${escapeHtml(body.code)}</p>` : ""}
    ${rest.map(p).join("\n    ")}
    ${
			body.button
				? `<p style="margin:20px 0"><a href="${escapeHtml(body.button.url)}" style="display:inline-block;background:#141B2E;color:#ffffff;text-decoration:none;font-size:14px;padding:10px 20px;border-radius:999px">${escapeHtml(body.button.label)}</a></p>`
				: ""
		}
    ${(body.smallPrint ?? []).map(small).join("\n    ")}
    <p style="font-size:12px;line-height:1.5;color:#C0C6D0;margin:24px 0 0;border-top:1px solid #EAEDF2;padding-top:12px">${escapeHtml(FOOTER[body.language])}</p>
  </div>
</body>
</html>`;
	const text = [
		...(first ? [plain(first)] : []),
		...(body.code ? [body.code] : []),
		...rest.map(plain),
		...(body.button ? [`${body.button.label}: ${body.button.url}`] : []),
		...(body.smallPrint ?? []).map(plain),
		"—",
		FOOTER[body.language],
	].join("\n\n");
	return { subject: body.subject, html, text };
}

/**
 * An email blast (v1's generateBlastEmailHtml): the same look, the admin's
 * own text — already sanitized HTML — and a way out.
 */
export function renderBlastEmail(body: { subject: string; contentHtml: string; unsubscribeUrl: string }): { subject: string; html: string; text: string } {
	const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(body.subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff">
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px">
    <p style="font-size:16px;font-weight:600;color:#141B2E;margin:0 0 20px">JobGiga</p>
    <div style="font-size:14px;line-height:1.55;color:#4B5468">${body.contentHtml}</div>
    <p style="font-size:12px;line-height:1.5;color:#9AA3B2;margin:24px 0 0;border-top:1px solid #EAEDF2;padding-top:12px">You're getting this because you signed up for JobGiga updates. <a href="${escapeHtml(body.unsubscribeUrl)}" style="color:#9AA3B2">Unsubscribe</a></p>
  </div>
</body>
</html>`;
	const text = `${htmlToText(body.contentHtml)}\n\n—\n\nYou're getting this because you signed up for JobGiga updates. Unsubscribe: ${body.unsubscribeUrl}`;
	return { subject: body.subject, html, text };
}

function htmlToText(html: string) {
	return html
		.replace(/<li[^>]*>/gi, "• ")
		.replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|ul|ol)>/gi, "\n")
		.replace(/<[^>]*>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, "&")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}
