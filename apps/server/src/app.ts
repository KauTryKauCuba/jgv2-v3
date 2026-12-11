import { createContext } from "@jobgiga-app/api/context";
import { emailConfig, toEmailLanguage } from "@jobgiga-app/api/lib/email/config";
import { renderOtpEmail } from "@jobgiga-app/api/lib/email/kinds";
import { flushOutbox, outboxHasNew, storedLanguageForEmail } from "@jobgiga-app/api/lib/email/outbox";
import { unsubscribeFromBlasts } from "@jobgiga-app/api/routers/pre-register";
import { sendEmail } from "@jobgiga-app/api/lib/email/send";
import {
	adForMediaKey,
	canPlayAiInterviewAnswer,
	canReadChatFile,
	canReadIcDocument,
	canReadReferralFile,
	isReferralFileKey,
	canReadPrivateFile,
	canSeeUnreviewedAd,
	canWatchVideoPitch,
	isAdMediaKey,
	isAiInterviewKey,
	isChatFileKey,
	isIcDocumentKey,
	isPrivateFileKey,
	isPublicFileKey,
	isVideoPitchKey,
} from "@jobgiga-app/api/lib/storage/file-access";
import type { Storage } from "@jobgiga-app/api/lib/storage/types";
import { icSecrets } from "@jobgiga-app/api/lib/jobseeker/ic-number";
import { CONTENT_TYPE_BY_EXTENSION } from "@jobgiga-app/api/lib/uploads";
import { appRouter } from "@jobgiga-app/api/routers/index";
import { createAuth } from "@jobgiga-app/auth";
import { ORPCError, onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

export type AppEnv = {
	CORS_ORIGIN?: string;
	BETTER_AUTH_SECRET?: string;
	BETTER_AUTH_URL?: string;
	// AI provider keys (MiMo/Perplexity), for onboarding's company
	// lookup and resume parsing. Missing keys fall back to dev-mode stubs —
	// see packages/api/src/lib/ai/.
	MIMO_API_KEY?: string;
	PERPLEXITY_API_KEY?: string;
	// Company logos for the employer AI lookup (logo.dev); optional — falls back to the site favicon.
	LOGO_DEV_API_KEY?: string;
	// The Poster generator's image model (icreat.ai, as in the redesign).
	// Missing → a labelled sample poster (packages/api/src/lib/posters/).
	ICREAT_API_KEY?: string;
	// Encrypts jobseekers' IC numbers (falls back to BETTER_AUTH_SECRET, like v1).
	IC_ENCRYPTION_KEY?: string;
	// Twilio Verify, for onboarding's phone verification. Missing keys fall
	// back to a dev-mode stub (see packages/api/src/lib/phone/verify.ts).
	TWILIO_API_KEY_SID?: string;
	TWILIO_API_KEY_SECRET?: string;
	TWILIO_VERIFY_SERVICE_SID?: string;
	// The redesign's superadmin owners: comma-separated emails. Owners can add
	// and remove platform admins on /superadmin/admins (admins are v1's
	// user.role = "admin"); everyone else with that role can't.
	SUPERADMIN_EMAILS?: string;
	// Email through Resend (v1 and the redesign): the API key and the sender
	// address. Missing → emails are printed in the API terminal instead.
	RESEND_API_KEY?: string;
	RESEND_FROM_EMAIL?: string;
	// v1's separate sender for email blasts (default: RESEND_FROM_EMAIL).
	RESEND_BLAST_FROM_EMAIL?: string;
	// Firebase's service account (JSON), for push notifications to the mobile
	// app. Missing → push notifications can't be sent.
	FIREBASE_SERVICE_ACCOUNT_JSON?: string;
	// The web app's public address for links in emails (default: the first CORS_ORIGIN).
	WEB_URL?: string;
	// The drizzle instance the entrypoint built (D1 on Cloudflare, SQLite
	// file on Bun/VPS). Typed loosely until the schema has real tables —
	// narrow this once routers need to query it.
	db?: unknown;
	// The entrypoint's storage (local folder on Bun, R2 on Cloudflare).
	storage?: Storage;
};

// The one shared Hono app. Both entrypoints (worker.ts for Cloudflare,
// bun.ts for the VPS) build this same app and only differ in how they
// read config and how they listen. Keep all routing/logic here.
export function createApp(env: AppEnv) {
	const app = new Hono();

	app.use(logger());

	app.use(
		"/*",
		cors({
			origin: (env.CORS_ORIGIN ?? "http://localhost:4400").split(","),
			allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
			// x-jobgiga-lang: the site language, so emails go out in it.
			allowHeaders: ["Content-Type", "Authorization", "x-jobgiga-lang"],
			credentials: true,
		}),
	);

	// Better-Auth, same path as v1 (/api/auth/*). Built once per app instance
	// from the db/config this entrypoint picked — email + OTP code (matches
	// the redesign), not v1's password; social providers come later.
	const corsOrigins = (env.CORS_ORIGIN ?? "http://localhost:4400").split(",");
	const email = emailConfig(env);
	const auth = createAuth({
		db: env.db,
		corsOrigins,
		secret: env.BETTER_AUTH_SECRET ?? "dev-only-insecure-secret",
		baseURL: env.BETTER_AUTH_URL ?? "http://localhost:4401",
		// The redesign's sendOtpEmail: sent straight away (never stored), in the
		// language the visitor is looking at, else the one on their account.
		sendOtpEmail: async ({ email: to, otp, headers }) => {
			if (!email.apiKey || !email.from) {
				console.log(`[auth] OTP for ${to} (sign-in): ${otp}`);
				return;
			}
			let language = toEmailLanguage(headers?.get("x-jobgiga-lang"));
			if (!language && env.db) language = await storedLanguageForEmail(env.db, to);
			const sent = await sendEmail(email, { to, ...renderOtpEmail(otp, language ?? "en") });
			if (!sent.ok) {
				console.error("[auth] couldn't email the sign-in code", sent.error);
				throw new Error("We couldn't send the code. Check the email address and try again.");
			}
		},
	});

	app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));

	// Typed API calls from the web app (oRPC), same path as v1.
	const rpcHandler = new RPCHandler(appRouter, {
		// Unexpected errors reach the browser only as "Internal server error" —
		// print the real one in the API terminal (expected ORPCErrors are skipped).
		interceptors: [
			onError((error) => {
				if (!(error instanceof ORPCError) || error.code === "INTERNAL_SERVER_ERROR") console.error("[rpc]", error);
			}),
		],
	});

	app.use("/rpc/*", async (c, next) => {
		const { matched, response } = await rpcHandler.handle(c.req.raw, {
			prefix: "/rpc",
			context: await createContext({
				context: c,
				db: env.db,
				ai: {
					mimoKey: env.MIMO_API_KEY ?? null,
					perplexityKey: env.PERPLEXITY_API_KEY ?? null,
					logoDevKey: env.LOGO_DEV_API_KEY ?? null,
					icreatKey: env.ICREAT_API_KEY ?? null,
				},
				auth,
				storage: env.storage,
				icSecrets: icSecrets(env.IC_ENCRYPTION_KEY, env.BETTER_AUTH_SECRET ?? "dev-only-insecure-secret"),
				email,
				firebaseServiceAccount: env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || null,
				superadminOwnerEmails: (env.SUPERADMIN_EMAILS ?? "")
					.split(",")
					.map((email) => email.trim().toLowerCase())
					.filter(Boolean),
				phone:
					env.TWILIO_API_KEY_SID && env.TWILIO_API_KEY_SECRET && env.TWILIO_VERIFY_SERVICE_SID
						? {
								keySid: env.TWILIO_API_KEY_SID,
								keySecret: env.TWILIO_API_KEY_SECRET,
								serviceSid: env.TWILIO_VERIFY_SERVICE_SID,
							}
						: null,
			}),
		});
		if (matched) {
			// Emails the call queued go out once the response is on its way
			// (the scheduled run picks up anything this misses).
			if (outboxHasNew() && env.db) {
				const flush = flushOutbox(env.db, email);
				try {
					c.executionCtx.waitUntil(flush);
				} catch {
					// Bun: no ExecutionContext — the promise just runs on.
				}
			}
			return c.newResponse(response.body, response);
		}
		await next();
	});

	// Stored files (profile photos, resumes, certificates, …), by storage key —
	// the database only ever holds keys (portability rule #6). Signed-in only.
	// TODO(auth): per-file permissions (e.g. only the owner and employers they
	// applied to can open a resume) once applications exist.
	app.get("/files/*", async (c) => {
		const key = decodeURIComponent(c.req.path.slice("/files/".length));
		if (!key || key.includes("..") || !env.storage) return c.text("Not found.", 404);

		// Public without a session: company logos, and approved ads (they show on
		// the landing pages). Everything else needs a signed-in user.
		let isPublic = isPublicFileKey(key);
		const ad = isAdMediaKey(key) ? await adForMediaKey(env.db, key) : null;
		if (isAdMediaKey(key) && !ad) return c.text("Not found.", 404);
		if (ad?.approved) isPublic = true;
		if (!isPublic) {
			const session = await auth.api.getSession({ headers: c.req.raw.headers });
			if (!session) return c.text("Sign in first.", 401);
			// SSM certificates etc.: only the people allowed to see that file.
			if (isPrivateFileKey(key) && !(await canReadPrivateFile(env.db, session.user, key))) {
				return c.text("Not found.", 404);
			}
			// An ad waiting for review: only its company's team and admins.
			if (ad && !(await canSeeUnreviewedAd(env.db, session.user, ad.companyId))) {
				return c.text("Not found.", 404);
			}
			// A video pitch: its owner, employers they applied to (in hiring scope), admins.
			if (isVideoPitchKey(key) && !(await canWatchVideoPitch(env.db, session.user, session.session.id, key))) {
				return c.text("Not found.", 404);
			}
			// An IC document: only its jobseeker and platform admins.
			if (isIcDocumentKey(key) && !canReadIcDocument(session.user, key)) {
				return c.text("Not found.", 404);
			}
			// A chat attachment: only that conversation's two people.
			if (isChatFileKey(key) && !(await canReadChatFile(env.db, session.user, key))) {
				return c.text("Not found.", 404);
			}
			// A referral invoice or receipt: that company's Owners/Admins and platform admins.
			if (isReferralFileKey(key) && !(await canReadReferralFile(env.db, session.user, key))) {
				return c.text("Not found.", 404);
			}
			// An AI interview answer: the jobseeker and that application's hiring team.
			if (isAiInterviewKey(key) && !(await canPlayAiInterviewAnswer(env.db, session.user, session.session.id, key))) {
				return c.text("Not found.", 404);
			}
		}
		// Candidate recordings: never kept by any cache.
		const noStore = isAiInterviewKey(key) || isIcDocumentKey(key) || isReferralFileKey(key);

		const bytes = await env.storage.read(key);
		if (!bytes) return c.text("Not found.", 404);
		const extension = key.split(".").pop()?.toLowerCase() ?? "";
		const headers: Record<string, string> = {
			"Content-Type": CONTENT_TYPE_BY_EXTENSION[extension] ?? "application/octet-stream",
			"Cache-Control": isPublic ? "public, max-age=3600" : noStore ? "private, no-store" : "private, max-age=3600",
			"Accept-Ranges": "bytes",
		};
		// Byte ranges, so videos can seek (Safari won't play a video without them).
		const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("Range") ?? "");
		if (range && (range[1] || range[2])) {
			const size = bytes.byteLength;
			let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
			let end = range[1] && range[2] ? Number(range[2]) : size - 1;
			end = Math.min(end, size - 1);
			if (start > end || start >= size) {
				return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
			}
			start = Math.max(0, start);
			return new Response(bytes.slice(start, end + 1), {
				status: 206,
				headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}` },
			});
		}
		return new Response(bytes, { headers });
	});

	// v1's /unsubscribe: the bottom link of an email blast, and the mail
	// app's own one-click "Unsubscribe" button (RFC 8058), which posts here.
	// Opening it (GET) only goes to the page that asks: link scanners open
	// every link in an email.
	app.post("/unsubscribe", async (c) => {
		const id = c.req.query("id");
		if (id && env.db) await unsubscribeFromBlasts(env.db, id);
		return c.text("You have been unsubscribed.");
	});
	app.get("/unsubscribe", (c) => c.redirect(`${email.webOrigin}/unsubscribe?id=${encodeURIComponent(c.req.query("id") ?? "")}`));

	app.get("/", (c) => c.text("OK"));

	return app;
}
