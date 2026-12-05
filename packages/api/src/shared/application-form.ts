// v1's Job Application Form (apps/web/src/components/application-form.tsx
// and the seeded form_groups): the sections a company can switch on or off,
// their fields, and the always-on declarations at the end. Shared by the API
// (to keep only known answers) and the pages (to draw the form). Labels are
// in the web's locales under applicationForm.*; the keys here match v1's
// saved JSON (application.application_form_data), so a v1 answer reads the
// same in v3.

/** One section: single fields, or rows the jobseeker can add more of. */
export type FormSectionDef =
	| { slug: string; key: string; kind: "fields"; fields: readonly string[] }
	| { slug: string; key: string; kind: "rows"; fields: readonly string[] }
	| { slug: string; key: string; kind: "note" };

/** In v1's order. `slug` is form_groups.slug; `key` is the JSON key v1 saves under. */
export const APPLICATION_FORM_SECTIONS: readonly FormSectionDef[] = [
	{
		slug: "personal-information",
		key: "personal",
		kind: "fields",
		fields: [
			"positionApplied",
			"fullName",
			"nricPassport",
			"email",
			"dateOfBirth",
			"tel",
			"address",
			"nationality",
			"race",
			"religion",
			"maritalStatus",
			"pregnant",
			"epfNo",
			"socsoNo",
			"incomeTaxNo",
		],
	},
	{
		slug: "family-information",
		key: "familyContacts",
		kind: "rows",
		fields: ["name", "relation", "occupation", "contactNumber"],
	},
	{ slug: "health", key: "healthNote", kind: "note" },
	{
		slug: "education",
		key: "educationEntries",
		kind: "rows",
		fields: ["educationLevel", "nameOfInstitution", "courseName", "yearCompleted"],
	},
	{
		slug: "other-training-certification",
		key: "trainingEntries",
		kind: "rows",
		fields: ["course", "institution", "qualifications", "year"],
	},
	{
		slug: "languages",
		key: "languageEntries",
		kind: "rows",
		fields: ["language", "speaking", "reading", "writing"],
	},
	{
		slug: "employment-history",
		key: "employmentHistoryEntries",
		kind: "rows",
		fields: ["company", "position", "fromYear", "toYear", "lastSalaryRange"],
	},
	{
		slug: "referrals",
		key: "referralEntries",
		kind: "rows",
		fields: ["name", "address", "telephone", "designation", "placeOfWork"],
	},
	{
		slug: "recommendation",
		key: "recommendationEntries",
		kind: "rows",
		fields: ["name", "relationship"],
	},
] as const;

export const APPLICATION_FORM_SLUGS = APPLICATION_FORM_SECTIONS.map((s) => s.slug);

/** v1's closing questions and declaration — always asked. */
export const APPLICATION_FORM_DECLARATIONS = [
	"criminalOffence",
	"prolongedIllness",
	"mentalHealthIssue",
	"ngoInvolvement",
	"remunerationExpected",
	"earliestAvailableDate",
	"confirmName",
	"confirmDate",
] as const;

/** Must be answered before sending (v1 sent anything; v3 asks for the signature at least). */
export const APPLICATION_FORM_REQUIRED = ["confirmName", "confirmDate"] as const;

export const APPLICATION_FORM_MAX_ROWS = 10;
export const APPLICATION_FORM_MAX_LENGTH = 500;

export type ApplicationFormData = Record<string, unknown>;

function cleanText(value: unknown): string {
	return typeof value === "string" ? value.trim().slice(0, APPLICATION_FORM_MAX_LENGTH) : "";
}

function cleanRecord(value: unknown, fields: readonly string[]): Record<string, string> {
	const src = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
	const out: Record<string, string> = {};
	for (const f of fields) out[f] = cleanText(src[f]);
	return out;
}

/**
 * Keeps only the fields of the sections the company asks for (plus the
 * declarations), trimmed; empty rows are dropped. Unknown keys are ignored.
 */
export function cleanApplicationForm(input: unknown, enabledSlugs: readonly string[]): ApplicationFormData {
	const src = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
	const out: ApplicationFormData = {};
	for (const section of APPLICATION_FORM_SECTIONS) {
		if (!enabledSlugs.includes(section.slug)) continue;
		if (section.kind === "note") out[section.key] = cleanText(src[section.key]);
		else if (section.kind === "fields") out[section.key] = cleanRecord(src[section.key], section.fields);
		else {
			const rows = Array.isArray(src[section.key]) ? (src[section.key] as unknown[]) : [];
			out[section.key] = rows
				.slice(0, APPLICATION_FORM_MAX_ROWS)
				.map((r) => cleanRecord(r, section.fields))
				.filter((r) => Object.values(r).some(Boolean));
		}
	}
	for (const key of APPLICATION_FORM_DECLARATIONS) out[key] = cleanText(src[key]);
	return out;
}

/** Reads a saved form (v1's or v3's JSON text); null if none or unreadable. */
export function parseApplicationForm(text: string | null | undefined): ApplicationFormData | null {
	if (!text) return null;
	try {
		const parsed = JSON.parse(text);
		return parsed && typeof parsed === "object" ? (parsed as ApplicationFormData) : null;
	} catch {
		return null;
	}
}
