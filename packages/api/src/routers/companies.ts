import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { publicProcedure } from "../index";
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
};
