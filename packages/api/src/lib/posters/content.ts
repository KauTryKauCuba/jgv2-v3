import type { EmployerPosting } from "../jobs/posting";
import { formatSalary } from "../../shared/job-posting-options";
import type { PosterStyle } from "../../shared/posters";

// The redesign's src/lib/poster-content.ts and the prompts from its
// poster/start route, unchanged: one prompt per style, with the posting's
// own text spelled out so the model renders it verbatim.

export function humanize(value: string): string {
	return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// Rich-text fields (responsibilities) are sanitized HTML — stripped to plain
// lines here, since the prompt is plain text.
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

export type PostingContent = {
	requirementLines: string[];
	responsibilityLines: string[];
	location: string;
	salaryLine: string;
	employmentType: string;
	title: string;
};

export function derivePostingContent(posting: EmployerPosting): PostingContent {
	const requirementLines = [
		...posting.skills.slice(0, 3).map((s) => `Proficiency in ${s}`),
		// 0 is a real requirement ("open to freshers"), not "no requirement".
		posting.minYearsExperience != null
			? posting.minYearsExperience > 0
				? `${posting.minYearsExperience}+ years experience`
				: "Open to fresh graduates"
			: null,
		posting.minQualificationTier ? `${humanize(posting.minQualificationTier)} qualification` : null,
	].filter((line): line is string => !!line);

	// A poster is public marketing — a salary hidden on the posting stays hidden here too.
	const salaryLine =
		(posting.showSalary && formatSalary(posting.salaryMin, posting.salaryMax, posting.salaryPeriod)) || "Salary undisclosed";

	return {
		requirementLines: requirementLines.length > 0 ? requirementLines : ["See full posting on JobGiga"],
		responsibilityLines: htmlToLines(posting.responsibilities, 4),
		location: posting.location,
		salaryLine,
		employmentType: humanize(posting.employmentType),
		title: posting.title,
	};
}

export type CompanyInfo = { name: string; contactEmail: string | null; hasLogo: boolean };

function logoInstruction(hasLogo: boolean): string {
	return hasLogo
		? "Use the attached logo image exactly as given, placed cleanly near the top — do not redraw, restyle, distort, or reinterpret it, just reproduce it faithfully at a small, clean size."
		: "No logo image is available — show the company name as clean bold text in the top-left corner instead. Do not invent or hallucinate a logo mark.";
}

function buildPlayfulPrompt(content: PostingContent, company: CompanyInfo): string {
	return `Create a warm, playful, approachable recruitment poster, vertical 9:16 composition (like an Instagram Story or WhatsApp Status) — styled like a hiring announcement pinned to a corkboard or desk, not a stiff corporate document.

BACKGROUND
Use a soft gradient sky-blue background (light blue to white), optionally with a few decorative clouds or a subtle grid-paper texture near the bottom edge.

MAIN CARD
Show a white sticky-note-style card, slightly rotated for a casual feel, pinned at the top with a glossy red or orange pushpin (a photorealistic-looking pin, small drop shadow). ${logoInstruction(company.hasLogo)} On the card, in bold rounded handwritten-feel or bold sans-serif typography (dark blue/navy), show:
We're Hiring!
Below that, "${content.title}" inside a rounded pill outline in a bright accent color (orange or teal).
Add a small "Apply now" rounded button in bold blue with white text on the card.
Scatter a couple of small playful decorative elements nearby (a paper airplane, a small butterfly, or sparkle accents) for warmth — subtle, not overwhelming.

REQUIREMENTS
Below the main card, on a second white card, show a bold header "REQUIREMENTS" highlighted with a bright yellow background box behind the text. Below it, list as a clean numbered list, verbatim, spelled exactly as given:
${content.requirementLines.map((r, i) => `${i + 1}. ${r}`).join("\n")}

Location: ${content.location}
Salary: ${content.salaryLine}
Employment Type: ${content.employmentType}

FOOTER
At the bottom, clearly show "${company.name}"${company.contactEmail ? ` and "Send your CV to ${company.contactEmail}"` : ""}, and "Apply now on JobGiga" in friendly bold text.

STYLE
Warm, friendly, approachable, a little playful — like a well-designed hiring poster a real HR/social team would post, not a sterile template. Bold rounded typography, bright but not garish colors, soft shadows, a slightly handcrafted "pinned note" feel. Avoid: stiff corporate minimalism, tiny illegible text.

TEXT RENDERING — VERY IMPORTANT
Every word must be spelled exactly as given above, crisp, fully legible, and rendered as a single clean pass of solid-colored characters. No placeholder text, no invented details. Do not double-print, ghost, overlap, or ripple any letters — if a word cannot be rendered cleanly at a given size, increase its size or shorten the surrounding layout rather than rendering it twice or blurred. Each list item must appear exactly once.`;
}

function buildPhotoCorporatePrompt(content: PostingContent, company: CompanyInfo): string {
	return `Create a polished, modern corporate recruitment poster, vertical 9:16 composition (like an Instagram Story or WhatsApp Status), in the style of a professional HR hiring announcement (like a real company's LinkedIn/Instagram hiring post — clean, trustworthy, a little vibrant, NOT a bare-bones text memo).

HEADER
${logoInstruction(company.hasLogo)}
Below or beside the logo, show a bold headline "We're Hiring!" in large, confident sans-serif typography (navy or dark charcoal), with "Hiring" noticeably larger/bolder than "We're".
Show "${content.title}" directly below the headline, inside a solid-color rounded rectangle badge (navy, teal, or brand-accent color) with white text — clearly readable and prominent.

PHOTO
Include a large, photorealistic photo of a smiling, professional-looking person in business/smart-casual attire, appropriate for the "${content.title}" role, positioned on the right side or as a large cropped circular portrait taking up roughly a third of the composition. The photo should look like genuine professional stock photography — natural lighting, confident and approachable expression, realistic (not illustrated, not cartoon). Add a thin colored ring or soft geometric accent shape behind/around the photo.

INFORMATION SECTIONS
Below the header, in a clean two-column layout with rounded card sections, thin dividers, and small line icons, include, verbatim, spelled exactly as given:
RESPONSIBILITIES
${content.responsibilityLines.length > 0 ? content.responsibilityLines.map((r) => `• ${r}`).join("\n") : "• See full posting on JobGiga"}
QUALIFICATIONS
${content.requirementLines.map((r) => `• ${r}`).join("\n")}

Location: ${content.location}
Salary: ${content.salaryLine}
Employment Type: ${content.employmentType}

Give each column generous width and line spacing — font size must stay large enough for every word to be read at a glance. If the text would otherwise feel cramped, shrink the photo or illustration area first, never the text.

FOOTER
At the bottom, show "${company.name}"${company.contactEmail ? `, "Send your CV to ${company.contactEmail}"` : ""}, and a bold "Apply Now" rounded button/badge in a bright accent color, plus "Apply now on JobGiga".

VISUAL STYLE
Confident corporate palette — navy/charcoal as the base, one vibrant accent color (blue, teal, or orange) for badges/buttons/highlights, white/light-grey backgrounds. Use color-blocked geometric shapes (rounded rectangles, circles, soft diagonal panels) for visual interest. Clean modern sans-serif typography throughout (Poppins/Montserrat/Inter style). This should look like a real, well-produced corporate recruitment graphic, not a generic AI flyer.

Avoid: cartoon/illustrated people, uncanny/distorted faces, cluttered layout, childish styling.

TEXT RENDERING — VERY IMPORTANT
Every word must be spelled exactly as given above, crisp, fully legible, and rendered as a single clean pass of solid-colored characters. No placeholder text, no invented details. Do not double-print, ghost, overlap, or ripple any letters — if a word cannot be rendered cleanly at a given size, increase its size or shorten the surrounding layout rather than rendering it twice or blurred. Each bullet point must appear exactly once.`;
}

export function buildPosterPrompt(posting: EmployerPosting, company: CompanyInfo, style: PosterStyle): string {
	const content = derivePostingContent(posting);
	return style === "playful" ? buildPlayfulPrompt(content, company) : buildPhotoCorporatePrompt(content, company);
}
