// One file per area, as in v1. Add more here (companies.ts, …) and
// re-export each one from this file.
export * from "./auth";
export * from "./ai-usage";
export * from "./onboarding";
// v1's lookup tables (filled from packages/db/src/seeds — see seed-local.ts).
export * from "./industryCategories";
export * from "./industries";
export * from "./countries";
export * from "./states";
export * from "./cities";
export * from "./postcodes";
export * from "./salaryTypes";
export * from "./currencyTypes";
export * from "./educationTypes";
export * from "./experienceTypes";
export * from "./languages";
export * from "./languageVarieties";
export * from "./skills";
export * from "./benefits";
export * from "./departments";
// v1's jobs, applications and interviews.
export * from "./jobs";
export * from "./interviews";
// v1's ad tables, with the redesign's booking rules (see ads.ts).
export * from "./ads";
// The jobseeker's Cover Letters and Resume Review (see jobseeker-tools.ts).
export * from "./jobseeker-tools";
// The redesign's video pitches and AI interviews, in v1's style (see video-interviews.ts).
export * from "./video-interviews";
// v1's key/value settings (the redesign's site_settings — see app-settings.ts).
export * from "./app-settings";
// The redesign's site themes, in v1's style (see site-themes.ts).
export * from "./site-themes";
// The redesign's reward campaigns, in v1's style (see campaigns.ts).
export * from "./campaigns";
// v1's notifications, with audience + params for the bell (see notifications.ts).
export * from "./notifications";
// v1's Job Application Form: sections + each company's on/off (see forms.ts).
export * from "./forms";
// v1's chat: conversations, participants, messages (see chat.ts).
export * from "./chat";
// v1's audit trail: who did what, when, before/after (see audit.ts).
export * from "./audit";
// v3: emails waiting to go out through Resend, and what became of them (see email.ts).
export * from "./email";
// v1's referrals: employer codes, agents and commissions, and jobseeker codes (see referrals.ts).
export * from "./referrals";
// v1's promo grants, sales leads, and pre-registration + email blasts.
export * from "./promo-grants";
export * from "./sales-inquiry";
export * from "./pre-register";
// v1's mobile app tables: push devices, push blasts, flags/popups/banners.
export * from "./user-push-tokens";
export * from "./push-notification-blasts";
export * from "./mobile-config";
// GigaLearn and the HRGiga Forum door list (v1 keeps both in the browser — see learn.ts, forum.ts).
export * from "./learn";
export * from "./forum";
