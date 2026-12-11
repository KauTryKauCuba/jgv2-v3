import { JOBSEEKER_CODE_PREFIX } from "@jobgiga-app/api/shared/referrals";

// The code from a /ref/<code> link, kept until this person signs up (v1 keeps
// it in localStorage too). Jobseeker codes start "JS-"; any other is a company's.

const KEY = "jobgiga:referralCode";

export const referralRoleOf = (code: string) =>
	code.toUpperCase().startsWith(JOBSEEKER_CODE_PREFIX) ? ("jobseeker" as const) : ("employer" as const);

export function rememberReferralCode(code: string) {
	try {
		localStorage.setItem(KEY, code.trim().toUpperCase().slice(0, 60));
	} catch {
		// Private mode: they can still type it in.
	}
}

/** The remembered code, if it's one for this side. */
export function readReferralCode(role: "jobseeker" | "employer"): string | null {
	try {
		const code = localStorage.getItem(KEY);
		return code && referralRoleOf(code) === role ? code : null;
	} catch {
		return null;
	}
}

export function forgetReferralCode() {
	try {
		localStorage.removeItem(KEY);
	} catch {
		// Nothing to clear.
	}
}

export const referralLink = (code: string) => `${window.location.origin}/ref/${encodeURIComponent(code)}`;
