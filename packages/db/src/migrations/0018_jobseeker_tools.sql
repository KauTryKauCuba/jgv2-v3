CREATE TABLE `cover_letters` (
	`id` text PRIMARY KEY NOT NULL,
	`jobseeker_profile_id` text NOT NULL,
	`job_id` text,
	`company_name` text NOT NULL,
	`job_title` text NOT NULL,
	`job_posting_text` text NOT NULL,
	`content` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`jobseeker_profile_id`) REFERENCES `jobseeker_profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `cover_letters_profile_created_idx` ON `cover_letters` (`jobseeker_profile_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `resume_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`jobseeker_profile_id` text NOT NULL,
	`resume_url` text NOT NULL,
	`result` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`jobseeker_profile_id`) REFERENCES `jobseeker_profile`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `resume_reviews_profile_created_idx` ON `resume_reviews` (`jobseeker_profile_id`,`created_at`);