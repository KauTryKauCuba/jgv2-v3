import { isPastExpiry } from "./expiry-dates";
import { organization } from "@jobgiga-app/db/schema/auth";
import { cities } from "@jobgiga-app/db/schema/cities";
import { APPLICATION_STATUS, application, job, JOB_STATUS, savedJob } from "@jobgiga-app/db/schema/jobs";
import { salaryTypes } from "@jobgiga-app/db/schema/salaryTypes";
import { states } from "@jobgiga-app/db/schema/states";
import { and, desc, eq, ne } from "drizzle-orm";
import { toIso, toPostingStatus, toSalaryPeriod, toWorkArrangement } from "../../shared/application-status";
import { jobLocation } from "./queries";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

/**
 * The redesign's getSavedJobs (+ getAppliedJobPostingIds) on v1's saved_job
 * and job tables: the user's hearted jobs, newest first, each with what the
 * Saved Jobs card shows and whether they've applied. A posting is open
 * ("active") while v1's job is published and active.
 */
export async function loadSavedJobs(db: AnyDb, userId: string) {
	const [rows, applied] = await Promise.all([
		db
			.select({
				id: savedJob.id,
				savedAt: savedJob.savedAt,
				jobId: job.id,
				slug: job.slug,
				title: job.title,
				status: job.status,
				isActive: job.isActive,
				employmentType: job.employmentType,
				workArrangement: job.work_arrangement,
				address: job.address,
				locationText: job.location,
				cityName: cities.name,
				stateName: states.name,
				salaryMin: job.salaryMin,
				salaryMax: job.salaryMax,
				showSalary: job.showSalary,
				salaryTypeName: salaryTypes.name,
				salaryPeriodText: job.salaryPeriod,
				companyName: organization.displayName,
				closingDate: job.closingDate,
				validity: job.validity,
			})
			.from(savedJob)
			.innerJoin(job, eq(job.id, savedJob.jobId))
			.innerJoin(organization, eq(organization.id, job.organizationId))
			.leftJoin(cities, eq(cities.id, job.cityId))
			.leftJoin(states, eq(states.id, job.stateId))
			.leftJoin(salaryTypes, eq(salaryTypes.id, job.salaryTypeId))
			.where(eq(savedJob.userId, userId))
			.orderBy(desc(savedJob.savedAt)) as Promise<AnyDb[]>,
		db
			.select({ jobId: application.jobId })
			.from(application)
			// Withdrawn ones can be applied to again.
			.where(and(eq(application.userId, userId), ne(application.status, APPLICATION_STATUS.WITHDRAWN))) as Promise<
			{ jobId: string }[]
		>,
	]);
	const appliedIds = new Set(applied.map((a) => a.jobId));
	return rows.map((r) => ({
		id: r.id as string,
		jobId: r.jobId as string,
		savedAt: toIso(r.savedAt),
		hasApplied: appliedIds.has(r.jobId),
		posting: {
			id: r.jobId as string,
			slug: (r.slug as string | null) ?? null,
			title: r.title as string,
			status:
				r.status === JOB_STATUS.PUBLISHED && !r.isActive
					? "inactive"
					: r.status === JOB_STATUS.PUBLISHED && isPastExpiry(r.closingDate, r.validity)
						? "expired"
						: toPostingStatus(r.status),
			employmentType: r.employmentType as string,
			workArrangement: toWorkArrangement(r.workArrangement),
			location: jobLocation(r),
			salaryMin: r.showSalary ? ((r.salaryMin as number | null) ?? null) : null,
			salaryMax: r.showSalary ? ((r.salaryMax as number | null) ?? null) : null,
			salaryPeriod: (r.salaryPeriodText && r.salaryPeriodText !== "month"
				? r.salaryPeriodText
				: toSalaryPeriod(r.salaryTypeName)) as string,
		},
		companyName: r.companyName as string,
	}));
}
