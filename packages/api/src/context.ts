import { session as sessionTable, user as userTable } from "@jobgiga-app/db/schema/auth";
import { eq } from "drizzle-orm";
import type { Context as HonoContext } from "hono";
import { type EmailConfig, toEmailLanguage } from "./lib/email/config";
import type { Storage } from "./lib/storage/types";

export type AiKeys = {
	mimoKey: string | null;
	perplexityKey: string | null;
	logoDevKey?: string | null;
	icreatKey?: string | null;
};

export type TwilioConfig = { keySid: string; keySecret: string; serviceSid: string } | null;

// biome-ignore lint: avoids a dependency cycle (packages/auth already
// depends on packages/db, and we don't want api -> auth -> ... loops just
// for a type import); auth.api.getSession's real return type still applies
// at the call site in app.ts.
type AnyAuth = any;

export type CreateContextOptions = {
	context: HonoContext;
	// The drizzle instance the entrypoint built (D1 on Cloudflare, SQLite
	// file on Bun/VPS) — same shared schema either way.
	db?: unknown;
	ai?: AiKeys;
	// The Better-Auth instance app.ts built for this request, used to read
	// the caller's session below.
	auth?: AnyAuth;
	// The entrypoint's storage (local folder on Bun, R2 on Cloudflare) —
	// same Storage interface either way.
	storage?: Storage;
	// Twilio Verify config, or null to fall back to the dev-mode stub (see
	// packages/api/src/lib/phone/verify.ts).
	phone?: TwilioConfig;
	// The redesign's superadmin owners (SUPERADMIN_EMAILS), lower-cased: the
	// platform admins who can add and remove other admins.
	superadminOwnerEmails?: string[];
	// Secrets for jobseekers' IC numbers (IC_ENCRYPTION_KEY, then BETTER_AUTH_SECRET).
	icSecrets?: string[];
	// Resend settings and the web app's address (lib/email/config.ts).
	email?: EmailConfig;
	// Firebase's service account (JSON), for push notifications to the mobile app.
	firebaseServiceAccount?: string | null;
};

// Built once per request and passed to every procedure. Reads the signed-in
// session (if any) via Better-Auth, as v1 does — protectedProcedure (see
// ../index.ts) rejects when this is null.
export async function createContext({ context, db, ai, auth, storage, phone, superadminOwnerEmails, icSecrets, email, firebaseServiceAccount }: CreateContextOptions) {
	const session = auth ? await auth.api.getSession({ headers: context.req.raw.headers }) : null;
	// v1's session.active_organization_id: the company this session has picked
	// in the company switcher (null = the person's first company). Read
	// straight from the row — the organization plugin that would expose it is
	// off (see packages/auth).
	let activeOrganizationId: string | null = null;
	// The site language the web app is showing (its x-jobgiga-lang header) —
	// emails this request queues for others (invites) use it.
	const language = toEmailLanguage(context.req.raw.headers.get("x-jobgiga-lang"));
	let storedLanguage: string | null = null;
	if (session && db) {
		// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite).
		const [row] = await (db as any)
			.select({ activeOrganizationId: sessionTable.activeOrganizationId, language: userTable.language })
			.from(sessionTable)
			.innerJoin(userTable, eq(userTable.id, sessionTable.userId))
			.where(eq(sessionTable.id, session.session.id))
			.limit(1);
		activeOrganizationId = (row?.activeOrganizationId as string | null) ?? null;
		storedLanguage = (row?.language as string | null) ?? null;
	}
	// Work that may finish after the response (the redesign's next/server
	// `after`): Cloudflare's waitUntil keeps the Worker alive for it; on Bun
	// the promise simply runs on.
	let waitUntil = (promise: Promise<unknown>) => {
		void promise.catch((err) => console.error("Background task failed:", err));
	};
	try {
		const executionCtx = context.executionCtx;
		waitUntil = (promise) => executionCtx.waitUntil(promise.catch((err) => console.error("Background task failed:", err)));
	} catch {
		// No ExecutionContext outside Workers (Hono throws when it's read).
	}
	// Remember the person's language for their emails, when it changes.
	if (session && db && language && language !== storedLanguage) {
		// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite).
		waitUntil((db as any).update(userTable).set({ language }).where(eq(userTable.id, session.user.id)));
	}
	return {
		headers: context.req.raw.headers,
		waitUntil,
		// This API's own origin (e.g. http://localhost:4401) — for building
		// the browser-facing URLs of stored files (see lib/uploads.ts).
		origin: new URL(context.req.url).origin,
		db,
		ai: ai ?? { mimoKey: null, perplexityKey: null },
		icSecrets: icSecrets ?? [],
		session,
		activeOrganizationId,
		storage,
		phone: phone ?? null,
		superadminOwnerEmails: superadminOwnerEmails ?? [],
		language,
		firebaseServiceAccount: firebaseServiceAccount ?? null,
		email: email ?? { apiKey: null, from: null, blastFrom: null, webOrigin: "http://localhost:4400", apiOrigin: null },
	};
}

export type Context = Awaited<ReturnType<typeof createContext>>;
