CREATE TABLE `email_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`to_email` text,
	`kind` text NOT NULL,
	`params` text,
	`link` text,
	`language` text,
	`notification_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`send_after` text DEFAULT (datetime('now')) NOT NULL,
	`sent_at` text,
	`error` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `emailOutbox_status_sendAfter_idx` ON `email_outbox` (`status`,`send_after`);--> statement-breakpoint
CREATE INDEX `emailOutbox_userId_idx` ON `email_outbox` (`user_id`);--> statement-breakpoint
CREATE INDEX `emailOutbox_kind_idx` ON `email_outbox` (`kind`);--> statement-breakpoint
ALTER TABLE `user` ADD `language` text;