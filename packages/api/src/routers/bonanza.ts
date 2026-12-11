import { organization } from "@jobgiga-app/db/schema/auth";
import { application, APPLICATION_STATUS, job } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure, publicProcedure } from "../index";
import { liveJobWhere, loadPostingRows } from "../lib/jobs/public-postings";
import { inChunks } from "../lib/jobs/queries";
import { SAMPLE_ID_PREFIX } from "../lib/sample-data";
import { readSetting, writeSetting } from "../lib/site/settings";
import { toIso } from "../shared/application-status";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's Job Bonanza, on its job.is_bonanza column: jobs in the campaign get a
// badge and their own page. Different from v1, where employers bought
// Bonanza posts (v3 has no billing): a platform admin turns the campaign on
// and picks the jobs. v1 also hid a Bonanza job's applicants from the
// employer until 10.10, 11.11 and 12.12 — those dates are fixed in its code
// for 2026, so that isn't carried over.

const BONANZA_KEY = "bonanza.enabled";

const isOn = async (db: AnyDb) => (await readSetting<boolean>(db, BONANZA_KEY))?.value === true;

export const bonanzaRouter = {
	status: publicProcedure.handler(async ({ context }) => ({ enabled: await isOn(context.db) })),

	/** The Job Bonanza page: the campaign's live jobs. */
	jobs: publicProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		if (!(await isOn(db))) return { enabled: false, rows: [] };
		return { enabled: true, rows: await loadPostingRows(db, context.origin, liveJobWhere(eq(job.isBonanza, true)), { stripAnswers: true }) };
	}),

	// ── Superadmin ────────────────────────────────────────────────────────
	adminSetEnabled: adminProcedure.input(z.object({ enabled: z.boolean() })).handler(async ({ context, input }) => {
		await writeSetting(context.db, BONANZA_KEY, input.enabled);
		context.audit.set({ resourceId: BONANZA_KEY, newValues: { enabled: input.enabled } });
		return { enabled: input.enabled };
	}),

	/** The campaign's jobs, or live jobs to add (by job title or company). */
	adminList: adminProcedure
		.input(z.object({ search: z.string().trim().max(40).default("") }).optional())
		.handler(async ({ context, input }) => {
			const db = context.db as AnyDb;
			const term = `%${input?.search ?? ""}%`;
			const rows = (await db
				.select({
					id: job.id,
					title: job.title,
					status: job.status,
					isBonanza: job.isBonanza,
					companyName: organization.displayName,
					createdAt: job.createdAt,
				})
				.from(job)
				.innerJoin(organization, eq(organization.id, job.organizationId))
				.where(
					input?.search
						? liveJobWhere(or(sql`${job.title} like ${term}`, sql`${organization.displayName} like ${term}`))
						: eq(job.isBonanza, true),
				)
				.orderBy(desc(job.createdAt))
				.limit(input?.search ? 20 : 500)) as AnyDb[];
			const counts = (await inChunks(
				rows.map((r) => r.id as string),
				(chunk) =>
					db
						.select({ jobId: application.jobId, n: sql<number>`count(*)` })
						.from(application)
						.where(
							and(
								sql`${application.jobId} in (${sql.join(
									chunk.map((id) => sql`${id}`),
									sql`, `,
								)})`,
								ne(application.status, APPLICATION_STATUS.WITHDRAWN),
								sql`${application.id} not like ${`${SAMPLE_ID_PREFIX}%`}`,
							),
						)
						.groupBy(application.jobId),
			)) as { jobId: string; n: number }[];
			const applicants = new Map(counts.map((c) => [c.jobId, Number(c.n)]));
			return {
				enabled: await isOn(db),
				jobs: rows.map((r) => ({
					id: r.id as string,
					title: r.title as string,
					status: r.status as string,
					isBonanza: Boolean(r.isBonanza),
					companyName: r.companyName as string,
					createdAt: toIso(r.createdAt),
					applicants: applicants.get(r.id) ?? 0,
				})),
			};
		}),

	adminSetJob: adminProcedure.input(z.object({ jobId: z.string().min(1), isBonanza: z.boolean() })).handler(async ({ context, input }) => {
		const [row] = (await (context.db as AnyDb)
			.update(job)
			.set({ isBonanza: input.isBonanza })
			.where(eq(job.id, input.jobId))
			.returning({ title: job.title, organizationId: job.organizationId })) as { title: string; organizationId: string }[];
		if (!row) throw new ORPCError("NOT_FOUND", { message: "Job not found." });
		context.audit.set({ organizationId: row.organizationId, newValues: { title: row.title, isBonanza: input.isBonanza } });
		return { ok: true };
	}),
};
