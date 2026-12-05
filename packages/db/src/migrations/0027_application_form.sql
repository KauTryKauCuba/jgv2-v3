CREATE TABLE `form_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`form_id` text NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`description` text,
	`display_order` integer DEFAULT 0 NOT NULL,
	`allow_display` integer DEFAULT true NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `formGroups_formId_idx` ON `form_groups` (`form_id`);--> statement-breakpoint
CREATE INDEX `formGroups_displayOrder_idx` ON `form_groups` (`display_order`);--> statement-breakpoint
CREATE INDEX `formGroups_isActive_idx` ON `form_groups` (`is_active`);--> statement-breakpoint
CREATE TABLE `forms` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `forms_name_idx` ON `forms` (`name`);--> statement-breakpoint
CREATE INDEX `forms_isActive_idx` ON `forms` (`is_active`);--> statement-breakpoint
CREATE TABLE `organization_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`question_group_id` text NOT NULL,
	`is_enabled` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_group_id`) REFERENCES `form_groups`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `organizationQuestions_organizationId_idx` ON `organization_questions` (`organization_id`);--> statement-breakpoint
CREATE INDEX `organizationQuestions_questionGroupId_idx` ON `organization_questions` (`question_group_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `organizationQuestions_org_group_unique` ON `organization_questions` (`organization_id`,`question_group_id`);--> statement-breakpoint
INSERT OR IGNORE INTO `forms` (`id`, `name`, `description`, `is_active`) VALUES ('form_job_application', 'Job Application Form', 'This form will be sent to job seeker once employer invite job seeker to the interview.', 1);--> statement-breakpoint
INSERT OR IGNORE INTO `form_groups` (`id`, `form_id`, `name`, `slug`, `description`, `display_order`, `allow_display`, `is_active`) VALUES
('fg_personal_info', 'form_job_application', 'Personal Information', 'personal-information', 'Personal details and identification information', 1, 1, 1),
('fg_family_info', 'form_job_application', 'Family Information / Emergency Contact', 'family-information', 'Family and emergency contact details', 2, 1, 1),
('fg_health', 'form_job_application', 'Health', 'health', 'Health-related information', 3, 1, 1),
('fg_education', 'form_job_application', 'Education', 'education', 'Educational background and qualifications', 4, 1, 1),
('fg_training', 'form_job_application', 'Other Training / Certification', 'other-training-certification', 'Additional training and certifications', 5, 1, 1),
('fg_languages', 'form_job_application', 'Languages', 'languages', 'Language proficiency', 6, 1, 1),
('fg_employment', 'form_job_application', 'Employment History', 'employment-history', 'Previous work experience', 7, 1, 1),
('fg_referrals', 'form_job_application', 'Referrals', 'referrals', 'Professional references', 8, 1, 1),
('fg_recommendation', 'form_job_application', 'Recommendation', 'recommendation', 'Recommendations from relatives or friends', 9, 1, 1);
