-- v3's first ad approvals wrote ads.starts_at / ends_at as plain Malaysia days
-- ("2026-11-28"). v1 keeps full ISO timestamps, so convert those rows to
-- Malaysia midnight in UTC ("2026-11-27T16:00:00.000Z"), the format v3 writes now.
UPDATE `ads` SET `starts_at` = strftime('%Y-%m-%dT%H:%M:%fZ', `starts_at`, '-8 hours') WHERE length(`starts_at`) = 10;--> statement-breakpoint
UPDATE `ads` SET `ends_at` = strftime('%Y-%m-%dT%H:%M:%fZ', `ends_at`, '-8 hours') WHERE length(`ends_at`) = 10;
