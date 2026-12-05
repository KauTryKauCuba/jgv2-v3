import { jobseekerProfile, organization, user } from "@jobgiga-app/db/schema/auth";
import { organizationQuestions } from "@jobgiga-app/db/schema/forms";
import { interviews } from "@jobgiga-app/db/schema/interviews";
import { application, job } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { toInterviewResponse } from "../lib/applicants/rows";
import { applicationFormState } from "../lib/application-form/state";
import { enabledFormSlugs, loadFormGroups, loadFormSettings } from "../lib/application-form/sections";
import { loadEmployerAccess } from "../lib/employer/dashboard";
import { applicationNotificationContext, jobNotificationRecipients, notify } from "../lib/notifications/notify";
import {
	APPLICATION_FORM_REQUIRED,
	APPLICATION_FORM_SLUGS,
	cleanApplicationForm,
	parseApplicationForm,
} from "../shared/application-form";
import { toPipelineStatus } from "../shared/application-status";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's Job Application Form (hr-manager/forms → "Job Application Form";
// form.toggleOrganizationQuestionGroup / toggleAllOrganizationQuestionGroups;
// application.submitApplicationForm):
// - Owners and Admins switch its sections on or off for their company
//   (organization_questions; no row = on, as in v1).
// - A jobseeker invited to interview fills it in once from My Applications;
//   the answers go to application.application_form_data (v1's column and
//   JSON keys). v1 had this button commented out; the user asked for it on.
// - The employer reads it on the applicant (application.applicantProfile).
// v1's Interview Evaluation Form and Well-being Test are not ported — v3
// keeps the redesign's 5-point scorecard.

const nowText = () => new Date().toISOString().replace("T", " ").slice(0, 19);

async function requireFormAdmin(context: { db: unknown; session: { user: { id: string } }; activeOrganizationId?: string | null }) {
	const db = context.db as AnyDb;
	const access = await loadEmployerAccess(db, context.session.user.id, context.activeOrganizationId);
	if (!access) throw new ORPCError("NOT_FOUND", { message: "Not found." });
	if (!access.fullAccess) {
		throw new ORPCError("FORBIDDEN", { message: "Only an Owner or Admin can change the application form." });
	}
	return { db, organizationId: access.organizationId };
}

async function setSections(db: AnyDb, organizationId: string, groupIds: string[], enabled: boolean) {
	if (groupIds.length === 0) return;
	await db.batch(
		groupIds.map((groupId) =>
			db
				.insert(organizationQuestions)
				.values({ id: crypto.randomUUID(), organizationId, questionGroupId: groupId, isEnabled: enabled })
				.onConflictDoUpdate({
					target: [organizationQuestions.organizationId, organizationQuestions.questionGroupId],
					set: { isEnabled: enabled, updatedAt: nowText() },
				}),
		),
	);
}

/** The signed-in jobseeker's application and what the form needs. */
async function loadMine(db: AnyDb, userId: string, applicationId: string) {
	const [row] = (await db
		.select({
			id: application.id,
			status: application.status,
			formData: application.applicationFormData,
			jobId: job.id,
			jobTitle: job.title,
			organizationId: job.organizationId,
			companyName: organization.displayName,
		})
		.from(application)
		.innerJoin(job, eq(job.id, application.jobId))
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.where(and(eq(application.id, applicationId), eq(application.userId, userId)))
		.limit(1)) as AnyDb[];
	if (!row) throw new ORPCError("NOT_FOUND", { message: "Not found." });
	const ivs = (await db
		.select({ result: interviews.result, candidateResponse: interviews.candidateResponse })
		.from(interviews)
		.where(and(eq(interviews.applicationId, applicationId), eq(interviews.candidateId, userId)))
		.orderBy(asc(interviews.createdAt))) as { result: string; candidateResponse: string | null }[];
	const latest = ivs.at(-1) ?? null;
	const slugs = await enabledFormSlugs(db, row.organizationId);
	const data = parseApplicationForm(row.formData);
	const state = applicationFormState({
		pipelineStatus: toPipelineStatus(row.status),
		interviewResponse: latest ? toInterviewResponse(latest.result, latest.candidateResponse) : null,
		hasData: !!row.formData,
		enabledCount: slugs.length,
	});
	return { row, slugs, data, state };
}

