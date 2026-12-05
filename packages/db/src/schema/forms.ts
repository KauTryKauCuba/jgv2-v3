import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { organization } from "./auth";

// v1's form tables (packages/db/src/schema/forms.ts), as far as v3 uses
// them: the Job Application Form's sections and each company's on/off for
// them. v1's form_questions are not copied — v3's form lists its fields in
// the page, in English and Malay; the answers go to
// application.application_form_data as in v1. v1's evaluation and
// well-being tables are left out (v3 keeps the redesign's 5-point scorecard).

/** v1's seeded "Job Application Form". */
export const JOB_APPLICATION_FORM_ID = "form_job_application";

export const forms = sqliteTable(
	"forms",
	{
		id: text("id").primaryKey(),
		name: text("name").notNull(),
		description: text("description"),
		isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [index("forms_name_idx").on(table.name), index("forms_isActive_idx").on(table.isActive)],
);

/** A form's sections ("Personal Information", "Education", …). */
export const formGroups = sqliteTable(
	"form_groups",
	{
		id: text("id").primaryKey(),
		formId: text("form_id")
			.notNull()
			.references(() => forms.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		slug: text("slug").notNull(),
		description: text("description"),
		displayOrder: integer("display_order").notNull().default(0),
		allowDisplay: integer("allow_display", { mode: "boolean" }).default(true).notNull(),
		isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("formGroups_formId_idx").on(table.formId),
		index("formGroups_displayOrder_idx").on(table.displayOrder),
		index("formGroups_isActive_idx").on(table.isActive),
	],
);

/** A company's on/off for one section. No row = on (v1's default). */
export const organizationQuestions = sqliteTable(
	"organization_questions",
	{
		id: text("id").primaryKey(),
		organizationId: text("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		questionGroupId: text("question_group_id")
			.notNull()
			.references(() => formGroups.id, { onDelete: "cascade" }),
		isEnabled: integer("is_enabled", { mode: "boolean" }).default(true).notNull(),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("organizationQuestions_organizationId_idx").on(table.organizationId),
		index("organizationQuestions_questionGroupId_idx").on(table.questionGroupId),
		unique("organizationQuestions_org_group_unique").on(table.organizationId, table.questionGroupId),
	],
);
