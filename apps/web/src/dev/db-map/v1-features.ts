import type { DbMapEntry } from "./registry";

// Development-only: v1's features the redesign doesn't have — referrals,
// leads, pre-registration, promos, push notifications, the mobile app's
// settings, GigaLearn, the HRGiga Forum and Job Bonanza. v3 keeps v1's
// tables and column names (migration 0033); "(added)" marks what v1 has no
// table for.

const NONE = "— (not in the redesign)";
type Entry = Omit<DbMapEntry, "kind" | "v2"> & Partial<Pick<DbMapEntry, "kind" | "v2">>;
const v1Only = (entry: Entry): DbMapEntry => ({ kind: "v1", v2: NONE, ...entry });

export const V1_FEATURES: Record<string, DbMapEntry> = {
	// ── Referrals: jobseekers ──────────────────────────────────────────────
	"referral.jobseeker.code": v1Only({
		v1: "jobseeker_referral_codes.code · is_active",
		v3: "jobseeker_referral_codes (v1's): one code per account, off until JobGiga switches it on",
		api: "jobseeker.getReferralOverview",
		v3Api: "jobseeker.getReferralOverview",
	}),
	"referral.jobseeker.joined": v1Only({
		v1: "jobseeker_referral_redemptions.referrer_user_id → referred_user_id · registered_at",
		v3: "jobseeker_referral_redemptions (v1's)",
		api: "jobseeker.getReferralOverview",
		v3Api: "jobseeker.getReferralOverview",
	}),
	"referral.jobseeker.milestones": v1Only({
		v1: "jobseeker_referral_tiers.target",
		v3: "jobseeker_referral_tiers.target (v1's), against how many have joined",
		v3Api: "jobseeker.getReferralOverview",
	}),
	"referral.jobseeker.usedCode": v1Only({
		v1: "jobseeker_referral_redemptions.referral_code (the code this person joined with)",
		v3: "jobseeker_referral_redemptions (v1's): once per person, in their first days; welcome_seen_at = the welcome popup was shown",
		api: "jobseeker.applyReferralCode · jobseeker.getReferralEntryStatus",
		v3Api: "jobseeker.applyReferralCode · jobseeker.getReferralEntryStatus",
		note: "A /ref/JS-… link keeps the code in this browser until sign-up is finished.",
	}),
	// ── Referrals: companies ───────────────────────────────────────────────
	"referral.company.code": v1Only({
		kind: "shape",
		v1: "referral_codes.code · commission_percent · is_active (agent_id empty)",
		v2: "— (the redesign only shows the idea: “earn 10%”)",
		v3: "referral_codes (v1's). Off until a platform admin switches it on and picks the percentage.",
		api: "company.getReferralOverview",
		v3Api: "employer.referralSummary · employer.updateReferralCode",
	}),
	"referral.company.commission": v1Only({
		v1: "referral_commissions.commission_amount, by status (in sen)",
		v3: "referral_commissions (v1's): unclaimed = available; claimed ones count under their request's status",
		v3Api: "employer.referralSummary",
		note: "v1 adds a row for each paid order. v3 has no payments yet, so this stays RM 0.",
	}),
	"referral.company.claims": v1Only({
		v1: "referral_claims.claim_number · total_amount · status · invoice_media_id · payout_reference",
		v3: "referral_claims (v1's). The invoice and payment proof are invoice_key / payment_proof_key (added): v3 has no medias table.",
		api: "company.requestCommissionPayout",
		v3Api: "employer.requestCommissionPayout · uploadClaimInvoice · cancelCommissionClaim · listCommissionClaims",
		note: "The amount is added up on the server. v1 trusted the one the browser sent.",
	}),
	"referral.company.referred": v1Only({
		v1: "referral_redemptions.referrer_organization_id → referred_organization_id · registered_at",
		v3: "referral_redemptions (v1's)",
		v3Api: "employer.listReferredCompanies",
	}),
	"referral.company.assigned": v1Only({
		v1: "referral_agents (name, email) + referral_codes.agent_id",
		v3: "referral_agents + referral_codes.agent_id (v1's). Removing one sets referral_codes.archived_at.",
		v3Api: "employer.listAssignedReferralCodes · createAssignedReferralCode · deleteAssignedReferralCode",
		note: "v1 deletes the code, which takes its referrals and commission with it.",
	}),
	"onboarding.employer.referralCode": v1Only({
		v1: "referral_redemptions (new row)",
		v3: "referral_redemptions (v1's), when the company is created",
		api: "company.validateReferralCode",
		v3Api: "employer.validateReferralCode · employer.saveProfile",
	}),
	// ── Referrals: superadmin ──────────────────────────────────────────────
	"admin.referrals.jobseekers": v1Only({
		v1: "jobseeker_referral_codes.is_active + count of jobseeker_referral_redemptions",
		v3: "the same tables (v1's)",
		v3Api: "admin.listJobseekerReferrals · admin.toggleJobseekerReferralActivation",
	}),
	"admin.referrals.milestones": v1Only({
		v1: "jobseeker_referral_tiers.target",
		v3: "jobseeker_referral_tiers.target (v1's)",
		v3Api: "admin.addJobseekerReferralTier · deleteJobseekerReferralTier",
	}),
	"admin.referrals.leaderboard": v1Only({
		v1: "counted from jobseeker_referral_redemptions.registered_at",
		v3: "not stored: counted on each load",
		v3Api: "admin.getJobseekerReferralLeaderboard",
	}),
	"admin.referrals.companies": v1Only({
		v1: "referral_codes.commission_percent · is_active; the percentages on offer are referral_tiers",
		v3: "referral_codes + referral_tiers (v1's)",
		v3Api: "admin.listEmployerReferrals · toggleReferralActivation · updateReferralTiers",
	}),
	"admin.referrals.claims": v1Only({
		v1: "referral_claims.status: pending_review → sent_to_finance → paid (or needs_revision, rejected)",
		v3: "referral_claims.status (v1's values) · paid_at · payout_reference",
		v3Api: "admin.listEmployerCommissions · reviewEmployerCommission · markEmployerCommissionPaid",
	}),

	// ── Sales leads ────────────────────────────────────────────────────────
	"leads.page": v1Only({
		page: true,
		v1: "/hrgiga: a full product page for HRGiga (features, pricing) with a demo form. The partnership form is on /contact-us.",
		v2: "/hrgiga: both forms, in the redesign's style and in English and Malay.",
		note: "v1's product and pricing sections aren't in v3.",
	}),
	"leads.demo": v1Only({
		v1: "sales_inquiry (inquiry_type = demo_request)",
		v3: "sales_inquiry (v1's): first_name · last_name · email · phone_country_code · phone · company_name · employee_count_band · hr_management_method · modules_interested",
		api: "salesInquiry.requestDemo",
		v3Api: "salesInquiry.requestDemo",
	}),
	"leads.partnership": v1Only({
		v1: "sales_inquiry (inquiry_type = partnership)",
		v3: "sales_inquiry (v1's): full_name · job_title · company_website · partnership_types · consent_contact · consent_privacy",
		api: "salesInquiry.submitPartnership",
		v3Api: "salesInquiry.submitPartnership",
	}),
	"admin.leads.list": v1Only({
		v1: "sales_inquiry",
		v3: "sales_inquiry (v1's)",
		api: "salesInquiry.list",
		v3Api: "salesInquiry.list · create",
	}),
	"admin.leads.details": v1Only({
		v1: "sales_inquiry (one row)",
		v3: "sales_inquiry (v1's)",
		v3Api: "salesInquiry.list",
	}),
	"admin.leads.status": v1Only({
		v1: "sales_inquiry.status · internal_notes",
		v3: "sales_inquiry.status (new, contacted, qualified, closed, spam) · internal_notes (v1's)",
		api: "salesInquiry.updateStatus",
		v3Api: "salesInquiry.updateStatus",
	}),

	// ── Pre-registration ───────────────────────────────────────────────────
	"preRegister.form": v1Only({
		v1: "pre_register.email",
		v3: "pre_register.email (v1's); is_internal for @afed.com.my",
		api: "preRegister.subscribe",
		v3Api: "preRegister.subscribe",
		note: "v1 also emails a ZUS voucher guide (zus_code). Left out of v3.",
	}),
	"preRegister.unsubscribe": v1Only({
		v1: "pre_register.unsubscribed",
		v3: "pre_register.unsubscribed (v1's)",
		api: "preRegister.unsubscribe",
		v3Api: "preRegister.unsubscribe",
	}),
	"admin.preRegister.list": v1Only({
		v1: "pre_register · status = registered",
		v3: "pre_register (v1's). “Has an account” = there's a user with that email.",
		v3Api: "preRegister.list",
	}),
	"admin.preRegister.blasts": v1Only({
		v1: "email_blast · email_blast_recipient.status",
		v3: "email_blast · email_blast_recipient (v1's); each email goes out through email_outbox (v3's)",
		v3Api: "preRegister.listBlasts · preRegister.blastEmail",
	}),

	// ── Promo grants ───────────────────────────────────────────────────────
	"admin.promos.list": v1Only({
		v1: "promo_grants.promo_type · status · starts_at · ends_at · discount_percent",
		v3: "promo_grants (v1's). Active or ended is read from the dates.",
		v3Api: "admin.listPromoGrants · grantPromos · revokePromoGrant",
		note: "Only recorded: v3 has no ads credit or checkout for it to apply to yet.",
	}),

	// ── The mobile app ─────────────────────────────────────────────────────
	"admin.push.list": v1Only({
		v1: "push_notification_blasts · user_push_tokens",
		v3: "push_notification_blasts · user_push_tokens (v1's)",
		v3Api: "admin.listBlastNotifications",
		note: "The app saves its phone with pushNotification.registerToken (v1's name).",
	}),
	"admin.push.compose": v1Only({
		v1: "push_notification_blasts.title · body · type · deep_link · target_audience · specific_user_ids · scheduled_at",
		v3: "push_notification_blasts (v1's)",
		v3Api: "admin.sendBlastNotification · scheduleBlastNotification",
		note: "Needs FIREBASE_SERVICE_ACCOUNT_JSON on the server.",
	}),
	"admin.mobile.flags": v1Only({
		v1: "mobile_config (kind = flag): key · enabled · value_type · value",
		v3: "mobile_config (v1's)",
		v3Api: "mobileConfig.list · create · update · delete (the app: getFlags, getUserFlags)",
	}),
	"admin.mobile.popups": v1Only({
		v1: "mobile_config (kind = popup): title · image_media_id · cta_url · status · display_frequency · starts_at · ends_at",
		v3: "mobile_config (v1's); the picture is image_key (added)",
		v3Api: "mobileConfig.popupList · popupCreate · popupUpdate (the app: getActivePopups)",
	}),
	"admin.mobile.banners": v1Only({
		v1: "mobile_config (kind = banner)",
		v3: "mobile_config (v1's); the picture is image_key (added)",
		v3Api: "mobileConfig.bannerList · bannerCreate · bannerUpdate (the app: getActiveBanners)",
	}),

	// ── GigaLearn ──────────────────────────────────────────────────────────
	"learn.explore": v1Only({
		v1: "— (dummy data in learn-mock-api.ts; v1 has no tables)",
		v3: "learn_classes (status = published) in learn_categories (is_public) (added)",
		api: "learnApi.publicList",
		v3Api: "learn.publicList · learn.categories",
	}),
	"learn.class": v1Only({
		v1: "— (dummy data)",
		v3: "learn_classes: title · starts_at · ends_at · location · level · duration · badge · price_sen · image_key; learn_class_speakers (added)",
		v3Api: "learn.publicList",
		note: "Starts and ends are Malaysia wall-clock times, e.g. 2026-12-18T20:00.",
	}),
	"learn.mine": v1Only({
		v1: "— (kept in the browser)",
		v3: "learn_join_requests.status (pending, approved, declined) · affiliation (added)",
		api: "learnApi.myJoinRequests",
		v3Api: "learn.myJoinRequests · requestJoin · cancelJoinRequest",
	}),
	"learn.pass": v1Only({
		v1: "— (kept in the browser)",
		v3: "learn_join_requests.ticket_id (added): JGL-XXXXXX, made when the request is approved",
		v3Api: "learn.myJoinRequests",
	}),
	"learn.banner": v1Only({
		v1: "— (kept in the browser)",
		v3: "app_settings “learn.profile_banner” + the next learn_classes",
		v3Api: "learn.profileBanner · learn.publicList",
	}),
	"admin.gigalearn.classes": v1Only({
		v1: "— (dummy data)",
		v3: "learn_classes · learn_categories (added)",
		v3Api: "learn.adminList · adminCategories · adminJoinStats",
	}),
	"admin.gigalearn.class": v1Only({
		v1: "— (dummy data)",
		v3: "learn_classes · learn_class_speakers (added); pictures are image_key · provider_logo_key · photo_key",
		v3Api: "learn.adminCreate · learn.adminUpdate",
	}),
	"admin.gigalearn.banner": v1Only({
		v1: "— (kept in the browser)",
		v3: "app_settings “learn.profile_banner”",
		v3Api: "learn.adminSetProfileBanner",
	}),
	"admin.gigalearn.requests": v1Only({
		v1: "— (kept in the browser)",
		v3: "learn_join_requests.status · ticket_id · decided_at · decided_by_admin_id (added)",
		v3Api: "learn.adminJoinRequests · adminDecideJoinRequest · adminResendEntryPass",
	}),
	"admin.gigalearn.checkIn": v1Only({
		v1: "— (kept in the browser)",
		v3: "learn_join_requests.checked_in_at (added)",
		v3Api: "learn.adminCheckIn",
	}),

	// ── HRGiga Forum ───────────────────────────────────────────────────────
	"admin.forum.scan": v1Only({
		v1: "— (kept in the browser doing the scanning)",
		v3: "hrgiga_forum_checkins.public_code (added): each pass once",
		v3Api: "forum.scan · learn.adminCheckIn (for a JGL- pass)",
	}),
	"admin.forum.list": v1Only({
		v1: "— (kept in the browser)",
		v3: "hrgiga_forum_checkins.checked_in_at · checked_in_by_user_id (added): one list for everyone at the door",
		v3Api: "forum.list · remove · clear",
	}),

	// ── Job Bonanza ────────────────────────────────────────────────────────
	"bonanza.jobs": v1Only({
		v1: "job.is_bonanza",
		v3: "job.is_bonanza (v1's), while app_settings “bonanza.enabled” is on",
		v3Api: "bonanza.jobs · bonanza.status",
	}),
	"admin.bonanza.switch": v1Only({
		v1: "— (an environment setting)",
		v3: "app_settings “bonanza.enabled”",
		v3Api: "bonanza.adminSetEnabled",
	}),
	"admin.bonanza.jobs": v1Only({
		v1: "job.is_bonanza, set when an employer buys a Bonanza post",
		v3: "job.is_bonanza (v1's), set here",
		v3Api: "bonanza.adminList · bonanza.adminSetJob",
		note: "v1 also hides these jobs' applicants until 10.10, 11.11 and 12.12. Not in v3.",
	}),
};
