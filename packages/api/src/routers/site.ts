import { z } from "zod";
import { publicProcedure } from "../index";
import { resolveSiteTheme } from "../lib/site/themes";
import { THEME_AUDIENCES } from "../shared/site-themes";
import { getWelcomeImages } from "../lib/site/welcome-images";

// Public, site-wide settings the landing pages read (the redesign's
// site_settings, kept in v1's app_settings).
export const siteRouter = {
	// The welcome popup image for each landing page; null = the built-in picture.
	welcomeImages: publicProcedure.handler(async ({ context }) => {
		const images = await getWelcomeImages(context.db, context.origin);
		return { employer: images.employer.url, jobseeker: images.jobseeker.url };
	}),

	// The redesign's SiteThemeLayer data: what one side shows right now — the
	// live theme, or an admin's "Preview on site" (previewId, admins only) —
	// or null for the default design.
	theme: publicProcedure
		.input(z.object({ audience: z.enum(THEME_AUDIENCES), previewId: z.string().nullable() }))
		.handler(async ({ context, input }) => {
			const isAdmin = (context.session?.user as { role?: string | null } | undefined)?.role === "admin";
			return resolveSiteTheme(context.db, context.origin, input.audience, input.previewId, isAdmin);
		}),
};
