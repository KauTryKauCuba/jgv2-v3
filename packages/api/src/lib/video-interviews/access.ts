import { organization } from "@jobgiga-app/db/schema/auth";
import { interviewPanel, interviews } from "@jobgiga-app/db/schema/interviews";
import { application, job } from "@jobgiga-app/db/schema/jobs";
import { session as sessionTable } from "@jobgiga-app/db/schema/auth";
import { and, asc, eq, inArray } from "drizzle-orm";
import { loadEmployerAccess } from "../employer/dashboard";
import { canManageApplication, canViewApplication, type HiringScope } from "../employer/scope";
import { inChunks } from "../jobs/queries";
import { namesByJob } from "../jobs/posting";

// Who may see what, for the video pitch and the AI interview — the
// redesign's getScopedEmployerAccess + canViewApplication checks
// (lib/hiring-scope.ts, lib/ai-interview-access.ts) on v1's tables. An
// employer acts as their current company (the switcher's choice), and a
// Hiring manager / Panel member only sees the candidates in their scope.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

/** Each application's latest interview panel (user ids) — the panel canViewApplication looks at. */
export async function latestPanels(db: AnyDb, applicationIds: string[]): Promise<Map<string, string[]>> {
	const out = new Map<string, string[]>();
	if (applicationIds.length === 0) return out;
	const rows = (await inChunks(applicationIds, (chunk) =>
		db
			.select({ id: interviews.id, applicationId: interviews.applicationId })
			.from(interviews)
			.where(inArray(interviews.applicationId, chunk))
			.orderBy(asc(interviews.createdAt)),
	)) as { id: string; applicationId: string }[];
	const latest = new Map<string, string>();
	for (const r of rows) latest.set(r.applicationId, r.id);
	const interviewIds = [...latest.values()];
	const panel = (await inChunks(interviewIds, (chunk) =>
		db
			.select({ interviewId: interviewPanel.interviewId, userId: interviewPanel.interviewerId })
			.from(interviewPanel)
			.where(inArray(interviewPanel.interviewId, chunk)),
	)) as { interviewId: string; userId: string | null }[];
	const byInterview = new Map<string, string[]>();
	for (const p of panel) {
		if (!p.userId) continue;
		byInterview.set(p.interviewId, [...(byInterview.get(p.interviewId) ?? []), p.userId]);
	}
	for (const [applicationId, interviewId] of latest) out.set(applicationId, byInterview.get(interviewId) ?? []);
	return out;
}

/** Whether a limited teammate (Hiring manager / Panel member) can see this application. */
export async function scopeAllows(db: AnyDb, scope: HiringScope, applicationId: string, jobId: string) {
	if (scope.kind === "all") return true;
	const panels = await latestPanels(db, [applicationId]);
	return canViewApplication(scope, jobId, panels.get(applicationId));
}

/** v1's session.active_organization_id for a session (the company switcher's choice). */
export async function activeOrganizationOf(db: AnyDb, sessionId: string): Promise<string | null> {
	const [row] = (await db
		.select({ activeOrganizationId: sessionTable.activeOrganizationId })
		.from(sessionTable)
		.where(eq(sessionTable.id, sessionId))
		.limit(1)) as { activeOrganizationId: string | null }[];
	return row?.activeOrganizationId ?? null;
}

export type EmployerApplication = {
	id: string;
	status: string;
	jobId: string;
	userId: string;
	organizationId: string;
	companyName: string;
	postingTitle: string;
	postingDescription: string;
	postingResponsibilities: string;
	postingSkills: string[];
};

/**
 * The redesign's loadEmployerApplication: the signed-in employer's access to
 * one application — it must belong to their current company and be visible
 * in their hiring scope. `canManage` (Owner, Admin, or the job's Hiring
 * manager) is what lets them send or change an AI interview; anyone who can
 * see the application — a Panel member too — can read its report.
 */
export async function loadEmployerApplication(
	db: AnyDb,
	userId: string,
	activeOrganizationId: string | null,
	applicationId: string,
): Promise<{ application: EmployerApplication; canManage: boolean } | null> {
	const access = await loadEmployerAccess(db, userId, activeOrganizationId);
	if (!access) return null;
	const [row] = (await db
		.select({
			id: application.id,
			status: application.status,
			jobId: application.jobId,
			userId: application.userId,
			organizationId: job.organizationId,
			companyName: organization.displayName,
			title: job.title,
			description: job.description,
			responsibilities: job.responsibilities,
		})
		.from(application)
		.innerJoin(job, eq(job.id, application.jobId))
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.where(and(eq(application.id, applicationId), eq(job.organizationId, access.organizationId)))
		.limit(1)) as AnyDb[];
	if (!row) return null;
	if (!(await scopeAllows(db, access.scope, row.id, row.jobId))) return null;
	const skills = (await namesByJob(db, [row.jobId], "skills")).get(row.jobId) ?? [];
	return {
		application: {
			id: row.id,
			status: row.status,
			jobId: row.jobId,
			userId: row.userId,
			organizationId: row.organizationId,
			companyName: row.companyName ?? "",
			postingTitle: row.title ?? "",
			postingDescription: row.description ?? "",
			postingResponsibilities: row.responsibilities ?? "",
			postingSkills: skills,
		},
		canManage: access.canManage && canManageApplication(access.scope, row.jobId),
	};
}
