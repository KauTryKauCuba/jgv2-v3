import { ORPCError } from "@orpc/client";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { PosterGeneratorView } from "@/components/jobs/poster-generator-view";
import { redirectScopedTeammate, requireOnboarded } from "@/lib/route-guards";
import { orpc, queryClient } from "@/utils/orpc";

// The redesign's src/app/employer/jobs/poster-generator/page.tsx. Owners and
// Admins only, as in the redesign: Hiring managers go to the Dashboard,
// Panel members to Interviews.
export const Route = createFileRoute("/employer/jobs/poster-generator")({
	beforeLoad: async () => {
		await requireOnboarded("employer");
		await redirectScopedTeammate();
		try {
			await queryClient.fetchQuery({ ...orpc.posters.page.queryOptions(), staleTime: 0, meta: { suppressErrorToast: true } });
		} catch (err) {
			if (err instanceof ORPCError && err.code === "FORBIDDEN") throw redirect({ to: "/employer/jobs" });
			// Anything else: the page shows its own error.
		}
	},
	component: PosterGeneratorView,
});
