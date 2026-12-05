import { formGroups, JOB_APPLICATION_FORM_ID, organizationQuestions } from "@jobgiga-app/db/schema/forms";
import { and, asc, eq, inArray } from "drizzle-orm";
import { APPLICATION_FORM_SLUGS } from "../../shared/application-form";
import { inChunks } from "../jobs/queries";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export type FormSectionSetting = { id: string; slug: string; enabled: boolean };

/** The Job Application Form's sections (form_groups) — only the ones v3 knows how to draw. */
export async function loadFormGroups(db: AnyDb): Promise<{ id: string; slug: string }[]> {
	const rows = (await db
		.select({ id: formGroups.id, slug: formGroups.slug })
		.from(formGroups)
		.where(and(eq(formGroups.formId, JOB_APPLICATION_FORM_ID), eq(formGroups.isActive, true), eq(formGroups.allowDisplay, true)))
		.orderBy(asc(formGroups.displayOrder))) as { id: string; slug: string }[];
	return rows.filter((r) => APPLICATION_FORM_SLUGS.includes(r.slug));
}

/** Each company's sections with v1's on/off (organization_questions; no row = on). */
export async function loadFormSettings(db: AnyDb, organizationIds: string[]): Promise<Map<string, FormSectionSetting[]>> {
	const out = new Map<string, FormSectionSetting[]>();
	const ids = [...new Set(organizationIds)];
	if (ids.length === 0) return out;
	const groups = await loadFormGroups(db);
	const rows = (await inChunks(ids, (chunk) =>
		db
			.select({
				organizationId: organizationQuestions.organizationId,
				groupId: organizationQuestions.questionGroupId,
				isEnabled: organizationQuestions.isEnabled,
			})
			.from(organizationQuestions)
			.where(inArray(organizationQuestions.organizationId, chunk)),
	)) as { organizationId: string; groupId: string; isEnabled: boolean }[];
	const off = new Set(rows.filter((r) => !r.isEnabled).map((r) => `${r.organizationId}:${r.groupId}`));
	for (const orgId of ids) {
		out.set(
			orgId,
			groups.map((g) => ({ id: g.id, slug: g.slug, enabled: !off.has(`${orgId}:${g.id}`) })),
		);
	}
	return out;
}

/** The slugs a company asks for. */
export async function enabledFormSlugs(db: AnyDb, organizationId: string): Promise<string[]> {
	const settings = (await loadFormSettings(db, [organizationId])).get(organizationId) ?? [];
	return settings.filter((s) => s.enabled).map((s) => s.slug);
}
