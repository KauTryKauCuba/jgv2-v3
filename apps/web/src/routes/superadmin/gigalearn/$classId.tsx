import { createFileRoute } from "@tanstack/react-router";
import { SuperadminGigalearnClassView } from "@/components/superadmin/superadmin-gigalearn-class-view";

// The admin check is on the /superadmin layout route.
export const Route = createFileRoute("/superadmin/gigalearn/$classId")({
	component: ClassPage,
});

function ClassPage() {
	const { classId } = Route.useParams();
	return <SuperadminGigalearnClassView key={classId} classId={classId} />;
}
