CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`actor_id` text,
	`audience` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`params` text,
	`link` text,
	`job_id` text,
	`application_id` text,
	`conversation_id` integer,
	`is_read` integer DEFAULT false NOT NULL,
	`read_at` text,
	`is_archived` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `application`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notifications_user_audience_created_idx` ON `notifications` (`user_id`,`audience`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_type_link_idx` ON `notifications` (`type`,`link`);--> statement-breakpoint
ALTER TABLE `ad_requests` ADD `live_notified_at` text;--> statement-breakpoint
ALTER TABLE `ad_requests` ADD `ending_notified_at` text;--> statement-breakpoint
ALTER TABLE `ad_requests` ADD `ended_notified_at` text;--> statement-breakpoint
-- Ads already running or over before this migration don't announce themselves now.
UPDATE `ad_requests` SET `live_notified_at` = datetime('now') WHERE `status` = 'approved' AND `start_date` <= date('now', '+8 hours');--> statement-breakpoint
UPDATE `ad_requests` SET `ending_notified_at` = datetime('now') WHERE `status` = 'approved' AND `end_date` <= date('now', '+8 hours', '+3 days');--> statement-breakpoint
UPDATE `ad_requests` SET `ended_notified_at` = datetime('now') WHERE `status` = 'approved' AND `end_date` <= date('now', '+8 hours');
