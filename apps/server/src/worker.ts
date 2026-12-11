// Cloudflare entrypoint. Reads config from the Worker's bindings/vars,
// picks the D1 driver and R2 storage (the only place this entrypoint
// decides those), and builds the shared app from app.ts. All actual logic
// lives there.
import { emailConfig } from "@jobgiga-app/api/lib/email/config";
import { runScheduledTasks } from "@jobgiga-app/api/lib/scheduler/run";
import { createR2Storage } from "@jobgiga-app/api/lib/storage/r2";
import { createD1Db } from "@jobgiga-app/db/d1";
import { env } from "cloudflare:workers";
import { createApp } from "./app";

const db = createD1Db(env.DB);
const storage = createR2Storage(env.STORAGE);

const app = createApp({ ...env, db, storage });

export default {
	fetch: app.fetch,
	// The Cron Trigger in wrangler.jsonc (every 5 minutes): due emails, and
	// once a day the reminders and auto-reject (packages/api lib/scheduler).
	scheduled(_controller: ScheduledController, _env: unknown, ctx: ExecutionContext) {
		ctx.waitUntil(
			runScheduledTasks(db, emailConfig(env), { firebaseServiceAccount: env.FIREBASE_SERVICE_ACCOUNT_JSON }).then(
				(r: unknown) => console.log("[scheduler]", JSON.stringify(r)),
				(err: unknown) => console.error("[scheduler] failed", err),
			),
		);
	},
} satisfies ExportedHandler;
