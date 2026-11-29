CREATE TABLE `ai_interview_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`ai_interview_id` text NOT NULL,
	`position` integer NOT NULL,
	`question` text NOT NULL,
	`key_points` text DEFAULT '[]' NOT NULL,
	`media_key` text,
	`media_kind` text,
	`duration_seconds` integer,
	`speech_key` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`answered_at` text,
	`transcript` text,
	`score` integer,
	`evaluation` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`ai_interview_id`) REFERENCES `ai_interviews`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `aiInterviewQuestions_aiInterviewId_idx` ON `ai_interview_questions` (`ai_interview_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `ai_interview_questions_position_unique` ON `ai_interview_questions` (`ai_interview_id`,`position`);--> statement-breakpoint
CREATE TABLE `ai_interviews` (
	`id` text PRIMARY KEY NOT NULL,
	`application_id` text NOT NULL,
	`created_by_user_id` text,
	`status` text DEFAULT 'invited' NOT NULL,
	`answer_seconds` integer DEFAULT 30 NOT NULL,
	`deadline_at` text NOT NULL,
	`invite_sent_at` text DEFAULT (datetime('now')) NOT NULL,
	`consent_at` text,
	`started_at` text,
	`submitted_at` text,
	`completed_at` text,
	`report` text,
	`failure_reason` text,
	`recordings_expire_at` text,
	`recordings_deleted_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `application`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_interviews_application_id_unique` ON `ai_interviews` (`application_id`);--> statement-breakpoint
CREATE INDEX `aiInterviews_status_idx` ON `ai_interviews` (`status`);--> statement-breakpoint
CREATE TABLE `video_pitch_views` (
	`id` text PRIMARY KEY NOT NULL,
	`video_pitch_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`viewer_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`video_pitch_id`) REFERENCES `video_pitches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`viewer_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `video_pitch_views_pitch_organization_unique` ON `video_pitch_views` (`video_pitch_id`,`organization_id`);--> statement-breakpoint
CREATE TABLE `video_pitches` (
	`id` text PRIMARY KEY NOT NULL,
	`jobseeker_profile_id` text NOT NULL,
	`media_key` text NOT NULL,
	`duration_seconds` integer NOT NULL,
	`size_bytes` integer NOT NULL,
	`intro` text,
	`strengths` text DEFAULT '[]' NOT NULL,
	`visible` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`jobseeker_profile_id`) REFERENCES `jobseeker_profile`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `video_pitches_jobseeker_profile_id_unique` ON `video_pitches` (`jobseeker_profile_id`);--> statement-breakpoint
CREATE INDEX `videoPitches_jobseekerProfileId_idx` ON `video_pitches` (`jobseeker_profile_id`);