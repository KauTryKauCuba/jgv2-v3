import { ORPCError } from "@orpc/client";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { CompanyNotFoundView, CompanyProfileView } from "@/components/companies/company-profile-view";
import { orpc, queryClient } from "@/utils/orpc";

// The redesign's src/app/companies/[id]/page.tsx: one company's public page,
// from v1's organization table (companies.get, public).
export const Route = createFileRoute("/companies/$companyId")({
	loader: async ({ params }) => {
		try {
			const { company } = await queryClient.fetchQuery({
				...orpc.companies.get.queryOptions({ input: { id: params.companyId } }),
				meta: { suppressErrorToast: true },
			});
			return company;
		} catch (err) {
			if (err instanceof ORPCError && err.code === "NOT_FOUND") throw notFound();
			throw err;
		}
	},
	component: CompanyPage,
	notFoundComponent: CompanyNotFoundView,
	head: ({ loaderData }) => ({
		meta: loaderData
			? [
					{ title: `${loaderData.companyName} · JobGiga` },
					{ name: "description", content: `${loaderData.companyName} — ${loaderData.industry}. See open roles on JobGiga.` },
				]
			: [{ title: "Company not found · JobGiga" }],
	}),
});

function CompanyPage() {
	const company = Route.useLoaderData();
	return <CompanyProfileView company={company} />;
}
