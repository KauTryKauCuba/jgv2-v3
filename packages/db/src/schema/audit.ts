// v1's audit trail (packages/db/src/schema/audit.ts), copied as-is. Written by
// the audit middleware in packages/api/src/lib/audit/ for the actions listed
// there; read on Superadmin → Audit log.
import { sql } from "drizzle-orm";
import { sqliteTable, text, index } from "drizzle-orm/sqlite-core";

/**
 * Append-only audit trail. Captures who did what, when, and (for key
 * resources) the before/after state. Intentionally has NO foreign keys on
 * userId/organizationId so logs survive after the referenced row is deleted,
 * and NO updatedAt because rows must never be mutated.
 */
export const auditLogs = sqliteTable(
	"audit_logs",
	{
		id: text("id").primaryKey(),

		// actor — denormalized so the log is readable even after the user is deleted
		userId: text("user_id"),
		userEmail: text("user_email"),
		userRole: text("user_role"),

		// organization context (null for admin / jobseeker actions)
		organizationId: text("organization_id"),
		orgMemberRole: text("org_member_role"),

		// what happened — dot-notation oRPC path, e.g. "job.update"
		action: text("action").notNull(),

		// affected resource
		resourceType: text("resource_type"),
		resourceId: text("resource_id"),

		// JSON snapshots / sanitized input
		oldValues: text("old_values"),
		newValues: text("new_values"),

		// request metadata
		ipAddress: text("ip_address"),
		userAgent: text("user_agent"),

		// outcome
		status: text("status").notNull().default("success"),
		errorMessage: text("error_message"),

		createdAt: text("created_at")
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`),
	},
	(table) => [
		index("auditLogs_userId_idx").on(table.userId),
		index("auditLogs_action_idx").on(table.action),
		index("auditLogs_resourceType_idx").on(table.resourceType),
		index("auditLogs_organizationId_idx").on(table.organizationId),
		index("auditLogs_createdAt_idx").on(table.createdAt),
	],
);

export type AuditLog = typeof auditLogs.$inferSelect;
export type NewAuditLog = typeof auditLogs.$inferInsert;
