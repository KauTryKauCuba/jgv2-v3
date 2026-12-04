CREATE TABLE `campaign_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`reward_id` text NOT NULL,
	`audience` text NOT NULL,
	`user_id` text,
	`phone` text NOT NULL,
	`user_email` text NOT NULL,
	`user_name` text,
	`status` text NOT NULL,
	`code_id` text,
	`reject_reason` text,
	`reviewed_by_email` text,
	`reviewed_at` text,
	`seen_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reward_id`) REFERENCES `campaign_rewards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`code_id`) REFERENCES `campaign_voucher_codes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `campaign_claims_reward_status_idx` ON `campaign_claims` (`reward_id`,`status`);--> statement-breakpoint
CREATE INDEX `campaign_claims_user_idx` ON `campaign_claims` (`user_id`,`audience`);--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_claims_campaign_user_unique` ON `campaign_claims` (`campaign_id`,`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_claims_campaign_phone_unique` ON `campaign_claims` (`campaign_id`,`phone`);--> statement-breakpoint
CREATE TABLE `campaign_rewards` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`audience` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`type` text DEFAULT 'voucher' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`details` text DEFAULT '' NOT NULL,
	`value_rm` real,
	`winner_count` integer DEFAULT 1 NOT NULL,
	`drawn_at` text,
	`announced_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_rewards_campaign_audience_unique` ON `campaign_rewards` (`campaign_id`,`audience`);--> statement-breakpoint
CREATE TABLE `campaign_voucher_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`reward_id` text NOT NULL,
	`code` text NOT NULL,
	`expires_on` text,
	`claim_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`reward_id`) REFERENCES `campaign_rewards`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_voucher_codes_claim_id_unique` ON `campaign_voucher_codes` (`claim_id`);--> statement-breakpoint
CREATE INDEX `campaign_voucher_codes_reward_claim_idx` ON `campaign_voucher_codes` (`reward_id`,`claim_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_voucher_codes_reward_code_unique` ON `campaign_voucher_codes` (`reward_id`,`code`);--> statement-breakpoint
CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`trigger` text DEFAULT 'phone_verified' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`needs_approval` integer DEFAULT true NOT NULL,
	`starts_at` text,
	`ends_at` text,
	`terms` text DEFAULT '' NOT NULL,
	`created_by_user_id` text,
	`ended_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `campaigns_status_idx` ON `campaigns` (`status`);