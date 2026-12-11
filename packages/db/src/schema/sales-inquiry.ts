import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

// v1's sales_inquiry (packages/db/src/schema/sales-inquiry.ts), unchanged:
// the leads on Superadmin → Leads, from the public HRGiga forms or typed in.

export const salesInquiry = sqliteTable(
	"sales_inquiry",
	{
		id: text("id").primaryKey(),
		inquiryType: text("inquiry_type", {
			enum: ["demo_request", "partnership", "product", "career"],
		}).notNull(),
		status: text("status", {
			enum: ["new", "contacted", "qualified", "closed", "spam"],
		})
			.notNull()
			.default("new"),
		firstName: text("first_name"),
		lastName: text("last_name"),
		fullName: text("full_name"),
		email: text("email").notNull(),
		phone: text("phone"),
		phoneCountryCode: text("phone_country_code"),
		companyName: text("company_name").notNull(),
		jobTitle: text("job_title"),
		companyWebsite: text("company_website"),
		employeeCountBand: text("employee_count_band"),
		hrManagementMethod: text("hr_management_method"),
		hrManagementOther: text("hr_management_other"),
		modulesInterested: text("modules_interested"), // JSON string
		partnershipTypes: text("partnership_types"), // JSON string
		partnershipOtherNote: text("partnership_other_note"),
		message: text("message"),
		consentContact: integer("consent_contact", { mode: "boolean" }).notNull(),
		consentPrivacy: integer("consent_privacy", { mode: "boolean" }).notNull(),
		sourcePage: text("source_page"),
		locale: text("locale"),
		internalNotes: text("internal_notes"),
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [
		index("sales_inquiry_type_status_idx").on(table.inquiryType, table.status),
		index("sales_inquiry_type_created_idx").on(table.inquiryType, table.createdAt),
		index("sales_inquiry_source_created_idx").on(table.sourcePage, table.createdAt),
		index("sales_inquiry_email_created_idx").on(table.email, table.createdAt),
	],
);
