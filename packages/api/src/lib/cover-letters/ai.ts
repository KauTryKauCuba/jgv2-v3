import { aiUsage } from "@jobgiga-app/db/schema/ai-usage";
import { and, count, eq, gt } from "drizzle-orm";
import {
	COVER_LETTER_LANGUAGES,
	COVER_LETTER_LENGTHS,
	COVER_LETTER_TONES,
	type CoverLetterOptions,
	htmlToLines,
} from "../../shared/cover-letter-options";
import { formatSpokenLanguage } from "../../shared/languages";
import { plainTextToHtml } from "../../shared/rich-text";
import { type ProviderRaceAttempt, raceChatProviders } from "../ai/provider-race";
import { logAiUsage } from "../ai/usage";
import type { ApplicantProfile } from "../applicants/rows";
import { sanitizeDescriptionHtml } from "../sanitize-html";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// The redesign's src/lib/cover-letter-ai.ts: one cover letter written by the
// AI from the jobseeker's profile and a job posting. The prompt, the limit
// and the error messages are the redesign's. Changed for v3: MiMo only
// (through provider-race.ts, no DeepSeek), and with no MiMo key a clearly
// labelled sample letter (devStub) so the page works before keys exist.

// Each generation logs one usage row (the redesign raced two providers, so
// its 40 rows/day meant roughly 20–40 letters) — the same 40 is kept.
const DAILY_USAGE_ROW_LIMIT = 40;

const TONE_INSTRUCTION: Record<CoverLetterOptions["tone"], string> = {
	professional: "a polished, professional tone",
	friendly: "a warm, friendly and approachable tone, still appropriate for a job application",
	confident: "a confident, assertive tone that leads with achievements",
};
const LENGTH_INSTRUCTION: Record<CoverLetterOptions["length"], string> = {
	short: "2-3 short paragraphs (under 200 words)",
	standard: "3-5 paragraphs",
};
const LANGUAGE_INSTRUCTION: Record<CoverLetterOptions["language"], string> = {
	en: "Write it in English.",
	ms: "Write it entirely in formal Bahasa Malaysia (Bahasa Melayu), as used in Malaysian job applications.",
};

function systemPrompt(options: CoverLetterOptions) {
	return `You write cover letters for jobseekers on a Malaysian job platform. You are given the jobseeker's profile and a job title, job posting description, and company name they supply. Respond with ONLY a json object, no prose, matching exactly this shape:
{
  "coverLetter": string
}
"coverLetter" is a complete, ready-to-send cover letter addressed to the hiring team at the given company, written in the first person as the jobseeker, tailored to the job posting using only the skills/experience actually present in their profile — never invent experience, employers, or qualifications not present in the profile. Use ${TONE_INSTRUCTION[options.tone]}, ${LENGTH_INSTRUCTION[options.length]}. ${LANGUAGE_INSTRUCTION[options.language]} No placeholder brackets like "[Company Name]" — use the actual company name given. Do not include a subject line, letterhead, or the jobseeker's contact details block; start directly with the salutation.`;
}

// Only non-empty parts, so a missing field never reaches the AI as "null".
function joinParts(parts: (string | number | null | undefined)[], separator: string) {
	return parts.filter((p) => p !== null && p !== undefined && String(p).trim() !== "").join(separator);
}

function buildUserContent(profile: ApplicantProfile, companyName: string, jobTitle: string, jobPostingText: string) {
	const experience = profile.workExperiences
		.map((e) => {
			const header = `- ${e.title} at ${e.company}${e.isCurrent ? " (current)" : ""}`;
			const achievements = e.achievements ? htmlToLines(e.achievements, 4) : [];
			return achievements.length > 0 ? `${header}\n${achievements.map((a) => `  • ${a}`).join("\n")}` : header;
		})
		.join("\n");
	const education = profile.education
		.map((e) => `- ${joinParts([e.fieldOfStudy, e.institution], " at ")}${e.graduationYear ? ` (${e.graduationYear})` : ""}`)
		.join("\n");
	const certifications = profile.certifications.map((c) => `- ${joinParts([c.name, c.issuer, c.year], ", ")}`).join("\n");
	const languages = profile.languages
		.map((l) => `${formatSpokenLanguage(l.language, l.dialects)} (spoken: ${l.spokenLevel}, written: ${l.writtenLevel})`)
		.join(", ");
	const bio = profile.bio ? htmlToLines(profile.bio, 8).join(" ") : "";

	return `Jobseeker profile:
Name: ${profile.fullName}
Target role: ${profile.targetRole ?? ""}
Years of experience: ${profile.yearsExperience ?? "Not specified"}
Bio: ${bio || "Not provided"}
Professional skills: ${profile.professionalSkills.join(", ") || "Not provided"}
Soft skills: ${profile.softSkills.join(", ") || "Not provided"}
Other skills: ${profile.otherSkills.join(", ") || "Not provided"}
Languages: ${languages || "Not provided"}
Work experience:
${experience || "None listed"}
Education:
${education || "None listed"}
Certifications:
${certifications || "None listed"}

Target job:
Company: ${companyName}
Job title: ${jobTitle}
Job posting:
${jobPostingText}`;
}

