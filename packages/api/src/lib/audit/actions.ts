// The actions v3 writes to v1's audit_logs — v1's list (routers' emitAudit
// calls) mapped onto v3's procedures, minus v1's billing, which v3 doesn't
// have. Key = the oRPC path, stored as
// audit_logs.action. `type` is resource_type; `id` names the input field
// holding the record's id (else the handler sets it with context.audit).

export type AuditedAction = { type: string; id?: string };

export const AUDITED_ACTIONS: Record<string, AuditedAction> = {
	// Employer: jobs
	"job.create": { type: "job" },
	"job.update": { type: "job", id: "id" },
	"job.delete": { type: "job", id: "id" },
	// Employer: company and team
	"employer.saveProfile": { type: "organization" },
	"team.invite": { type: "member", id: "email" },
	"team.changeRole": { type: "member", id: "id" },
	"team.remove": { type: "member", id: "id" },
	"team.reviewDeletion": { type: "account_deletion_request", id: "requestId" },
	// Jobseeker / any account
	"application.withdraw": { type: "application", id: "id" },
	"jobseeker.submitVerification": { type: "jobseeker_profile" },
	"auth.requestAccountDeletion": { type: "user" },
	// Platform admins
	"admin.updateJobPosting": { type: "job", id: "id" },
	"admin.setJobExpiry": { type: "job", id: "id" },
	"admin.setJobDays": { type: "app_settings" },
	"admin.updateEmployerSsm": { type: "organization", id: "id" },
	"admin.setCompanySuspended": { type: "organization", id: "id" },
	"admin.setCompanyLimit": { type: "user", id: "userId" },
	"admin.reviewAccountDeletion": { type: "account_deletion_request", id: "requestId" },
	"admin.icReview": { type: "jobseeker_profile", id: "profileId" },
	"admin.setIcVerification": { type: "jobseeker_profile", id: "profileId" },
	"admin.setUserBanned": { type: "user", id: "userId" },
	"admin.addAdmin": { type: "user", id: "email" },
	"admin.removeAdmin": { type: "user", id: "userId" },
	"admin.toggleJobseekerReferralActivation": { type: "user", id: "userId" },
	"admin.toggleReferralActivation": { type: "organization", id: "organizationId" },
	"admin.updateReferralTiers": { type: "referral_tiers" },
	"admin.reviewEmployerCommission": { type: "referral_claim", id: "claimId" },
	"admin.markEmployerCommissionPaid": { type: "referral_claim", id: "claimId" },
	"admin.grantPromos": { type: "promo_grant" },
	"admin.revokePromoGrant": { type: "promo_grant", id: "grantId" },
	"admin.sendBlastNotification": { type: "push_notification_blast" },
	"admin.scheduleBlastNotification": { type: "push_notification_blast" },
	"admin.cancelScheduledBlast": { type: "push_notification_blast", id: "blastId" },
	"admin.deleteBlastNotification": { type: "push_notification_blast", id: "blastId" },
	"preRegister.blastEmail": { type: "email_blast" },
	"forum.clear": { type: "hrgiga_forum_checkins" },
	"bonanza.adminSetEnabled": { type: "app_settings" },
	"bonanza.adminSetJob": { type: "job", id: "jobId" },
	"ads.review": { type: "ad_request", id: "id" },
	"campaigns.review": { type: "campaign", id: "id" },
};

export const AUDITED_ACTION_KEYS = Object.keys(AUDITED_ACTIONS);
