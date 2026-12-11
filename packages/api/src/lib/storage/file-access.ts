import { adRequests } from "@jobgiga-app/db/schema/ads";
import { member, organization } from "@jobgiga-app/db/schema/auth";
import { conversation, conversationParticipant } from "@jobgiga-app/db/schema/chat";
import { employerOnboardingDraft } from "@jobgiga-app/db/schema/onboarding";
import { application } from "@jobgiga-app/db/schema/jobs";
import { aiInterviewQuestions, aiInterviews } from "@jobgiga-app/db/schema/video-interviews";
import { and, eq, or } from "drizzle-orm";
import { activeOrganizationOf, loadEmployerApplication } from "../video-interviews/access";
import { resolvePitchAccess } from "../video-interviews/video-pitch";
import { hasCompanyAccess } from "../employer/has-access";
import { hasFullAccess, toTeamRole } from "../../shared/team-roles";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed like the other lib helpers.
type AnyDb = any;

// Files under these prefixes are private: not every signed-in user may read
// them (the redesign keeps SSM certificates outside public/, behind a
// permission-checked route). Everything else under /files only needs a session.
const PRIVATE_PREFIXES = ["ssm-documents/"];

export function isPrivateFileKey(key: string) {
	return PRIVATE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * Who may read an SSM certificate (the redesign's /api/ssm-documents/[file]
 * rule): a member of the company it belongs to, the person who uploaded it
 * while onboarding (still only in their draft), or an admin.
 */
export async function canReadPrivateFile(
	db: AnyDb,
	user: { id: string; role?: string | null },
	key: string,
): Promise<boolean> {
	if (user.role === "admin") return true;

	const [companyMember] = await db
		.select({ id: member.id })
		.from(member)
		.innerJoin(organization, eq(organization.id, member.organizationId))
		.where(and(eq(member.userId, user.id), eq(member.status, "active"), hasCompanyAccess(), eq(organization.ssmDocumentKey, key)))
		.limit(1);
	if (companyMember) return true;

	const [draft] = await db
		.select({ data: employerOnboardingDraft.data })
		.from(employerOnboardingDraft)
		.where(eq(employerOnboardingDraft.userId, user.id))
		.limit(1);
	if (!draft) return false;
	try {
		return (JSON.parse(draft.data) as { ssmDocumentUrl?: unknown }).ssmDocumentUrl === key;
	} catch {
		return false;
	}
}

// Ad media (the redesign's /api/company-ads/[id]/media rule): an approved ad
// is public, since it shows on the landing pages to visitors who aren't signed
// in. A pending or rejected one is only for its company's team and admins.
const AD_PREFIXES = ["company-ads/", "job-ads/"];

export function isAdMediaKey(key: string) {
	return AD_PREFIXES.some((prefix) => key.startsWith(prefix));
}

// Shown to signed-out visitors: company logos, and a company page's banner,
// office photo, gallery and leadership photos (the public /companies pages,
// as the redesign keeps them under public/uploads); the landing pages'
// welcome popup images and site themes' banner pictures; GigaLearn's class
// pictures; the mobile app's popups and banners.
const PUBLIC_PREFIXES = ["logos/", "banners/", "office-photos/", "gallery/", "leaders/", "welcome/", "themes/", "learn/", "mobile/"];

export function isPublicFileKey(key: string) {
	return PUBLIC_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** The ad this file belongs to, if any: whether it's approved, and its company. */
export async function adForMediaKey(db: AnyDb, key: string): Promise<{ approved: boolean; companyId: string } | null> {
	const [row] = await db
		.select({ status: adRequests.status, companyId: adRequests.companyId })
		.from(adRequests)
		.where(eq(adRequests.mediaKey, key))
		.limit(1);
	return row ? { approved: row.status === "approved", companyId: row.companyId } : null;
}

/** An unreviewed ad's media: its company's active members, or an admin. */
export async function canSeeUnreviewedAd(db: AnyDb, user: { id: string; role?: string | null }, companyId: string) {
	if (user.role === "admin") return true;
	const [row] = await db
		.select({ id: member.id })
		.from(member)
		.where(and(eq(member.userId, user.id), eq(member.organizationId, companyId), eq(member.status, "active"), hasCompanyAccess()))
		.limit(1);
	return !!row;
}

// ── Video pitches and AI interview answers ────────────────────────────────
// The redesign's api/video-pitches/[id]/stream and
// api/employer/ai-interviews/[id]/media/[questionId] rules, on the /files route.

const VIDEO_PITCH_PREFIX = "video-pitches/";
const AI_INTERVIEW_PREFIX = "ai-interviews/";

export function isVideoPitchKey(key: string) {
	return key.startsWith(VIDEO_PITCH_PREFIX);
}

export function isAiInterviewKey(key: string) {
	return key.startsWith(AI_INTERVIEW_PREFIX);
}

/**
 * A video pitch: its owner, an employer (as their current company) the
 * jobseeker applied to and who can see that candidate in their hiring
 * scope — only while the pitch is shown to employers — or a platform admin.
 */
export async function canWatchVideoPitch(
	db: AnyDb,
	user: { id: string; role?: string | null },
	sessionId: string,
	key: string,
): Promise<boolean> {
	const activeOrganizationId = await activeOrganizationOf(db, sessionId);
	const access = await resolvePitchAccess(db, user, activeOrganizationId, { mediaKey: key });
	return access.ok;
}

/**
 * An AI interview answer (or its speech-to-text WAV): the jobseeker who
 * recorded it, and the hiring team of that application — people at the
 * company (as their current company) who can see the candidate in their
 * hiring scope. Never once the recordings have been deleted.
 */
export async function canPlayAiInterviewAnswer(
	db: AnyDb,
	user: { id: string },
	sessionId: string,
	key: string,
): Promise<boolean> {
	const [row] = (await db
		.select({
			applicationId: application.id,
			applicantUserId: application.userId,
			recordingsDeletedAt: aiInterviews.recordingsDeletedAt,
		})
		.from(aiInterviewQuestions)
		.innerJoin(aiInterviews, eq(aiInterviews.id, aiInterviewQuestions.aiInterviewId))
		.innerJoin(application, eq(application.id, aiInterviews.applicationId))
		.where(or(eq(aiInterviewQuestions.mediaKey, key), eq(aiInterviewQuestions.speechKey, key)))
		.limit(1)) as { applicationId: string; applicantUserId: string; recordingsDeletedAt: string | null }[];
	if (!row || row.recordingsDeletedAt) return false;
	if (row.applicantUserId === user.id) return true;
	const activeOrganizationId = await activeOrganizationOf(db, sessionId);
	return !!(await loadEmployerApplication(db, user.id, activeOrganizationId, row.applicationId));
}

// ── Chat attachments ──────────────────────────────────────────────────────
// chat/<conversation id>/<file>: only the conversation's two people — and
// not the jobseeker once the employer has deleted the chat (v1's rule).

const CHAT_PREFIX = "chat/";

export function isChatFileKey(key: string) {
	return key.startsWith(CHAT_PREFIX);
}

export async function canReadChatFile(db: AnyDb, user: { id: string }, key: string): Promise<boolean> {
	const conversationId = Number(key.slice(CHAT_PREFIX.length).split("/")[0]);
	if (!Number.isInteger(conversationId)) return false;
	const [row] = (await db
		.select({ role: conversationParticipant.role, hidden: conversation.jobseekerHidden })
		.from(conversationParticipant)
		.innerJoin(conversation, eq(conversation.id, conversationParticipant.conversationId))
		.where(and(eq(conversationParticipant.conversationId, conversationId), eq(conversationParticipant.userId, user.id)))
		.limit(1)) as { role: string; hidden: boolean }[];
	if (!row) return false;
	return !(row.role === "jobseeker" && row.hidden);
}

// ── IC documents ──────────────────────────────────────────────────────────
// ic-documents/<user id>/<file>: v1's account verification image/PDF — only
// the jobseeker it belongs to and platform admins (v1's admin pending/ic).

const IC_PREFIX = "ic-documents/";

export function isIcDocumentKey(key: string) {
	return key.startsWith(IC_PREFIX);
}

export function canReadIcDocument(user: { id: string; role?: string | null }, key: string): boolean {
	if (user.role === "admin") return true;
	return key.slice(IC_PREFIX.length).split("/")[0] === user.id;
}

// ── Referral invoices and payment receipts ────────────────────────────────
// referral-invoices/<company id>/<file> and referral-receipts/<company id>/<file>:
// that company's Owners and Admins, and platform admins.

const REFERRAL_FILE_KEY = /^referral-(?:invoices|receipts)\/([^/]+)\//;

export function isReferralFileKey(key: string) {
	return REFERRAL_FILE_KEY.test(key);
}

export async function canReadReferralFile(db: AnyDb, user: { id: string; role?: string | null }, key: string): Promise<boolean> {
	if (user.role === "admin") return true;
	const organizationId = REFERRAL_FILE_KEY.exec(key)?.[1];
	if (!organizationId) return false;
	const [row] = (await db
		.select({ role: member.role, accessLevel: member.accessLevel })
		.from(member)
		.where(and(eq(member.userId, user.id), eq(member.organizationId, organizationId), eq(member.status, "active"), hasCompanyAccess()))
		.limit(1)) as { role: string | null; accessLevel: string | null }[];
	return !!row && hasFullAccess(toTeamRole(row.role, row.accessLevel));
}
