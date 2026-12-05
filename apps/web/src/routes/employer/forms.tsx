import { createFileRoute } from "@tanstack/react-router";
import { ApplicationFormSettingsView } from "@/components/application-form/application-form-settings-view";
import { redirectScopedTeammate, requireOnboarded } from "@/lib/route-guards";

// v1's hr-manager/forms (the Job Application Form). Owners and Admins only.
export const Route = createFileRoute("/employer/forms")({
	beforeLoad: async () => {
		await requireOnboarded("employer");
		await redirectScopedTeammate();
	},
	component: ApplicationFormSettingsView,
});
