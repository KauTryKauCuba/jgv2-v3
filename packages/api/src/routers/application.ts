import { applicationApplyProcedures } from "./application-apply";
import { applicationEmployerProcedures } from "./application-employer";
import { applicationJobseekerProcedures } from "./application-jobseeker";

// v1's application router (packages/api/src/routers/application.ts), the
// parts the dashboards use so far, under v1's names: the employer's
// Applicants and posting pages (application-employer.ts) and the
// jobseeker's My Applications (application-jobseeker.ts) and Apply
// (application-apply.ts).
export const applicationRouter = {
	...applicationEmployerProcedures,
	...applicationApplyProcedures,
	...applicationJobseekerProcedures,
};
