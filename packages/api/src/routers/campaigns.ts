import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { adminProcedure, protectedProcedure } from "../index";
import {
	addVoucherCodes,
	announceResults,
	CampaignError,
	claimsCsv,
	createCampaign,
	deleteCampaign,
	dismissVerifyBar,
	getCampaign,
	getRewardHints,
	listCampaigns,
	listClaims,
	listUserRewards,
	listVoucherCodes,
	markRewardSeen,
	pendingApprovalCount,
	pickWinners,
	removeVoucherCodes,
	reviewClaims,
	setCampaignStatus,
	swapWinner,
	updateCampaign,
} from "../lib/campaigns/campaigns";
import { CAMPAIGN_AUDIENCES } from "../shared/campaigns";

// The redesign's reward campaigns: api/superadmin/campaigns/* (superadmins)
// and api/rewards/* plus the dashboards' reward hints (employers and
// jobseekers), on the campaign tables (see lib/campaigns/campaigns.ts).

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

const audience = z.enum(CAMPAIGN_AUDIENCES);

/** Runs a campaign action, turning its friendly errors into API errors. */
async function run<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (err) {
		if (err instanceof CampaignError) throw new ORPCError(err.status, { message: err.message });
		throw err;
	}
}

export const campaignsRouter = {
	list: adminProcedure.handler(async ({ context }) => listCampaigns(context.db as AnyDb)),

	// The number beside "Campaigns" in the superadmin sidebar.
	pendingCount: adminProcedure.handler(async ({ context }) => ({ count: await pendingApprovalCount(context.db as AnyDb) })),

	get: adminProcedure.input(z.object({ id: z.string() })).handler(async ({ context, input }) => {
		const campaign = await getCampaign(context.db as AnyDb, input.id);
		if (!campaign) throw new ORPCError("NOT_FOUND", { message: "That campaign no longer exists." });
		return campaign;
	}),

	create: adminProcedure
		.input(z.object({ name: z.string() }))
		.handler(({ context, input }) => run(() => createCampaign(context.db as AnyDb, input.name, context.session.user.id))),

	update: adminProcedure
		.input(z.object({ id: z.string(), campaign: z.unknown() }))
		.handler(({ context, input }) => run(() => updateCampaign(context.db as AnyDb, input.id, input.campaign))),

	setStatus: adminProcedure
		.input(z.object({ id: z.string(), action: z.enum(["live", "pause", "end"]) }))
		.handler(({ context, input }) => run(() => setCampaignStatus(context.db as AnyDb, input.id, input.action))),

	delete: adminProcedure.input(z.object({ id: z.string() })).handler(({ context, input }) =>
		run(async () => {
			await deleteCampaign(context.db as AnyDb, input.id);
			return { ok: true };
		}),
	),

	// Voucher codes for one side.
	codes: adminProcedure
		.input(z.object({ id: z.string(), audience }))
		.handler(({ context, input }) => run(() => listVoucherCodes(context.db as AnyDb, input.id, input.audience))),

	addCodes: adminProcedure
		.input(z.object({ id: z.string(), audience, text: z.string().max(2_000_000), expiresOn: z.string().nullable() }))
		.handler(({ context, input }) =>
			run(() => addVoucherCodes(context.db as AnyDb, input.id, input.audience, input.text, input.expiresOn)),
		),

	// One code ("<id>") or every unused one ("unused").
	removeCodes: adminProcedure
		.input(z.object({ id: z.string(), audience, codeId: z.string() }))
		.handler(({ context, input }) => run(() => removeVoucherCodes(context.db as AnyDb, input.id, input.audience, input.codeId))),

	claims: adminProcedure
		.input(z.object({ id: z.string() }))
		.handler(({ context, input }) => run(() => listClaims(context.db as AnyDb, input.id))),

	review: adminProcedure
		.input(
			z.object({
				id: z.string(),
				claimIds: z.array(z.string()).max(1000),
				decision: z.enum(["approve", "reject"]),
				reason: z.string().nullable(),
			}),
		)
		.handler(({ context, input }) =>
			run(() =>
				reviewClaims(context.db as AnyDb, input.id, input.claimIds, input.decision, input.reason, context.session.user.email),
			),
		),

	exportClaims: adminProcedure
		.input(z.object({ id: z.string() }))
		.handler(({ context, input }) => run(() => claimsCsv(context.db as AnyDb, input.id))),

	// The lucky draw: pick, swap one, then confirm & announce.
	pickWinners: adminProcedure
		.input(z.object({ id: z.string(), audience }))
		.handler(({ context, input }) => run(() => pickWinners(context.db as AnyDb, input.id, input.audience))),

	swapWinner: adminProcedure
		.input(z.object({ id: z.string(), claimId: z.string() }))
		.handler(({ context, input }) => run(() => swapWinner(context.db as AnyDb, input.id, input.claimId))),

	announce: adminProcedure
		.input(z.object({ id: z.string(), audience }))
		.handler(({ context, input }) =>
			run(() => announceResults(context.db as AnyDb, input.id, input.audience, context.session.user.email)),
		),
};

export const rewardsRouter = {
	// The dashboard's reward bits: the verify bar (and its reward offer),
	// "My Rewards" in the sidebar, and the "You've earned a reward" popup.
	hints: protectedProcedure
		.input(z.object({ audience }))
		.handler(({ context, input }) => getRewardHints(context.db as AnyDb, context.session.user.id, input.audience)),

	// The "Verify your phone number" bar was closed.
	dismissVerifyBar: protectedProcedure.handler(async ({ context }) => {
		await dismissVerifyBar(context.db as AnyDb, context.session.user.id);
		return { ok: true };
	}),

	// My Rewards.
	mine: protectedProcedure
		.input(z.object({ audience }))
		.handler(({ context, input }) => listUserRewards(context.db as AnyDb, context.session.user.id, input.audience)),

	// The popup was closed.
	seen: protectedProcedure.input(z.object({ claimId: z.string() })).handler(async ({ context, input }) => {
		await markRewardSeen(context.db as AnyDb, context.session.user.id, input.claimId);
		return { ok: true };
	}),
};
