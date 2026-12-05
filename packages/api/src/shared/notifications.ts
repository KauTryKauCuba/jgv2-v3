import { addDays, formatAdDate } from "./ad-slots";

// The redesign's bell messages (lib/notifications.ts and every notify()
// call), as one list. The server stores the English text in v1's
// notifications.title / message; the web shows `notifications.kinds.<type>`
// in English or Malay, filling in `params`. Types differ from the redesign
// only where its text did (e.g. "company_ad_taken_down" was
// "company_ad_rejected" with another title).
//
// Param names say how to show the value:
// - …ShortDate: "YYYY-MM-DD" → "21 Oct"
// - …Date:      "YYYY-MM-DD" → "21 Oct 2026"
// - …Day:       ISO time     → "21 Oct" (Malaysia)
// - …At:        ISO time     → "Wed, 21 Oct, 3:00 pm" (Malaysia)
// Everything else is shown as stored.

export const NOTIFICATION_TEXT_EN = {
	// Employer: applications and interviews
	new_application: { title: "New applicant for {{job}}", body: "{{applicant}} just applied." },
	added_to_panel: { title: "You're interviewing {{applicant}}", body: "{{job}} · Round {{round}} · {{interviewAt}}" },
	evaluation_due: { title: "Your evaluation is needed: {{applicant}}", body: "Submit your scorecard for {{job}}." },
	interview_accepted: { title: "{{applicant}} accepted the interview", body: "{{job}}" },
	interview_declined: { title: "{{applicant}} declined the interview", body: "{{job}}" },
	interview_reschedule: { title: "{{applicant}} asked to reschedule the interview", body: "{{job}}" },
	ai_interview_ready: {
		title: "AI interview report ready: {{applicant}}",
		body: "{{applicant}} finished the AI interview for {{job}}. See how well they know the job.",
	},
	hiring_manager_assigned: {
		title: "You're the hiring manager for {{job}}",
		body: "{{company}} · you'll be notified when someone applies.",
	},
	// Employer: SSM and ads
	ssm_verified: {
		title: "Your business is verified",
		body: "{{company}}'s SSM document has been verified — a verified badge now shows on your logo.",
	},
	ssm_rejected: { title: "Your SSM document needs another look", body: "{{reason}}" },
	company_ad_approved: { title: "Your advertisement is approved", body: "It goes live on {{startDate}} and runs until {{lastDate}}." },
	company_ad_rejected: { title: "Your advertisement needs changes", body: "{{reason}} You can edit it and submit it again." },
	company_ad_taken_down: { title: "Your advertisement was taken down", body: "{{reason}} You can edit it and submit it again." },
	company_ad_moved: {
		title: "Your ad's start date moved",
		body: "It wasn't reviewed in time for {{oldStartDate}}, so it now runs {{startShortDate}} – {{lastDate}}.",
	},
	company_ad_live: { title: "Your ad is live", body: "It's showing on the JobGiga employer page until {{lastDate}}." },
	company_ad_ending: { title: "Your ad ends soon", body: "Its last day is {{lastDate}}. Book your next slot to keep showing." },
	company_ad_ended: {
		title: "Your ad has ended",
		body: "Its month on the JobGiga employer page is over. You can book it again anytime.",
	},
	job_ad_approved: { title: "Your job ad is approved", body: "{{job}} is featured from {{startDate}} until {{lastDate}}." },
	job_ad_rejected: { title: "Your job ad needs changes", body: "{{reason}} You can edit it and submit it again." },
	job_ad_taken_down: { title: "Your job ad was taken down", body: "{{reason}} You can edit it and submit it again." },
	job_ad_moved: {
		title: "Your job ad's start date moved",
		body: "It wasn't reviewed in time for {{oldStartDate}}, so it now runs {{startShortDate}} – {{lastDate}}.",
	},
	job_ad_live: { title: "Your job ad is live", body: "{{job}} is featured on the JobGiga jobs page until {{lastDate}}." },
	job_ad_ending: { title: "Your job ad ends soon", body: "Its last day is {{lastDate}}. Book your next slot to keep it featured." },
	job_ad_ended: { title: "Your job ad has ended", body: "{{job}} is no longer featured. You can book it again anytime." },
	// Jobseeker: applications
	application_shortlisted: { title: "You've been shortlisted for {{job}}", body: "{{company}} is interested in your application." },
	interview_scheduled: {
		title: "Interview invite: {{job}}",
		body: "{{company}} scheduled an interview — accept, decline or ask to reschedule.",
	},
	interview_rescheduled: {
		title: "Interview updated: {{job}}",
		body: "{{company}} changed your interview details — please check and respond.",
	},
	application_offer: { title: "You received an offer for {{job}}", body: "Congratulations — {{company}} would like to make you an offer." },
	application_hired: { title: "You're hired: {{job}}", body: "Welcome aboard at {{company}}!" },
	application_rejected: {
		title: "Update on {{job}}",
		body: "{{company}} has decided not to move forward this time. Keep going — new jobs are posted every day.",
	},
	ai_interview_invite: {
		title: "{{company}} sent you an AI interview",
		body: "Answer {{count}} short questions for {{job}} before {{deadlineDay}}.",
	},
	ai_interview_extended: {
		title: "New deadline for your {{company}} AI interview",
		body: "You can now answer the AI interview for {{job}} until {{deadlineDay}}.",
	},
	ai_interview_cancelled: {
		title: "{{company}} cancelled your AI interview",
		body: "You no longer need to answer the AI interview for {{job}}.",
	},
	video_pitch_watched: {
		title: "{{company}} watched your video pitch",
		body: "Employers you apply to can see it. Keep it fresh — you can re-record anytime.",
	},
	job_alert: { title: "New {{score}}% match: {{job}}", body: "{{company}}{{place}}" },
	// Both sides
	superadmin_added: { title: "You've been given superadmin access", body: "Open the Superadmin panel from your account menu." },
	campaign_reward_ready: { title: "Your reward is ready 🎉", body: "Your {{reward}} is ready. Open My Rewards to see your code." },
	campaign_reward_rejected: { title: "About your reward", body: "Sorry — your claim for the {{reward}} wasn't approved." },
	campaign_reward_rejected_reason: {
		title: "About your reward",
		body: "Sorry — your claim for the {{reward}} wasn't approved. Reason: {{reason}}",
	},
	campaign_draw_won: {
		title: "You won the lucky draw! 🎉",
		body: "Congratulations — you won the {{reward}}! We'll be in touch about your prize.",
	},
	campaign_draw_ineligible: {
		title: "Lucky draw results",
		body: "The {{reward}} lucky draw is over. Your entry wasn't eligible this time.",
	},
	campaign_draw_ineligible_reason: {
		title: "Lucky draw results",
		body: "The {{reward}} lucky draw is over. Your entry wasn't eligible this time. Reason: {{reason}}",
	},
	campaign_draw_lost: {
		title: "Lucky draw results",
		body: "The {{reward}} lucky draw is over. You weren't picked this time — thanks for taking part!",
	},
} as const satisfies Record<string, { title: string; body: string }>;