export const applicationFormRouter = {
	// Employer: the company's sections and whether each is on.
	settings: protectedProcedure.handler(async ({ context }) => {
		const { db, organizationId } = await requireFormAdmin(context);
		const sections = (await loadFormSettings(db, [organizationId])).get(organizationId) ?? [];
		return { sections: sections.map(({ slug, enabled }) => ({ slug, enabled })) };
	}),

	// Employer: one section on or off (v1's toggleOrganizationQuestionGroup).
	setSection: protectedProcedure
		.input(z.object({ slug: z.enum(APPLICATION_FORM_SLUGS as [string, ...string[]]), enabled: z.boolean() }))
		.handler(async ({ input, context }) => {
			const { db, organizationId } = await requireFormAdmin(context);
			const group = (await loadFormGroups(db)).find((g) => g.slug === input.slug);
			if (!group) throw new ORPCError("NOT_FOUND", { message: "Not found." });
			await setSections(db, organizationId, [group.id], input.enabled);
			return { ok: true as const };
		}),

	// Employer: every section on or off — v1's "Send to jobseeker" switch.
	setAll: protectedProcedure.input(z.object({ enabled: z.boolean() })).handler(async ({ input, context }) => {
		const { db, organizationId } = await requireFormAdmin(context);
		const groups = await loadFormGroups(db);
		await setSections(
			db,
			organizationId,
			groups.map((g) => g.id),
			input.enabled,
		);
		return { ok: true as const };
	}),

	// Jobseeker: the form for one of their applications — the sections the
	// company asks for, what they sent (if they did), and answers to start
	// from (v1 filled in the job title, name, email, phone and nationality).
	mine: protectedProcedure.input(z.object({ applicationId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const userId = context.session.user.id;
		const { row, slugs, data, state } = await loadMine(db, userId, input.applicationId);
		if (state === "none") throw new ORPCError("NOT_FOUND", { message: "This application has no form to fill in." });
		const [profile] = (await db
			.select({
				fullName: jobseekerProfile.fullName,
				mobileNumber: jobseekerProfile.mobileNumber,
				nationality: jobseekerProfile.nationality,
				email: user.email,
				name: user.name,
			})
			.from(user)
			.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, user.id))
			.where(eq(user.id, userId))
			.limit(1)) as AnyDb[];
		return {
			jobTitle: row.jobTitle as string,
			companyName: row.companyName as string,
			sections: state === "submitted" && data ? APPLICATION_FORM_SLUGS : slugs,
			submitted: state === "submitted",
			data,
			prefill: {
				positionApplied: row.jobTitle as string,
				fullName: (profile?.fullName || profile?.name || "") as string,
				email: (profile?.email ?? "") as string,
				tel: (profile?.mobileNumber ?? "") as string,
				nationality: (profile?.nationality ?? "") as string,
			},
		};
	}),

	// Jobseeker: send it — once, like v1's (the button became "submitted").
	submit: protectedProcedure
		.input(z.object({ applicationId: z.string(), data: z.record(z.string(), z.unknown()) }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const { slugs, state } = await loadMine(db, userId, input.applicationId);
			if (state === "submitted") throw new ORPCError("BAD_REQUEST", { message: "You've already sent this form." });
			if (state !== "todo") throw new ORPCError("BAD_REQUEST", { message: "This application has no form to fill in." });
			const data = cleanApplicationForm(input.data, slugs);
			for (const key of APPLICATION_FORM_REQUIRED) {
				if (!data[key]) throw new ORPCError("BAD_REQUEST", { message: "Confirm your name and the date to send the form." });
			}
			await db
				.update(application)
				.set({ applicationFormData: JSON.stringify(data), updatedAt: sql`datetime('now')` })
				.where(eq(application.id, input.applicationId));
			const ctx = await applicationNotificationContext(db, input.applicationId);
			if (ctx) {
				await notify(db, await jobNotificationRecipients(db, ctx.organizationId, ctx.jobId), "employer", {
					type: "application_form_submitted",
					params: { applicant: ctx.applicantName, job: ctx.jobTitle },
					link: "/employer/applicants",
					jobId: ctx.jobId,
					applicationId: ctx.applicationId,
				});
			}
			return { ok: true as const };
		}),
};