/** Validates loose request input into options, falling back to defaults. */
export function parseCoverLetterOptions(value: unknown): CoverLetterOptions {
	const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
	return {
		tone: (COVER_LETTER_TONES as readonly string[]).includes(v.tone as string)
			? (v.tone as CoverLetterOptions["tone"])
			: "professional",
		length: (COVER_LETTER_LENGTHS as readonly string[]).includes(v.length as string)
			? (v.length as CoverLetterOptions["length"])
			: "standard",
		language: (COVER_LETTER_LANGUAGES as readonly string[]).includes(v.language as string)
			? (v.language as CoverLetterOptions["language"])
			: "en",
	};
}

/** True once this user has hit today's generation cap (rolling 24 hours, as in the redesign). */
async function overDailyLimit(db: AnyDb, userId: string) {
	// ai_usage.created_at is SQLite's "YYYY-MM-DD HH:MM:SS" (UTC) — compared as text.
	const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
	const [row] = (await db
		.select({ n: count() })
		.from(aiUsage)
		.where(and(eq(aiUsage.userId, userId), eq(aiUsage.feature, "cover_letter"), gt(aiUsage.createdAt, dayAgo)))) as {
		n: number;
	}[];
	return (row?.n ?? 0) >= DAILY_USAGE_ROW_LIMIT;
}

// Dev-mode only (no MiMo key): a clearly labelled sample letter, built from
// the profile and the posting so the page can be tried end to end.
function sampleLetter(profile: ApplicantProfile, companyName: string, jobTitle: string, options: CoverLetterOptions) {
	const skills = profile.professionalSkills.slice(0, 3).join(", ");
	if (options.language === "ms") {
		return [
			`[CONTOH — tiada kunci AI ditetapkan, ini bukan surat sebenar] Nada: ${options.tone}, panjang: ${options.length}.`,
			"Kepada Pasukan Pengambilan,",
			`Saya ingin memohon jawatan ${jobTitle} di ${companyName}.${skills ? ` Kemahiran saya dalam ${skills} sesuai dengan keperluan jawatan ini.` : ""}`,
			"Terima kasih kerana mempertimbangkan permohonan saya.",
			`Yang benar,\n${profile.fullName}`,
		].join("\n\n");
	}
	return [
		`[SAMPLE — no AI key is set, so this isn't a real letter] Tone: ${options.tone}, length: ${options.length}.`,
		"Dear Hiring Team,",
		`I'm writing to apply for the ${jobTitle} role at ${companyName}.${skills ? ` My skills in ${skills} fit what this role asks for.` : ""}`,
		"Thank you for considering my application.",
		`Kind regards,\n${profile.fullName}`,
	].join("\n\n");
}

/**
 * Writes one cover letter with the AI and returns it as sanitized HTML (ready
 * for the rich-text editor). Shared by "Generate" and "Regenerate". Logs
 * every provider attempt's usage.
 */
export async function generateCoverLetterContent(params: {
	db: AnyDb;
	mimoKey: string | null;
	userId: string;
	profile: ApplicantProfile;
	companyName: string;
	jobTitle: string;
	jobPostingText: string;
	options: CoverLetterOptions;
}): Promise<{ ok: true; content: string } | { ok: false; error: string; status: number }> {
	if (await overDailyLimit(params.db, params.userId)) {
		return {
			ok: false,
			error: "You've reached today's cover letter limit. Try again tomorrow — your saved letters are still here.",
			status: 429,
		};
	}

	const startedAt = Date.now();
	const attempts: Promise<ProviderRaceAttempt>[] = [];
	const result = await raceChatProviders({
		systemPrompt: systemPrompt(params.options),
		userContent: buildUserContent(params.profile, params.companyName, params.jobTitle, params.jobPostingText),
		mimoKey: params.mimoKey,
		temperature: 0.5,
		maxTokens: 1200,
		taskLabel: "cover letter generation",
		notConfiguredError: "Cover letter generation is not configured.",
		collectedAttempts: attempts,
		devStub: () =>
			JSON.stringify({
				coverLetter: sampleLetter(params.profile, params.companyName, params.jobTitle, params.options),
			}),
	});

	// Every attempt that completed gets its own usage row, not just the winner's.
	const settled = await Promise.allSettled(attempts);
	await Promise.all(
		settled
			.filter((r): r is PromiseFulfilledResult<ProviderRaceAttempt> => r.status === "fulfilled")
			.map((r) =>
				logAiUsage(params.db, {
					feature: "cover_letter",
					provider: r.value.provider,
					model: r.value.model,
					promptTokens: r.value.usage?.prompt_tokens ?? null,
					completionTokens: r.value.usage?.completion_tokens ?? null,
					totalTokens: r.value.usage?.total_tokens ?? null,
					durationMs: Date.now() - startedAt,
					userId: params.userId,
				}),
			),
	).catch((err) => console.error("AI usage logging failed:", err));

	if (!result.ok) return { ok: false, error: result.error, status: result.status };

	try {
		const parsed = JSON.parse(result.content) as { coverLetter?: unknown };
		if (typeof parsed.coverLetter !== "string" || !parsed.coverLetter.trim()) throw new Error("empty");
		// The LLM returns plain text (real "\n" line breaks) — converted to safe
		// HTML once here so it can be edited with RichTextEditor like every
		// other long-form field in the app.
		return { ok: true, content: sanitizeDescriptionHtml(plainTextToHtml(parsed.coverLetter.trim())) };
	} catch {
		return { ok: false, error: "Couldn't generate a cover letter. Try again.", status: 502 };
	}
}
