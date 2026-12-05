import { ORPCError } from "@orpc/client";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { SearchTalentView } from "@/components/talent/search-talent-view";
import { requireOnboarded } from "@/lib/route-guards";
import { orpc, queryClient } from "@/utils/orpc";

// v1's hr-manager/search-talent. Owners, Admins and Hiring managers (their
// own jobs); a Panel member goes to Interviews.
export const Route = createFileRoute("/employer/search-talent")({
	beforeLoad: async () => {
		await requireOnboarded("employer");
		try {
			await queryClient.fetchQuery({
				...orpc.talent.search.queryOptions({ input: {} }),
				staleTime: 0,
				meta: { suppressErrorToast: true },
			});
		} catch (err) {
			if (err instanceof ORPCError && err.code === "FORBIDDEN") throw redirect({ to: "/employer/interviews" });
		}
	},
	component: SearchTalentView,
});
