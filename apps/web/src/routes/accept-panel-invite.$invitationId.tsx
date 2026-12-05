import { createFileRoute } from "@tanstack/react-router";
import { AcceptPanelInvitePage } from "@/components/outside-interviewers/accept-invite-page";

// v1's /accept-panel-invite/<id>: an outside interviewer's invite link.
// Public — opening it changes nothing; accepting is a button press.
export const Route = createFileRoute("/accept-panel-invite/$invitationId")({
	component: AcceptRoute,
});

function AcceptRoute() {
	const { invitationId } = Route.useParams();
	return <AcceptPanelInvitePage invitationId={invitationId} />;
}
