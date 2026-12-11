CREATE TABLE `hrgiga_forum_checkins` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`public_code` text NOT NULL,
	`checked_in_at` text DEFAULT (datetime('now')) NOT NULL,
	`checked_in_by_user_id` text,
	`notes` text,
	FOREIGN KEY (`checked_in_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hrgiga_forum_checkins_public_code_unique` ON `hrgiga_forum_checkins` (`public_code`);--> statement-breakpoint
CREATE TABLE `jobseeker_referral_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`user_id` text NOT NULL,
	`is_active` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobseeker_referral_codes_code_unique` ON `jobseeker_referral_codes` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `jobseeker_referral_codes_user_id_unique` ON `jobseeker_referral_codes` (`user_id`);--> statement-breakpoint
CREATE TABLE `jobseeker_referral_redemptions` (
	`id` text PRIMARY KEY NOT NULL,
	`referral_code_id` text NOT NULL,
	`referral_code` text NOT NULL,
	`referrer_user_id` text NOT NULL,
	`referred_user_id` text NOT NULL,
	`registered_at` text DEFAULT (datetime('now')) NOT NULL,
	`welcome_seen_at` text,
	FOREIGN KEY (`referral_code_id`) REFERENCES `jobseeker_referral_codes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`referrer_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`referred_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobseeker_referral_redemptions_referred_user_id_unique` ON `jobseeker_referral_redemptions` (`referred_user_id`);--> statement-breakpoint
CREATE INDEX `idx_jobseeker_referral_redemptions_referrer` ON `jobseeker_referral_redemptions` (`referrer_user_id`);--> statement-breakpoint
CREATE INDEX `idx_jobseeker_referral_redemptions_registered` ON `jobseeker_referral_redemptions` (`registered_at`);--> statement-breakpoint
CREATE TABLE `jobseeker_referral_tiers` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`target` integer NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobseeker_referral_tiers_user_target_unique` ON `jobseeker_referral_tiers` (`user_id`,`target`);--> statement-breakpoint
CREATE TABLE `referral_agents` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`name` text NOT NULL,
	`email` text,
	`phone_number` text,
	`employee_id` text,
	`ic_or_passport` text,
	`bank_name` text,
	`bank_account_number` text,
	`bank_account_holder` text,
	`status` text DEFAULT 'active' NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_referral_agents_org` ON `referral_agents` (`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_agents_status` ON `referral_agents` (`status`);--> statement-breakpoint
CREATE TABLE `referral_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`claim_number` text NOT NULL,
	`advice_number` text,
	`organization_id` text,
	`agent_id` text,
	`total_amount` integer NOT NULL,
	`claimed_company_ids` text,
	`invoice_media_id` integer,
	`invoice_key` text,
	`invoice_file_name` text,
	`invoice_number` text,
	`bank_name` text NOT NULL,
	`bank_account_number` text NOT NULL,
	`bank_account_holder` text NOT NULL,
	`status` text DEFAULT 'pending_review' NOT NULL,
	`requested_by_user_id` text,
	`requested_by_name` text,
	`reviewed_by_admin_id` text,
	`reviewed_at` text,
	`admin_notes` text,
	`revision_notes` text,
	`rejection_reason` text,
	`payment_proof_media_id` integer,
	`payment_proof_key` text,
	`payment_proof_file_name` text,
	`payout_reference` text,
	`paid_by_admin_id` text,
	`paid_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `referral_agents`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`requested_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`reviewed_by_admin_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`paid_by_admin_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_claims_claim_number_unique` ON `referral_claims` (`claim_number`);--> statement-breakpoint
CREATE INDEX `idx_referral_claims_org` ON `referral_claims` (`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_claims_agent` ON `referral_claims` (`agent_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_claims_status` ON `referral_claims` (`status`);--> statement-breakpoint
CREATE TABLE `referral_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`organization_id` text,
	`agent_id` text,
	`total_revenue_generated` integer DEFAULT 0 NOT NULL,
	`total_commission_earned` integer DEFAULT 0 NOT NULL,
	`total_referred_companies` integer DEFAULT 0 NOT NULL,
	`commission_percent` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT false NOT NULL,
	`archived_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `referral_agents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_codes_code_unique` ON `referral_codes` (`code`);--> statement-breakpoint
CREATE INDEX `idx_referral_codes_org` ON `referral_codes` (`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_codes_agent` ON `referral_codes` (`agent_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_codes_code` ON `referral_codes` (`code`);--> statement-breakpoint
CREATE TABLE `referral_commissions` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`referral_code_id` text NOT NULL,
	`beneficiary_organization_id` text,
	`agent_id` text,
	`referred_organization_id` text NOT NULL,
	`claim_id` text,
	`tier_id` text,
	`applied_commission_rate` integer NOT NULL,
	`cumulative_revenue_before_order` integer DEFAULT 0 NOT NULL,
	`order_amount` integer NOT NULL,
	`commission_amount` integer NOT NULL,
	`status` text DEFAULT 'unclaimed' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`referral_code_id`) REFERENCES `referral_codes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`beneficiary_organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `referral_agents`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`referred_organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`claim_id`) REFERENCES `referral_claims`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`tier_id`) REFERENCES `referral_tiers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_commissions_order_id_unique` ON `referral_commissions` (`order_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_commissions_beneficiary` ON `referral_commissions` (`beneficiary_organization_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_commissions_agent` ON `referral_commissions` (`agent_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_commissions_claim` ON `referral_commissions` (`claim_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_commissions_status` ON `referral_commissions` (`status`);--> statement-breakpoint
CREATE INDEX `idx_referral_commissions_order` ON `referral_commissions` (`order_id`);--> statement-breakpoint
CREATE TABLE `referral_redemptions` (
	`id` text PRIMARY KEY NOT NULL,
	`referral_code_id` text NOT NULL,
	`referral_code` text,
	`referrer_organization_id` text,
	`agent_id` text,
	`referred_organization_id` text NOT NULL,
	`registered_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`referral_code_id`) REFERENCES `referral_codes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`referrer_organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `referral_agents`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`referred_organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_redemptions_referred_organization_id_unique` ON `referral_redemptions` (`referred_organization_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_redemptions_referred_org` ON `referral_redemptions` (`referred_organization_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_redemptions_referrer_org` ON `referral_redemptions` (`referrer_organization_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_redemptions_agent` ON `referral_redemptions` (`agent_id`);--> statement-breakpoint
CREATE INDEX `idx_referral_redemptions_code` ON `referral_redemptions` (`referral_code_id`);--> statement-breakpoint
CREATE TABLE `referral_tiers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`tier_level` integer NOT NULL,
	`min_revenue` integer DEFAULT 0 NOT NULL,
	`max_revenue` integer,
	`commission_percent` integer NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_referral_tiers_level` ON `referral_tiers` (`tier_level`);--> statement-breakpoint
CREATE TABLE `promo_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`promo_type` text NOT NULL,
	`granted_by_admin_id` text,
	`granted_at` text NOT NULL,
	`starts_at` text NOT NULL,
	`ends_at` text NOT NULL,
	`discount_unlocks_at` text,
	`discount_percent` integer,
	`credit_granted_at` text,
	`discount_consumed_at` text,
	`activated_at` text,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`granted_by_admin_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `promoGrants_organizationId_idx` ON `promo_grants` (`organization_id`);--> statement-breakpoint
CREATE INDEX `promoGrants_status_idx` ON `promo_grants` (`status`);--> statement-breakpoint
CREATE INDEX `promoGrants_promoType_idx` ON `promo_grants` (`promo_type`);--> statement-breakpoint
CREATE TABLE `sales_inquiry` (
	`id` text PRIMARY KEY NOT NULL,
	`inquiry_type` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`first_name` text,
	`last_name` text,
	`full_name` text,
	`email` text NOT NULL,
	`phone` text,
	`phone_country_code` text,
	`company_name` text NOT NULL,
	`job_title` text,
	`company_website` text,
	`employee_count_band` text,
	`hr_management_method` text,
	`hr_management_other` text,
	`modules_interested` text,
	`partnership_types` text,
	`partnership_other_note` text,
	`message` text,
	`consent_contact` integer NOT NULL,
	`consent_privacy` integer NOT NULL,
	`source_page` text,
	`locale` text,
	`internal_notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sales_inquiry_type_status_idx` ON `sales_inquiry` (`inquiry_type`,`status`);--> statement-breakpoint
CREATE INDEX `sales_inquiry_type_created_idx` ON `sales_inquiry` (`inquiry_type`,`created_at`);--> statement-breakpoint
CREATE INDEX `sales_inquiry_source_created_idx` ON `sales_inquiry` (`source_page`,`created_at`);--> statement-breakpoint
CREATE INDEX `sales_inquiry_email_created_idx` ON `sales_inquiry` (`email`,`created_at`);--> statement-breakpoint
CREATE TABLE `email_blast` (
	`id` text PRIMARY KEY NOT NULL,
	`subject` text NOT NULL,
	`content` text NOT NULL,
	`sender` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `email_blast_recipient` (
	`id` text PRIMARY KEY NOT NULL,
	`blast_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`error_message` text,
	`sent_at` text,
	FOREIGN KEY (`blast_id`) REFERENCES `email_blast`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipient_id`) REFERENCES `pre_register`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `pre_register` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`status` text DEFAULT 'pre_register' NOT NULL,
	`is_internal` integer DEFAULT false NOT NULL,
	`unsubscribed` integer DEFAULT false NOT NULL,
	`zus_code` text,
	`code_sent` integer DEFAULT false NOT NULL,
	`code_sent_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pre_register_email_unique` ON `pre_register` (`email`);--> statement-breakpoint
CREATE TABLE `pre_register_setting` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `user_push_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`token` text NOT NULL,
	`device_id` text NOT NULL,
	`platform` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_push_tokens_user_id_idx` ON `user_push_tokens` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_push_tokens_user_id_device_id_unique` ON `user_push_tokens` (`user_id`,`device_id`);--> statement-breakpoint
CREATE TABLE `push_notification_blasts` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`type` text DEFAULT 'default' NOT NULL,
	`deep_link` text,
	`target_audience` text NOT NULL,
	`specific_user_ids` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`scheduled_at` text,
	`sent_at` text,
	`recipient_count` integer,
	`success_count` integer,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `pnblasts_status_scheduledAt_idx` ON `push_notification_blasts` (`status`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `pnblasts_createdBy_idx` ON `push_notification_blasts` (`created_by`);--> statement-breakpoint
CREATE TABLE `mobile_config` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`kind` text DEFAULT 'flag' NOT NULL,
	`label` text NOT NULL,
	`description` text,
	`enabled` integer DEFAULT false NOT NULL,
	`value_type` text,
	`value` text,
	`title` text,
	`image_media_id` integer,
	`image_key` text,
	`cta_label` text,
	`cta_url` text,
	`status` text,
	`display_frequency` text,
	`starts_at` text,
	`ends_at` text,
	`published_at` text,
	`priority` integer,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mobile_config_key_unique` ON `mobile_config` (`key`);--> statement-breakpoint
CREATE INDEX `mobileConfig_key_idx` ON `mobile_config` (`key`);--> statement-breakpoint
CREATE INDEX `mobileConfig_kind_idx` ON `mobile_config` (`kind`);--> statement-breakpoint
CREATE INDEX `mobileConfig_kind_status_idx` ON `mobile_config` (`kind`,`status`);--> statement-breakpoint
CREATE TABLE `learn_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_public` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `learn_class_speakers` (
	`id` text PRIMARY KEY NOT NULL,
	`class_id` text NOT NULL,
	`name` text NOT NULL,
	`title` text,
	`photo_key` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`class_id`) REFERENCES `learn_classes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `learn_class_speakers_class_idx` ON `learn_class_speakers` (`class_id`);--> statement-breakpoint
CREATE TABLE `learn_classes` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`location` text,
	`starts_at` text,
	`ends_at` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`image_key` text,
	`provider_name` text,
	`provider_logo_key` text,
	`level` text,
	`duration` text,
	`badge` text,
	`price_sen` integer,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `learn_categories`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `learn_classes_category_idx` ON `learn_classes` (`category_id`);--> statement-breakpoint
CREATE INDEX `learn_classes_status_idx` ON `learn_classes` (`status`);--> statement-breakpoint
CREATE TABLE `learn_join_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`class_id` text NOT NULL,
	`user_id` text NOT NULL,
	`affiliation` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`ticket_id` text,
	`requested_at` text DEFAULT (datetime('now')) NOT NULL,
	`decided_at` text,
	`decided_by_admin_id` text,
	`checked_in_at` text,
	FOREIGN KEY (`class_id`) REFERENCES `learn_classes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`decided_by_admin_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learn_join_requests_ticket_id_unique` ON `learn_join_requests` (`ticket_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `learn_join_requests_class_user_unique` ON `learn_join_requests` (`class_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `learn_join_requests_user_idx` ON `learn_join_requests` (`user_id`);