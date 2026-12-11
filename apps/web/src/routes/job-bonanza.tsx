import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BonanzaPageView } from "@/components/jobs/bonanza-page-view";
import { orpc } from "@/utils/orpc";

// v1's /job-bonanza, as a page of the campaign's jobs.
export const Route = createFileRoute("/job-bonanza")({
	component: BonanzaPage,
});

function BonanzaPage() {
	const query = useQuery({ ...orpc.bonanza.jobs.queryOptions(), staleTime: 0, meta: { suppressErrorToast: true } });
	return <BonanzaPageView data={query.data ?? null} pending={query.isPending} />;
}
