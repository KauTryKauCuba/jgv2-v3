import { formatNotificationParams, isNotificationType, NOTIFICATION_TEXT_EN, type NotificationParams, type NotificationType } from "../../shared/notifications";
import { NOTIFICATION_TEXT_MS } from "../../shared/notifications-ms";
import { TEAM_ROLE_DESCRIPTION, TEAM_ROLE_LABEL, isTeamRole } from "../../shared/team-roles";
import type { EmailLanguage } from "./config";
import { renderEmail } from "./layout";

// What each queued email says, in English or Malay. Two sorts:
// - a bell (kind = a notification type): the bell's own title and message,
//   so the email and the bell never disagree;
// - a direct email (invites, sign-in code, admin alerts), written here —
//   the redesign's wording where it had the email, v1's otherwise.

type Lang = EmailLanguage;
type Text = Record<Lang, string>;

const fill = (template: string, values: Record<string, string>) =>
	template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "");

const HI: Text = { en: "Hi {{name}},", ms: "Hai {{name}}," };
const HI_THERE: Text = { en: "Hi there,", ms: "Hai," };
const OPEN: Text = { en: "Open JobGiga", ms: "Buka JobGiga" };

/** The button under a bell email, where "Open JobGiga" isn't clear enough. */
const BELL_BUTTON: Partial<Record<NotificationType, Text>> = {
	chat_message_from_employer: { en: "Open Messages", ms: "Buka Mesej" },
	chat_message_from_jobseeker: { en: "Open Messages", ms: "Buka Mesej" },
	job_alert: { en: "View the job", ms: "Lihat kerja" },
	application_auto_rejected: { en: "View the job", ms: "Lihat kerja" },
	ai_interview_invite: { en: "Start the interview", ms: "Mulakan temu duga" },
	ai_interview_extended: { en: "Start the interview", ms: "Mulakan temu duga" },
	new_application: { en: "View applicant", ms: "Lihat pemohon" },
	screening_reminder: { en: "Screen applicants", ms: "Saring pemohon" },
	evaluation_due: { en: "Submit your evaluation", ms: "Hantar penilaian anda" },
	interview_scheduled: { en: "Respond to the invite", ms: "Balas jemputan" },
	interview_rescheduled: { en: "Respond to the invite", ms: "Balas jemputan" },
	certificate_reminder: { en: "Upload certificate", ms: "Muat naik sijil" },
	job_expired: { en: "Manage Job", ms: "Urus Kerja" },
};

/** Chat emails go out an hour after the message, and only if it's still unread (v1). */
export const DELAYED_BELL_MINUTES: Partial<Record<NotificationType, number>> = {
	chat_message_from_employer: 60,
	chat_message_from_jobseeker: 60,
};

/**
 * The bells that are also emailed. Left out on purpose: small or routine
 * updates (a video pitch watched, an ad going live / ending, the job form
 * sent, a lost lucky draw) — they stay in the bell only.
 */
export const EMAILED_BELLS: ReadonlySet<NotificationType> = new Set<NotificationType>([
	// Employer
	"new_application",
	"added_to_panel",
	"evaluation_due",
	"evaluation_submitted",
	"interview_accepted",
	"interview_declined",
	"interview_reschedule",
	"chat_message_from_jobseeker",
	"ai_interview_ready",
	"hiring_manager_assigned",
	"screening_reminder",
	"job_approved",
	"job_rejected",
	"job_expired",
	"certificate_reminder",
	"ssm_verified",
	"ssm_rejected",
	"company_suspended",
	"company_reactivated",
	"company_ad_approved",
	"company_ad_rejected",
	"company_ad_taken_down",
	"company_ad_moved",
	"company_ad_ending",
	"job_ad_approved",
	"job_ad_rejected",
	"job_ad_taken_down",
	"job_ad_moved",
	"job_ad_ending",
	// Jobseeker
	"application_shortlisted",
	"interview_scheduled",
	"interview_rescheduled",
	"application_offer",
	"application_hired",
	"application_rejected",
	"application_auto_rejected",
	"ai_interview_invite",
	"ai_interview_extended",
	"ai_interview_cancelled",
	"job_alert",
	"ic_verified",
	"ic_rejected",
	"chat_message_from_employer",
	// Both
	"superadmin_added",
	"campaign_reward_ready",
	"campaign_reward_rejected",
	"campaign_reward_rejected_reason",
	"campaign_draw_won",
]);

type Direct = {
	subject: Text;
	lines: Text[];
	button: Text;
	smallPrint?: Text[];
};

