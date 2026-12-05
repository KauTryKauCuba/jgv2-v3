import type { PosterStyle } from "../../shared/posters";
import type { CompanyInfo, PostingContent } from "./content";

// No ICREAT_API_KEY: a clearly labelled sample poster, drawn as an SVG from
// the posting's own details, so the whole flow (generate, history,
// download) works in local dev — like the other AI features' sample data.

const escape = (text: string) =>
	text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Splits text into lines of at most `max` characters, at spaces. */
function wrap(text: string, max: number, maxLines: number): string[] {
	const words = text.split(/\s+/).filter(Boolean);
	const lines: string[] = [];
	let line = "";
	for (const word of words) {
		if (line && `${line} ${word}`.length > max) {
			lines.push(line);
			line = word;
		} else {
			line = line ? `${line} ${word}` : word;
		}
	}
	if (line) lines.push(line);
	if (lines.length > maxLines) {
		const kept = lines.slice(0, maxLines);
		kept[maxLines - 1] = `${kept[maxLines - 1]!.slice(0, max - 1)}…`;
		return kept;
	}
	return lines;
}

export function samplePosterSvg(content: PostingContent, company: CompanyInfo, style: PosterStyle): string {
	const playful = style === "playful";
	const bg = playful
		? '<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#BEE3F8"/><stop offset="1" stop-color="#FFFFFF"/></linearGradient>'
		: '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#141B2E"/><stop offset="1" stop-color="#1FA6C9"/></linearGradient>';
	const ink = playful ? "#1B2A57" : "#141B2E";
	const accent = playful ? "#F28C28" : "#1FA6C9";
	const title = wrap(content.title, 22, 2);
	const requirements = content.requirementLines.slice(0, 5).map((line, i) => `${i + 1}. ${line}`);
	const facts = [`Location: ${content.location || "—"}`, `Salary: ${content.salaryLine}`, `Type: ${content.employmentType}`];

	const pillTop = 390;
	let y = pillTop + 92;
	const titleSvg = title
		.map((line) => {
			const t = `<text x="540" y="${y}" text-anchor="middle" font-size="64" font-weight="700" fill="#FFFFFF">${escape(line)}</text>`;
			y += 78;
			return t;
		})
		.join("");
	const pillHeight = title.length * 78 + 64;
	const cardTop = pillTop + pillHeight + 90;
	let ry = cardTop + 190;
	const reqSvg = requirements
		.map((line) => {
			const t = `<text x="150" y="${ry}" font-size="38" fill="${ink}">${escape(line.length > 42 ? `${line.slice(0, 41)}…` : line)}</text>`;
			ry += 64;
			return t;
		})
		.join("");
	let fy = ry + 44;
	const factSvg = facts
		.map((line) => {
			const t = `<text x="150" y="${fy}" font-size="36" fill="#4B5468">${escape(line.length > 44 ? `${line.slice(0, 43)}…` : line)}</text>`;
			fy += 58;
			return t;
		})
		.join("");
	const cardBottom = fy + 10;
	const footInk = playful ? ink : "#FFFFFF";

	return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920" font-family="Helvetica, Arial, sans-serif">
<defs>${bg}</defs>
<rect width="1080" height="1920" fill="url(#bg)"/>
<rect x="0" y="0" width="1080" height="140" fill="#E5484D"/>
<text x="540" y="64" text-anchor="middle" font-size="44" font-weight="800" fill="#FFFFFF" letter-spacing="6">SAMPLE POSTER</text>
<text x="540" y="112" text-anchor="middle" font-size="28" fill="#FFFFFF">Add ICREAT_API_KEY for a real AI-made poster</text>
<text x="540" y="310" text-anchor="middle" font-size="104" font-weight="800" fill="${footInk}">We're Hiring!</text>
<rect x="110" y="${pillTop}" width="860" height="${pillHeight}" rx="48" fill="${accent}"/>
${titleSvg}
<rect x="90" y="${cardTop}" width="900" height="${cardBottom - cardTop}" rx="36" fill="#FFFFFF"/>
<rect x="140" y="${cardTop + 50}" width="350" height="64" rx="12" fill="#FFE066"/>
<text x="160" y="${cardTop + 96}" font-size="38" font-weight="700" fill="${ink}">REQUIREMENTS</text>
${reqSvg}
${factSvg}
<text x="540" y="1700" text-anchor="middle" font-size="52" font-weight="700" fill="${footInk}">${escape(company.name)}</text>
${company.contactEmail ? `<text x="540" y="1766" text-anchor="middle" font-size="32" fill="${playful ? "#4B5468" : "#DDE7F0"}">Send your CV to ${escape(company.contactEmail)}</text>` : ""}
<rect x="330" y="1800" width="420" height="80" rx="40" fill="${accent}"/>
<text x="540" y="1853" text-anchor="middle" font-size="34" font-weight="700" fill="#FFFFFF">Apply now on JobGiga</text>
</svg>`;
}
