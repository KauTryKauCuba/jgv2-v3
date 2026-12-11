// Client-safe referral types and rules, shared by the API and the web app.

/** Why a jobseeker's referral code was refused (v1's reasons). */
export const REFERRAL_REJECT_REASONS = ["invalid_code", "inactive_code", "self_referral", "too_late", "already_referred"] as const;
export type ReferralRejectReason = (typeof REFERRAL_REJECT_REASONS)[number];

/** v1's commission request statuses (referral_claims.status). */
export const CLAIM_STATUSES = ["awaiting_invoice", "pending_review", "needs_revision", "sent_to_finance", "paid", "rejected"] as const;
export type ClaimStatusKey = (typeof CLAIM_STATUSES)[number];

/** A company's commission on one purchase by a company it referred. */
export type CommissionLineStatus = "unclaimed" | ClaimStatusKey;

export const REFERRAL_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const REFERRAL_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

/** Jobseeker codes always start like this; company codes are theirs to choose. */
export const JOBSEEKER_CODE_PREFIX = "JS-";

/** A company code: 3–30 of A–Z, 0–9, "-" and "_". */
export function cleanCompanyCode(value: string): string {
	return value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
}
