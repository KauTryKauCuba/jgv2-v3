import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { bookmarkCompany } from "@jobgiga-app/db/schema/jobs";
import { organization } from "@jobgiga-app/db/schema/auth";
import { and, desc, eq, ne } from "drizzle-orm";
import { protectedProcedure, publicProcedure } from "../index";
import { toIso } from "../shared/application-status";
import {
	employersWithPostings,
	getPublicCompany,
	latestActivePostings,
	latestShortlistAndInterviewActivity,
	listCompanyDirectory,
} from "../lib/companies/public";

// Public company data (the redesign's lib/public-data.ts + company
// directory): anyone, signed in or not, can browse.
export const companiesRouter = {
	// /companies: every company, plus the "Who's hiring" showcase row.
	directory: publicProcedure.handler(async ({ context }) => {
		const [companies, highlights] = await Promise.all([
			listCompanyDirectory(context.db, context.origin),
			employersWithPostings(context.db, context.origin, 6),
		]);
		return { companies, highlights };
	}),

	// /companies/<id>: one company's public page.
	get: publicProcedure.input(z.object({ id: z.string().min(1) })).handler(async ({ input, context }) => {
		const company = await getPublicCompany(context.db, context.origin, input.id);
		if (!company) throw new ORPCError("NOT_FOUND", { message: "Company not found." });
		return { company };
	}),

	// The employer landing page: the hero's live card and the "Who's hiring" row.
	landing: publicProcedure.handler(async ({ context }) => {
		const [hiringCompanies, highlights, latestPostings, latestActivity] = await Promise.all([
			employersWithPostings(context.db, context.origin, 5),
			employersWithPostings(context.db, context.origin, 6),
			latestActivePostings(context.db, context.origin, 5),
			latestShortlistAndInterviewActivity(context.db, context.origin, 5),
		]);
		return { hiringCompanies, highlights, latestPostings, latestActivity };
	}),

	// v1's company.bookmarkCompany / unbookmarkCompany / getBookmarkedCompanies
	// (bookmark_company): a jobseeker's saved companies — the heart on the
	// company page and directory cards, and the Saved page's second list.
	bookmark: {
		save: protectedProcedure.input(z.object({ companyId: z.string().min(1) })).handler(async ({ input, context }) => {
			// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite).
			const db = context.db as any;
			const userId = context.session.user.id;
			const [org] = await db
				.select({ id: organization.id })
				.from(organization)
				.where(and(eq(organization.id, input.companyId), ne(organization.status, "suspended")))
				.limit(1);
			if (!org) throw new ORPCError("NOT_FOUND", { message: "This company isn't available to save." });
			// Saving twice is fine: the heart just stays on.
			await db
				.insert(bookmarkCompany)
				.values({ id: crypto.randomUUID(), companyId: input.companyId, userId })
				.onConflictDoNothing({ target: [bookmarkCompany.companyId, bookmarkCompany.userId] });
			return { saved: true as const };
		}),

		unsave: protectedProcedure.input(z.object({ companyId: z.string().min(1) })).handler(async ({ input, context }) => {
			// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite).
			const db = context.db as any;
			await db
				.delete(bookmarkCompany)
				.where(and(eq(bookmarkCompany.companyId, input.companyId), eq(bookmarkCompany.userId, context.session.user.id)));
			return { saved: false as const };
		}),

		// Just the ids, for the hearts on the directory and company page.
		ids: protectedProcedure.handler(async ({ context }) => {
			// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite).
			const db = context.db as any;
			const rows = (await db
				.select({ companyId: bookmarkCompany.companyId })
				.from(bookmarkCompany)
				.where(eq(bookmarkCompany.userId, context.session.user.id))) as { companyId: string }[];
			return rows.map((r) => r.companyId);
		}),

		// The Saved page's list: newest first, as directory cards. A company
		// suspended since it was saved drops out until it's reactivated.
		list: protectedProcedure.handler(async ({ context }) => {
			// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite).
			const db = context.db as any;
			const rows = (await db
				.select({ companyId: bookmarkCompany.companyId, savedAt: bookmarkCompany.bookmarkedAt })
				.from(bookmarkCompany)
				.where(eq(bookmarkCompany.userId, context.session.user.id))
				.orderBy(desc(bookmarkCompany.bookmarkedAt))) as { companyId: string; savedAt: string }[];
			const cards = await listCompanyDirectory(
				db,
				context.origin,
				rows.map((r) => r.companyId),
			);
			const byId = new Map(cards.map((c) => [c.id, c]));
			return rows.flatMap((r) => {
				const company = byId.get(r.companyId);
				return company ? [{ company, savedAt: toIso(r.savedAt) }] : [];
			});
		}),
	},
};