/** Direct emails (not copies of a bell). Params fill the {{…}} gaps. */
const DIRECT: Record<string, Direct> = {
	// The redesign's sendTeamInviteEmail.
	team_invite: {
		subject: { en: "{{inviter}} invited you to join {{company}} on JobGiga", ms: "{{inviter}} menjemput anda menyertai {{company}} di JobGiga" },
		lines: [
			{
				en: "{{inviter}} invited you to join **{{company}}** on JobGiga as **{{roleLabel}}**. {{roleDescription}}",
				ms: "{{inviter}} menjemput anda menyertai **{{company}}** di JobGiga sebagai **{{roleLabel}}**. {{roleDescription}}",
			},
			{
				en: "Sign in with this email address ({{email}}) to accept the invite.",
				ms: "Log masuk dengan alamat e-mel ini ({{email}}) untuk menerima jemputan.",
			},
		],
		button: { en: "Accept invite", ms: "Terima jemputan" },
		smallPrint: [
			{
				en: "This link expires in 7 days. If you weren't expecting this, you can ignore this email.",
				ms: "Pautan ini tamat tempoh dalam 7 hari. Jika anda tidak menjangkakannya, abaikan sahaja e-mel ini.",
			},
		],
	},
	// v1's panelInvitationEmail: an interviewer from outside the company.
	panel_invite: {
		subject: { en: "Panel invitation – {{job}} interview on JobGiga", ms: "Jemputan panel – temu duga {{job}} di JobGiga" },
		lines: [
			{
				en: "**{{company}}** invited you to join the interview panel for **{{job}}** on JobGiga.",
				ms: "**{{company}}** menjemput anda menyertai panel temu duga untuk **{{job}}** di JobGiga.",
			},
			{
				en: "Sign in with this email address ({{email}}) to accept, see the interview and submit your evaluation.",
				ms: "Log masuk dengan alamat e-mel ini ({{email}}) untuk menerima, melihat temu duga dan menghantar penilaian anda.",
			},
		],
		button: { en: "Accept invitation", ms: "Terima jemputan" },
		smallPrint: [
			{
				en: "If you weren't expecting this, you can ignore this email.",
				ms: "Jika anda tidak menjangkakannya, abaikan sahaja e-mel ini.",
			},
		],
	},
	// GigaLearn: a jobseeker's request to join was approved.
	learn_entry_pass: {
		subject: { en: "You're in: {{classTitle}}", ms: "Anda diterima: {{classTitle}}" },
		lines: [
			{ en: "Your request to join **{{classTitle}}** was approved.", ms: "Permintaan anda untuk menyertai **{{classTitle}}** telah diluluskan." },
			{ en: "Your entry pass is **{{ticket}}**. Show it at the door.", ms: "Pas masuk anda ialah **{{ticket}}**. Tunjukkannya di pintu masuk." },
			{ en: "When: {{when}} (Malaysia time)", ms: "Bila: {{when}} (waktu Malaysia)" },
			{ en: "Where: {{where}}", ms: "Di mana: {{where}}" },
		],
		button: { en: "View your pass", ms: "Lihat pas anda" },
	},
	// v1's admin-notification.ts: alerts for the platform admins.
	admin_ssm_submitted: {
		subject: { en: "[JobGiga Admin] Business certificate to verify: {{company}}", ms: "[JobGiga Admin] Sijil perniagaan untuk disahkan: {{company}}" },
		lines: [
			{
				en: "**{{company}}** uploaded a business certificate (SSM/ROS) that needs verifying.",
				ms: "**{{company}}** telah memuat naik sijil perniagaan (SSM/ROS) yang perlu disahkan.",
			},
		],
		button: { en: "Review employers", ms: "Semak majikan" },
	},
	admin_ic_submitted: {
		subject: { en: "[JobGiga Admin] New IC verification request", ms: "[JobGiga Admin] Permintaan pengesahan IC baharu" },
		lines: [
			{ en: "**{{name}}** sent their IC for verification.", ms: "**{{name}}** telah menghantar IC mereka untuk pengesahan." },
		],
		button: { en: "Review jobseekers", ms: "Semak pencari kerja" },
	},
	admin_job_pending: {
		subject: { en: "[JobGiga Admin] Job awaiting approval: {{job}}", ms: "[JobGiga Admin] Kerja menunggu kelulusan: {{job}}" },
		lines: [
			{ en: "**{{company}}** submitted **{{job}}** for review.", ms: "**{{company}}** telah menghantar **{{job}}** untuk semakan." },
		],
		button: { en: "Review job postings", ms: "Semak iklan kerja" },
	},
	admin_job_edited: {
		subject: { en: "[JobGiga Admin] Job edited: {{job}}", ms: "[JobGiga Admin] Kerja disunting: {{job}}" },
		lines: [
			{
				en: "**{{company}}** edited **{{job}}**, so it's back awaiting review.",
				ms: "**{{company}}** telah menyunting **{{job}}**, jadi ia menunggu semakan semula.",
			},
		],
		button: { en: "Review job postings", ms: "Semak iklan kerja" },
	},
	admin_ad_request: {
		subject: { en: "[JobGiga Admin] New {{adType}} awaiting approval: {{ad}}", ms: "[JobGiga Admin] {{adType}} baharu menunggu kelulusan: {{ad}}" },
		lines: [
			{ en: "**{{company}}** booked **{{ad}}**, starting {{startDate}}.", ms: "**{{company}}** telah menempah **{{ad}}**, bermula {{startDate}}." },
		],
		button: { en: "Review ads", ms: "Semak iklan" },
	},
	admin_deletion_request: {
		subject: { en: "[JobGiga Admin] Account deletion request: {{name}}", ms: "[JobGiga Admin] Permintaan pemadaman akaun: {{name}}" },
		lines: [
			{
				en: "**{{name}}** asked for their account to be deleted. It needs an admin's approval.",
				ms: "**{{name}}** meminta akaun mereka dipadam. Ia memerlukan kelulusan pentadbir.",
			},
		],
		button: { en: "Review requests", ms: "Semak permintaan" },
	},
};

