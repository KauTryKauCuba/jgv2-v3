import { createAuthClient } from "better-auth/react";
import { adminClient, emailOTPClient } from "better-auth/client/plugins";
import { LANGUAGE_HEADER, siteLanguage } from "@/lib/site-language";

// Matches packages/auth: admin + email-OTP sign-in (redesign's flow — email
// + 6-digit code, no password). organizationClient isn't added yet since
// the server-side organization plugin is still disabled (see
// packages/auth/src/index.ts) — add it back alongside that.
export const authClient = createAuthClient({
	baseURL: import.meta.env.VITE_SERVER_URL,
	plugins: [adminClient(), emailOTPClient()],
	// The sign-in code email goes out in the language the visitor is reading.
	fetchOptions: {
		onRequest(context) {
			context.headers.set(LANGUAGE_HEADER, siteLanguage());
			return context;
		},
	},
});
