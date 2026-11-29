CREATE TABLE `job_report` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`details` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jobReport_jobId_idx` ON `job_report` (`job_id`);--> statement-breakpoint
CREATE INDEX `jobReport_createdAt_idx` ON `job_report` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `jobReport_unique` ON `job_report` (`job_id`,`user_id`);--> statement-breakpoint
ALTER TABLE `application` ADD `screening_answers` text;--> statement-breakpoint
ALTER TABLE `application` ADD `screening_eligible` integer;--> statement-breakpoint
ALTER TABLE `application` ADD `screening_preferred_met` integer;--> statement-breakpoint
ALTER TABLE `application` ADD `screening_preferred_total` integer;--> statement-breakpoint
ALTER TABLE `job_event_log` ADD `user_id` text REFERENCES user(id);--> statement-breakpoint
CREATE INDEX `job_event_log_job_user_idx` ON `job_event_log` (`job_id`,`user_id`);