export const DIRECT_KINDS = Object.keys(DIRECT);

const AD_TYPE: Record<string, Text> = {
	company: { en: "company ad", ms: "iklan syarikat" },
	job: { en: "job ad", ms: "iklan kerja" },
};

export type RenderInput = {
	kind: string;
	params: NotificationParams | null;
	link: string | null;
	language: Lang;
	recipientName: string | null;
	recipientEmail: string;
	webOrigin: string;
};

const urlFor = (webOrigin: string, link: string | null) => (link ? (/^https?:\/\//.test(link) ? link : `${webOrigin}${link.startsWith("/") ? "" : "/"}${link}`) : webOrigin);

/** The email for one outbox row, or null for an unknown kind. */
export function renderOutboxEmail(input: RenderInput) {
	const lang = input.language;
	const values = formatNotificationParams(input.params, lang);
	const firstName = input.recipientName?.trim().split(/\s+/)[0];
	const greeting = firstName ? fill(HI[lang], { name: firstName }) : HI_THERE[lang];
	const url = urlFor(input.webOrigin, input.link);

	if (isNotificationType(input.kind)) {
		const text = (lang === "ms" ? NOTIFICATION_TEXT_MS : NOTIFICATION_TEXT_EN)[input.kind];
		const body = fill(text.body, values).trim();
		return renderEmail({
			language: lang,
			subject: fill(text.title, values),
			lines: [greeting, `**${fill(text.title, values)}**`, ...(body ? [body] : [])],
			button: { label: (BELL_BUTTON[input.kind] ?? OPEN)[lang], url },
		});
	}

	const direct = DIRECT[input.kind];
	if (!direct) return null;
	const role = values.role;
	const all: Record<string, string> = {
		...values,
		email: input.recipientEmail,
		...(role && isTeamRole(role)
			? { roleLabel: lang === "ms" ? ROLE_MS[role].label : TEAM_ROLE_LABEL[role], roleDescription: lang === "ms" ? ROLE_MS[role].description : TEAM_ROLE_DESCRIPTION[role] }
			: {}),
		...(values.adType ? { adType: AD_TYPE[values.adType]?.[lang] ?? values.adType } : {}),
	};
	return renderEmail({
		language: lang,
		subject: fill(direct.subject[lang], all),
		lines: [input.kind.startsWith("admin_") ? greeting : HI_THERE[lang], ...direct.lines.map((l) => fill(l[lang], all))],
		button: { label: direct.button[lang], url },
		smallPrint: direct.smallPrint?.map((l) => fill(l[lang], all)),
	});
}

// The web's team.roles / team.roleDescriptions in Malay.
const ROLE_MS = {
	owner: { label: "Pemilik", description: "Akses penuh, termasuk mengurus pemilik lain." },
	admin: { label: "Pentadbir", description: "Siarkan jawatan, semak pemohon, jadualkan temu duga dan jemput rakan sepasukan." },
	hiring_manager: {
		label: "Pengurus pengambilan",
		description: "Menyemak dan menggerakkan pemohon bagi jawatan yang ditugaskan kepada mereka, dan menyertai temu duga jawatan itu.",
	},
	panel: { label: "Ahli panel", description: "Menyertai temu duga yang mereka ditambah ke dalamnya dan menghantar penilaian mereka." },
} as const;

/** The sign-in code email (sent straight away, never stored in the outbox). */
export function renderOtpEmail(code: string, lang: Lang) {
	return renderEmail({
		language: lang,
		subject: lang === "ms" ? `${code} ialah kod pengesahan JobGiga anda` : `${code} is your JobGiga verification code`,
		lines: [lang === "ms" ? "Kod pengesahan JobGiga anda ialah:" : "Your JobGiga verification code is:"],
		code,
		smallPrint: [
			lang === "ms"
				? "Kod ini tamat tempoh dalam 5 minit. Jika anda tidak memintanya, abaikan sahaja e-mel ini."
				: "This code expires in 5 minutes. If you didn't request it, you can ignore this email.",
		],
	});
}
