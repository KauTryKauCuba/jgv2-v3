import { createFileRoute } from "@tanstack/react-router";
import { AiInterviewRoomPage } from "@/components/video-interviews/ai-interview-room";
import { requireOnboarded } from "@/lib/route-guards";

// The redesign's src/app/jobseeker/ai-interview/[id]/page.tsx: the
// applicant's AI interview — consent, a practice question, then five
// recorded answers. Only the person it was sent to can open it.
export const Route = createFileRoute("/jobseeker/ai-interview/$id")({
	beforeLoad: async () => {
		await requireOnboarded("jobseeker");
	},
	component: AiInterviewPage,
});

function AiInterviewPage() {
	const { id } = Route.useParams();
	return <AiInterviewRoomPage interviewId={id} />;
}
