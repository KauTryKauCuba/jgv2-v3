ALTER TABLE `jobseeker_profile` ADD `ic_number` text;--> statement-breakpoint
ALTER TABLE `jobseeker_profile` ADD `ic_image_url` text;--> statement-breakpoint
ALTER TABLE `jobseeker_profile` ADD `ic_consent_at` text;--> statement-breakpoint
ALTER TABLE `jobseeker_profile` ADD `verification_status` text DEFAULT 'unverified';--> statement-breakpoint
ALTER TABLE `jobseeker_profile` ADD `verification_rejection_reason` text;