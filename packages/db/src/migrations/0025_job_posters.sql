CREATE TABLE `job_posters` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`poster_key` text NOT NULL,
	`style` text NOT NULL,
	`created_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `job_posters_job_created_idx` ON `job_posters` (`job_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `job` ADD `poster_key` text;--> statement-breakpoint
ALTER TABLE `job` ADD `poster_generating_since` text;--> statement-breakpoint
ALTER TABLE `job` ADD `poster_task_id` text;--> statement-breakpoint
ALTER TABLE `job` ADD `poster_pending_style` text;