export type NotificationType = keyof typeof NOTIFICATION_TEXT_EN;
export type NotificationParams = Record<string, string | number>;

export function isNotificationType(type: string): type is NotificationType {
	return Object.hasOwn(NOTIFICATION_TEXT_EN, type);
}

const KL = "Asia/Kuala_Lumpur";

/** One param as shown in `locale` ("en" | "ms"), by the naming rule above. */
export function formatNotificationParam(key: string, value: string | number, locale = "en"): string {
	const text = String(value);
	const tag = locale === "ms" ? "ms-MY" : "en-GB";
	if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
		if (key.endsWith("ShortDate")) return formatAdDate(text, false, locale);
		if (key.endsWith("Date")) return formatAdDate(text, true, locale);
	}
	if (key.endsWith("Day") || key.endsWith("At")) {
		const date = new Date(text);
		if (Number.isNaN(date.getTime())) return text;
		return key.endsWith("Day")
			? date.toLocaleDateString(tag, { day: "numeric", month: "short", timeZone: KL })
			: date.toLocaleString(tag, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: KL });
	}
	return text;
}

/** All params shown in `locale`, ready to drop into a template. */
export function formatNotificationParams(params: NotificationParams | null | undefined, locale = "en") {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(params ?? {})) out[key] = formatNotificationParam(key, value, locale);
	return out;
}

function fill(template: string, values: Record<string, string>) {
	return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "");
}

/** The English title and body, as stored in v1's columns. */
export function renderNotificationEn(type: NotificationType, params: NotificationParams) {
	const values = formatNotificationParams(params, "en");
	const text = NOTIFICATION_TEXT_EN[type];
	return { title: fill(text.title, values), message: fill(text.body, values) };
}

/** An ad's last showing day: its end date is exclusive. */
export const adLastDay = (endDate: string) => addDays(endDate, -1);
