CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`user_email` text,
	`user_role` text,
	`organization_id` text,
	`org_member_role` text,
	`action` text NOT NULL,
	`resource_type` text,
	`resource_id` text,
	`old_values` text,
	`new_values` text,
	`ip_address` text,
	`user_agent` text,
	`status` text DEFAULT 'success' NOT NULL,
	`error_message` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auditLogs_userId_idx` ON `audit_logs` (`user_id`);--> statement-breakpoint
CREATE INDEX `auditLogs_action_idx` ON `audit_logs` (`action`);--> statement-breakpoint
CREATE INDEX `auditLogs_resourceType_idx` ON `audit_logs` (`resource_type`);--> statement-breakpoint
CREATE INDEX `auditLogs_organizationId_idx` ON `audit_logs` (`organization_id`);--> statement-breakpoint
CREATE INDEX `auditLogs_createdAt_idx` ON `audit_logs` (`created_at`);