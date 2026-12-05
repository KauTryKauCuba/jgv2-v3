import { job } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { loadApplicantProfile } from "../lib/applicants/rows";
import { loadEmployerAccess } from "../lib/employer/dashboard";
import { canViewJob } from "../lib/employer/scope";
import { liveJobWhere } from "../lib/jobs/public-postings";
import { talentPool } from "../lib/superadmin/match-map";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's Search talent (hr-manager/search-talent, jobseeker.searchTalent):
// employers browse jobseekers who fit their live jobs — people who applied,
// or whose target role is like one of the job titles — scored with the
// redesign's match rules. Different on purpose (the user's choices):
// - jobseekers can switch off "Let employers find me" (jobseeker_profile.discoverable);
// - free for everyone for now (v1 needed a plan or the candidate-search add-on);
// - "View profile" only; v1's Chat waits until chat exists.
// Owners/Admins search across every live job; Hiring managers across theirs;
// Panel members can't use it.

async function requireSearchAccess(context: { db: unknown; session: { user: { id: string } }; activeOrganizationId?: string | null }) {
	const db = context.db as AnyDb;
	const access = await loadEmployerAccess(db, context.session.user.id, context.activeOrganizationId);
	if (!access) throw new ORPCError("NOT_FOUND", { message: "Not found." });
	if (!access.canManage) throw new ORPCError("FORBIDDEN", { message: "Panel members can't search talent." });
	const rows = (await db
		.select({ id: job.id, title: job.title })
		.from(job)
		.where(liveJobWhere(eq(job.organizationId, access.organizationId)))) as { id: string; title: string }[];
	const jobs = rows.filter((r) => canViewJob(access.scope, r.id));
	return { db, access, jobs };
}

export const talentRouter = {
	search: protectedProcedure.input(z.object({ jobId: z.string().optional() })).handler(async ({ input, context }) => {
		const { db, jobs } = await requireSearchAccess(context);
		const jobIds = input.jobId ? jobs.filter((j) => j.id === input.jobId).map((j) => j.id) : jobs.map((j) => j.id);
		const candidates = await talentPool(db, context.origin, jobIds);
		return { jobs, candidates };
	}),

	// One candidate's full profile — only someone in this company's talent
	// pool (so not a way to read any jobseeker by id).
	profile: protectedProcedure.input(z.object({ profileId: z.string() })).handler(async ({ input, context }) => {
		const { db, jobs } = await requireSearchAccess(context);
		const pool = await talentPool(
			db,
			context.origin,
			jobs.map((j) => j.id),
		);
		const candidate = pool.find((c) => c.profileId === input.profileId);
		if (!candidate) throw new ORPCError("NOT_FOUND", { message: "Not found." });
		const profile = await loadApplicantProfile(db, context.origin, candidate.userId);
		if (!profile) throw new ORPCError("NOT_FOUND", { message: "Not found." });
		return { candidate, profile };
	}),
};
