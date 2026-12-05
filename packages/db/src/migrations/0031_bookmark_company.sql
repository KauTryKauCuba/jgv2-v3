CREATE TABLE `bookmark_company` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`user_id` text NOT NULL,
	`bookmarked_at` text DEFAULT (datetime('now')) NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `bookmarkCompany_companyId_idx` ON `bookmark_company` (`company_id`);--> statement-breakpoint
CREATE INDEX `bookmarkCompany_userId_idx` ON `bookmark_company` (`user_id`);--> statement-breakpoint
CREATE INDEX `bookmarkCompany_bookmarkedAt_idx` ON `bookmark_company` (`bookmarked_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `bookmarkCompany_unique` ON `bookmark_company` (`company_id`,`user_id`);