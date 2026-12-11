import { jobseekerProfile, member, organization, user } from "@jobgiga-app/db/schema/auth";
import { application, job, jobHiringManagers } from "@jobgiga-app/db/schema/jobs";
import { type NotificationAudience, notifications } from "@jobgiga-app/db/schema/notifications";
import { and, eq, inArray } from "drizzle-orm";
import { type NotificationParams, type NotificationType, renderNotificationEn } from "../../shared/notifications";
import { DELAYED_BELL_MINUTES, EMAILED_BELLS } from "../email/kinds";
import { queueEmails } from "../email/outbox";
import { hasCompanyAccess } from "../employer/has-access";

// The redesign's lib/notifications.ts on v1's notifications table. v3 also
// emails the bells in lib/email/kinds.ts EMAILED_BELLS (v1 emailed these
// events), through the email outbox, in each person's language.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export type NotificationInput = {
	type: NotificationType;
	params?: NotificationParams;
	link?: string | null;
	jobId?: string | null;
	applicationId?: string | null;
	/** The chat it's about (its email waits an hour and goes only if still unread). */
	conversationId?: number | null;
};

// A notification row binds ~14 values; D1 allows 100 per statement, so one
// row per statement, sent in batches.
const ROWS_PER_BATCH = 50;

/**
 * One in-app notification to each user. Duplicates and the person who
 * caused it are skipped — nobody needs telling about their own action.
 * Never throws: a notification failing must not fail the action itself.
 */
export async function notify(
	db: AnyDb,
	userIds: (string | null | undefined)[],
	audience: NotificationAudience,
	input: NotificationInput,
	opts: { exceptUserId?: string | null } = {},
) {
	const recipients = [...new Set(userIds.filter((id): id is string => !!id && id !== opts.exceptUserId))];
	if (recipients.length === 0) return;
	try {
		const params = input.params ?? {};
		const { title, message } = renderNotificationEn(input.type, params);
		const ids = recipients.map(() => crypto.randomUUID());
		const rows = recipients.map((userId, i) =>
			db.insert(notifications).values({
				id: ids[i],
				userId,
				actorId: opts.exceptUserId ?? null,
				audience,
				type: input.type,
				title,
				message,
				params,
				link: input.link ?? null,
				jobId: input.jobId ?? null,
				applicationId: input.applicationId ?? null,
				conversationId: input.conversationId ?? null,
			}),
		);
		for (let i = 0; i < rows.length; i += ROWS_PER_BATCH) {
			await db.batch(rows.slice(i, i + ROWS_PER_BATCH));
		}
		if (EMAILED_BELLS.has(input.type)) {
			await queueEmails(
				db,
				recipients.map((userId, i) => ({
					userId,
					kind: input.type,
					params: input.conversationId ? { ...params, conversationId: input.conversationId } : params,
					link: input.link ?? null,
					notificationId: ids[i],
					delayMinutes: DELAYED_BELL_MINUTES[input.type],
				})),
			);
		}
	} catch (err) {
		console.error("Failed to create notifications", err);
	}
}

/**
 * The redesign's getJobNotificationRecipients: every active Owner and Admin
 * of the company, plus the job's own active Hiring managers. Panel members
 * and other jobs' Hiring managers aren't told — it isn't theirs to act on.
 */
export async function jobNotificationRecipients(db: AnyDb, organizationId: string, jobId: string): Promise<string[]> {
	const [members, assigned] = await Promise.all([
		db
			.select({ id: member.id, userId: member.userId, accessLevel: member.accessLevel })
			.from(member)
			.where(and(eq(member.organizationId, organizationId), eq(member.status, "active"))) as Promise<
			{ id: string; userId: string | null; accessLevel: string }[]
		>,
		db.select({ memberId: jobHiringManagers.memberId }).from(jobHiringManagers).where(eq(jobHiringManagers.jobId, jobId)) as Promise<
			{ memberId: string }[]
		>,
	]);
	const assignedIds = new Set(assigned.map((a) => a.memberId));
	return members
		.filter(
			(m) =>
				m.userId &&
				(m.accessLevel === "owner" ||
					m.accessLevel === "admin" ||
					(m.accessLevel === "hiring_manager" && assignedIds.has(m.id))),
		)
		.map((m) => m.userId as string);
}

/**
 * The redesign's "the employer profile's user": whoever registered the
 * company (organization.created_by_user_id), else its active Owners.
 */
export async function companyOwnerUserIds(db: AnyDb, organizationId: string): Promise<string[]> {
	const [org] = (await db
		.select({ createdBy: organization.createdByUserId })
		.from(organization)
		.where(eq(organization.id, organizationId))
		.limit(1)) as { createdBy: string | null }[];
	if (org?.createdBy) return [org.createdBy];
	const owners = (await db
		.select({ userId: member.userId })
		.from(member)
		.where(and(eq(member.organizationId, organizationId), eq(member.status, "active"), eq(member.accessLevel, "owner")))) as {
		userId: string | null;
	}[];
	return owners.map((o) => o.userId).filter((id): id is string => !!id);
}

/** Which sides an account has: employer if it's an active teammate anywhere, jobseeker if it has a profile. */
export async function accountAudiences(db: AnyDb, userId: string): Promise<NotificationAudience[]> {
	const [membership, profile] = await Promise.all([
		db
			.select({ id: member.id })
			.from(member)
			.where(and(eq(member.userId, userId), inArray(member.status, ["active"]), hasCompanyAccess()))
			.limit(1) as Promise<unknown[]>,
		db.select({ id: jobseekerProfile.id }).from(jobseekerProfile).where(eq(jobseekerProfile.userId, userId)).limit(1) as Promise<
			unknown[]
		>,
	]);
	const sides: NotificationAudience[] = [];
	if (membership.length) sides.push("employer");
	if (profile.length) sides.push("jobseeker");
	return sides.length ? sides : ["employer"];
}

export type ApplicationNotificationContext = {
	applicationId: string;
	jobseekerUserId: string;
	applicantName: string;
	jobId: string;
	jobTitle: string;
	organizationId: string;
	companyName: string;
};

/** The redesign's getApplicationNotificationContext: everything a message about one application names. */
export async function applicationNotificationContext(
	db: AnyDb,
	applicationId: string,
): Promise<ApplicationNotificationContext | null> {
	const [row] = (await db
		.select({
			jobseekerUserId: application.userId,
			fullName: jobseekerProfile.fullName,
			userName: user.name,
			email: user.email,
			jobId: job.id,
			jobTitle: job.title,
			organizationId: job.organizationId,
			companyName: organization.displayName,
		})
		.from(application)
		.innerJoin(job, eq(job.id, application.jobId))
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.innerJoin(user, eq(user.id, application.userId))
		.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, application.userId))
		.where(eq(application.id, applicationId))
		.limit(1)) as AnyDb[];
	if (!row) return null;
	return {
		applicationId,
		jobseekerUserId: row.jobseekerUserId,
		applicantName: (row.fullName as string | null) || (row.userName as string | null) || (row.email as string) || "A candidate",
		jobId: row.jobId,
		jobTitle: row.jobTitle,
		organizationId: row.organizationId,
		companyName: row.companyName,
	};
}
