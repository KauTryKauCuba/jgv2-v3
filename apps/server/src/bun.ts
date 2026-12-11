// VPS entrypoint. Reads config from process.env (via .env), picks the
// SQLite file driver and local-folder storage (the only place this
// entrypoint decides those), and builds the shared app from app.ts, then
// serves it with Bun's built-in server. All actual logic lives in app.ts.
import { emailConfig } from "@jobgiga-app/api/lib/email/config";
import { runScheduledTasks } from "@jobgiga-app/api/lib/scheduler/run";
import { createLocalStorage } from "@jobgiga-app/api/lib/storage/local";
import { createSqliteDb } from "@jobgiga-app/db/sqlite";
import { createApp } from "./app";

const port = Number(process.env.PORT ?? 4401);
const dbPath = process.env.DATABASE_PATH ?? "./data/jobgiga.db";
const storagePath = process.env.STORAGE_PATH ?? "./storage";

const db = createSqliteDb(dbPath);
const storage = createLocalStorage(storagePath);

const app = createApp({
	CORS_ORIGIN: process.env.CORS_ORIGIN,
	BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
	BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
	MIMO_API_KEY: process.env.MIMO_API_KEY,
	PERPLEXITY_API_KEY: process.env.PERPLEXITY_API_KEY,
	LOGO_DEV_API_KEY: process.env.LOGO_DEV_API_KEY,
	ICREAT_API_KEY: process.env.ICREAT_API_KEY,
	IC_ENCRYPTION_KEY: process.env.IC_ENCRYPTION_KEY,
	TWILIO_API_KEY_SID: process.env.TWILIO_API_KEY_SID,
	TWILIO_API_KEY_SECRET: process.env.TWILIO_API_KEY_SECRET,
	TWILIO_VERIFY_SERVICE_SID: process.env.TWILIO_VERIFY_SERVICE_SID,
	SUPERADMIN_EMAILS: process.env.SUPERADMIN_EMAILS,
	RESEND_API_KEY: process.env.RESEND_API_KEY,
	RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL,
	RESEND_BLAST_FROM_EMAIL: process.env.RESEND_BLAST_FROM_EMAIL,
	FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
	WEB_URL: process.env.WEB_URL,
	db,
	storage,
});

console.log(`Server listening on http://localhost:${port}`);

// The VPS's stand-in for the Cloudflare cron: every 5 minutes, only when
// RUN_SCHEDULED_TASKS=true (so a dev copy never auto-rejects applications
// or sends reminders by surprise). Emails a call queues still go out
// straight after it either way.
if (process.env.RUN_SCHEDULED_TASKS === "true") {
	const email = emailConfig({
		RESEND_API_KEY: process.env.RESEND_API_KEY,
		RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL,
		RESEND_BLAST_FROM_EMAIL: process.env.RESEND_BLAST_FROM_EMAIL,
		WEB_URL: process.env.WEB_URL,
		CORS_ORIGIN: process.env.CORS_ORIGIN,
		BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
	});
	const run = () =>
		runScheduledTasks(db, email, { firebaseServiceAccount: process.env.FIREBASE_SERVICE_ACCOUNT_JSON }).then(
			(r: unknown) => console.log("[scheduler]", JSON.stringify(r)),
			(err: unknown) => console.error("[scheduler] failed", err),
		);
	setTimeout(run, 10_000);
	setInterval(run, 5 * 60_000);
}

export default {
	port,
	fetch: app.fetch,
};
