CREATE TABLE `site_themes` (
	`id` text PRIMARY KEY NOT NULL,
	`audience` text NOT NULL,
	`name` text NOT NULL,
	`preset_key` text,
	`colors` text NOT NULL,
	`banner` text NOT NULL,
	`effect` text DEFAULT 'none' NOT NULL,
	`effect_scope` text DEFAULT 'landing' NOT NULL,
	`is_active` integer DEFAULT false NOT NULL,
	`created_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `siteThemes_audience_idx` ON `site_themes` (`audience`);--> statement-breakpoint
CREATE UNIQUE INDEX `siteThemes_one_active_per_audience` ON `site_themes` (`audience`) WHERE "site_themes"."is_active" = 1;