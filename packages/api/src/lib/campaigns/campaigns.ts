import { jobseekerProfile, member, organization, user } from "@jobgiga-app/db/schema/auth";
import { campaignClaims, campaignRewards, campaigns, campaignVoucherCodes } from "@jobgiga-app/db/schema/campaigns";
import { and, asc, count, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import {
	CAMPAIGN_AUDIENCES,
	CAMPAIGN_NAME_MAX,
	CAMPAIGN_TERMS_MAX,
	type Campaign,
	type CampaignAudience,
	type CampaignClaimRow,
	type CampaignClaimStatus,
	type CampaignReward,
	type CampaignRewardType,
	type CampaignStatus,
	CLAIM_STATUS_LABEL,
	CODES_PER_UPLOAD_MAX,
	campaignPhase,
	formatMytDateTime,
	isIsoDate,
	mytDate,
	mytEndOfDay,
	mytLastDay,
	mytStartOfDay,
	parseVoucherCodes,
	REJECT_REASON_MAX,
	REWARD_DETAILS_MAX,
	REWARD_TITLE_MAX,
	type RewardStats,
	SIDE_LABEL,
	termsTemplate,
	todayInMalaysia,
	type UserReward,
	type UserRewardState,
	WINNER_COUNT_MAX,
} from "../../shared/campaigns";
import { toMalaysianMobileE164 } from "../../shared/phone";
import { SAMPLE_ID_PREFIX } from "../sample-data";
import { notify } from "../notifications/notify";

// The redesign's lib/campaigns.ts on v3's database. A superadmin offers
// employers and/or jobseekers a reward for verifying their phone number. The
// same fairness rules:
//  • one reward per person AND per phone number per campaign — across both
//    sides (the unique indexes), and kept after an account is deleted;
//  • only one live campaign per side at a time;
//  • a code goes to one claim only (a guarded update — SQLite has no row
//    locks, so `claim_id IS NULL` is checked in the same statement);
//  • platform admins, sample accounts and employer teammates never qualify;
//  • people who verified before the campaign started qualify too — they get
//    it the next time they open JobGiga while it runs.
// Different on purpose: approvals and draw results go to the bell, but no
// emails are sent (v3 has no email sending yet). A phone
// counts as verified when it's v1's user.phone_number with user.phone_verified
// (v3 keeps one verified number per account), and matches the number on the
// person's jobseeker profile or their company member row.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

export class CampaignError extends Error {
	constructor(
		message: string,
		public status: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT" = "BAD_REQUEST",
	) {
		super(message);
	}
}

type CampaignRow = typeof campaigns.$inferSelect;
type RewardRow = typeof campaignRewards.$inferSelect;
type ClaimRow = typeof campaignClaims.$inferSelect;

const nowIso = () => new Date().toISOString();
const sqliteNow = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const toIso = (value: string) => (/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(" ", "T")}Z`);
const asDate = (value: string | null) => (value ? new Date(value) : null);

const emptyStats = (): RewardStats => ({
	claims: 0,
	pending: 0,
	approved: 0,
	rejected: 0,
	entered: 0,
	selected: 0,
	won: 0,
	codesTotal: 0,
	codesAvailable: 0,
	codesExpired: 0,
});

function toReward(r: RewardRow): CampaignReward {
	return {
		id: r.id,
		audience: r.audience as CampaignAudience,
		enabled: Boolean(r.enabled),
		type: r.type as CampaignRewardType,
		title: r.title,
		details: r.details,
		valueRm: r.valueRm ?? null,
		winnerCount: r.winnerCount,
		drawnAt: r.drawnAt,
		announcedAt: r.announcedAt,
	};
}

async function statsFor(db: AnyDb, rewardIds: string[]): Promise<Map<string, RewardStats>> {
	const out = new Map(rewardIds.map((id) => [id, emptyStats()]));
	if (rewardIds.length === 0) return out;
	const today = todayInMalaysia();
	const [claimRows, codeRows] = await Promise.all([
		db
			.select({ rewardId: campaignClaims.rewardId, status: campaignClaims.status, n: count() })
			.from(campaignClaims)
			.where(inArray(campaignClaims.rewardId, rewardIds))
			.groupBy(campaignClaims.rewardId, campaignClaims.status) as Promise<{ rewardId: string; status: string; n: number }[]>,
		db
			.select({
				rewardId: campaignVoucherCodes.rewardId,
				total: count(),
				available: sql<number>`sum(case when ${campaignVoucherCodes.claimId} is null and (${campaignVoucherCodes.expiresOn} is null or ${campaignVoucherCodes.expiresOn} >= ${today}) then 1 else 0 end)`,
				expired: sql<number>`sum(case when ${campaignVoucherCodes.claimId} is null and ${campaignVoucherCodes.expiresOn} < ${today} then 1 else 0 end)`,
			})
			.from(campaignVoucherCodes)
			.where(inArray(campaignVoucherCodes.rewardId, rewardIds))
			.groupBy(campaignVoucherCodes.rewardId) as Promise<{ rewardId: string; total: number; available: number; expired: number }[]>,
	]);
	for (const row of claimRows) {
		const s = out.get(row.rewardId);
		if (!s) continue;
		s.claims += Number(row.n);
		if (row.status !== "not_selected") s[row.status as Exclude<CampaignClaimStatus, "not_selected">] += Number(row.n);
	}
	for (const row of codeRows) {
		const s = out.get(row.rewardId);
		if (!s) continue;
		s.codesTotal = Number(row.total);
		s.codesAvailable = Number(row.available ?? 0);
		s.codesExpired = Number(row.expired ?? 0);
	}
	return out;
}

function toCampaign(row: CampaignRow, rewardRows: RewardRow[], stats: Map<string, RewardStats>): Campaign {
	const byAudience = Object.fromEntries(rewardRows.map((r) => [r.audience, r])) as Partial<Record<CampaignAudience, RewardRow>>;
	const rewards = {} as Campaign["rewards"];
	const sideStats = {} as Campaign["stats"];
	for (const audience of CAMPAIGN_AUDIENCES) {
		const r = byAudience[audience];
		rewards[audience] = r
			? toReward(r)
			: { id: "", audience, enabled: false, type: "voucher", title: "", details: "", valueRm: null, winnerCount: 1, drawnAt: null, announcedAt: null };
		sideStats[audience] = (r && stats.get(r.id)) || emptyStats();
	}
	const startsAt = asDate(row.startsAt);
	const endsAt = asDate(row.endsAt);
	return {
		id: row.id,
		name: row.name,
		trigger: row.trigger,
		status: row.status as CampaignStatus,
		phase: campaignPhase(row.status as CampaignStatus, startsAt, endsAt),
		needsApproval: Boolean(row.needsApproval),
		startsOn: startsAt ? mytDate(startsAt) : null,
		endsOn: endsAt ? mytLastDay(endsAt) : null,
		terms: row.terms,
		endedAt: row.endedAt,
		createdAt: toIso(row.createdAt),
		updatedAt: toIso(row.updatedAt),
		rewards,
		stats: sideStats,
	};
}

export async function listCampaigns(db: AnyDb): Promise<Campaign[]> {
	const rows = (await db.select().from(campaigns).orderBy(desc(campaigns.createdAt))) as CampaignRow[];
	if (rows.length === 0) return [];
	const rewardRows = (await db
		.select()
		.from(campaignRewards)
		.where(
			inArray(
				campaignRewards.campaignId,
				rows.map((r) => r.id),
			),
		)) as RewardRow[];
	const stats = await statsFor(
		db,
		rewardRows.map((r) => r.id),
	);
	const order: Record<Campaign["phase"], number> = { running: 0, scheduled: 1, paused: 2, draft: 3, finished: 4 };
	return rows
		.map((row) =>
			toCampaign(
				row,
				rewardRows.filter((r) => r.campaignId === row.id),
				stats,
			),
		)
		.sort((a, b) => order[a.phase] - order[b.phase]);
}

export async function getCampaign(db: AnyDb, id: string): Promise<Campaign | null> {
	const [row] = (await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1)) as CampaignRow[];
	if (!row) return null;
	const rewardRows = (await db.select().from(campaignRewards).where(eq(campaignRewards.campaignId, id))) as RewardRow[];
	return toCampaign(
		row,
		rewardRows,
		await statsFor(
			db,
			rewardRows.map((r) => r.id),
		),
	);
}

async function requireCampaign(db: AnyDb, id: string): Promise<Campaign> {
	const campaign = await getCampaign(db, id);
	if (!campaign) throw new CampaignError("That campaign no longer exists.", "NOT_FOUND");
	return campaign;
}

export async function createCampaign(db: AnyDb, name: string, userId: string): Promise<Campaign> {
	const clean = name.trim();
	if (!clean) throw new CampaignError("Give the campaign a name.");
	if (clean.length > CAMPAIGN_NAME_MAX) throw new CampaignError(`Keep the name under ${CAMPAIGN_NAME_MAX} characters.`);
	const id = crypto.randomUUID();
	await db.batch([
		db.insert(campaigns).values({ id, name: clean, terms: termsTemplate(), createdByUserId: userId }),
		...CAMPAIGN_AUDIENCES.map((audience) =>
			db.insert(campaignRewards).values({ id: crypto.randomUUID(), campaignId: id, audience, enabled: true }),
		),
	]);
	return requireCampaign(db, id);
}

// ───────────────────────── Editing ─────────────────────────

type RewardInput = {
	enabled: boolean;
	type: CampaignRewardType;
	title: string;
	details: string;
	valueRm: number | null;
	winnerCount: number;
};

type CampaignInput = {
	name: string;
	needsApproval: boolean;
	startsOn: string | null;
	endsOn: string | null;
	terms: string;
	rewards: Record<CampaignAudience, RewardInput>;
};

function parseRewardInput(audience: CampaignAudience, raw: unknown): RewardInput {
	const r = (raw ?? {}) as Record<string, unknown>;
	const side = SIDE_LABEL[audience].toLowerCase();
	const type = r.type === "draw" ? "draw" : r.type === "voucher" ? "voucher" : null;
	if (!type) throw new CampaignError(`Choose a reward type for ${side}.`);
	const title = typeof r.title === "string" ? r.title.trim() : "";
	if (title.length > REWARD_TITLE_MAX) throw new CampaignError(`Keep the ${side} reward name under ${REWARD_TITLE_MAX} characters.`);
	const details = typeof r.details === "string" ? r.details.trim() : "";
	if (details.length > REWARD_DETAILS_MAX) throw new CampaignError(`Keep the ${side} details under ${REWARD_DETAILS_MAX} characters.`);
	let valueRm: number | null = null;
	if (r.valueRm !== null && r.valueRm !== undefined && r.valueRm !== "") {
		const n = Number(r.valueRm);
		if (!Number.isFinite(n) || n < 0 || n > 100_000) throw new CampaignError(`Enter the ${side} voucher value in RM (or leave it empty).`);
		valueRm = Math.round(n * 100) / 100;
	}
	const winnerCount = Number(r.winnerCount ?? 1);
	if (!Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > WINNER_COUNT_MAX) {
		throw new CampaignError(`The number of ${side} winners must be between 1 and ${WINNER_COUNT_MAX}.`);
	}
	return { enabled: r.enabled === true, type, title, details, valueRm, winnerCount };
}

function parseCampaignInput(raw: unknown): CampaignInput {
	const b = (raw ?? {}) as Record<string, unknown>;
	const name = typeof b.name === "string" ? b.name.trim() : "";
	if (!name) throw new CampaignError("Give the campaign a name.");
	if (name.length > CAMPAIGN_NAME_MAX) throw new CampaignError(`Keep the name under ${CAMPAIGN_NAME_MAX} characters.`);
	const startsOn = b.startsOn === null || b.startsOn === "" || b.startsOn === undefined ? null : b.startsOn;
	const endsOn = b.endsOn === null || b.endsOn === "" || b.endsOn === undefined ? null : b.endsOn;
	if (startsOn !== null && !isIsoDate(startsOn)) throw new CampaignError("The start date isn't a real date.");
	if (endsOn !== null && !isIsoDate(endsOn)) throw new CampaignError("The end date isn't a real date.");
	if (startsOn && endsOn && endsOn < startsOn) throw new CampaignError("The end date is before the start date.");
	const terms = typeof b.terms === "string" ? b.terms.trim() : "";
	if (terms.length > CAMPAIGN_TERMS_MAX) throw new CampaignError(`Keep the terms under ${CAMPAIGN_TERMS_MAX} characters.`);
	const rewards = (b.rewards ?? {}) as Record<string, unknown>;
	return {
		name,
		needsApproval: b.needsApproval !== false,
		startsOn: startsOn as string | null,
		endsOn: endsOn as string | null,
		terms,
		rewards: {
			employer: parseRewardInput("employer", rewards.employer),
			jobseeker: parseRewardInput("jobseeker", rewards.jobseeker),
		},
	};
}

/** Problems that stop a campaign going (or staying) live. Saving a live one skips the stock and date checks. */
function liveProblems(input: Pick<CampaignInput, "rewards" | "endsOn">, stats: Campaign["stats"], opts: { saving?: boolean } = {}): string[] {
	const problems: string[] = [];
	const enabled = CAMPAIGN_AUDIENCES.filter((a) => input.rewards[a].enabled);
	if (enabled.length === 0) problems.push("Turn on the reward for employers, jobseekers or both.");
	for (const a of enabled) {
		const reward = input.rewards[a];
		const side = SIDE_LABEL[a].toLowerCase();
		if (!reward.title) problems.push(`Say what ${side} get (the reward name).`);
		if (!opts.saving && reward.type === "voucher" && stats[a].codesAvailable === 0) {
			problems.push(`Add voucher codes for ${side} on the Voucher codes tab — there are none to give yet.`);
		}
	}
	if (!opts.saving && input.endsOn && input.endsOn < todayInMalaysia()) problems.push("The end date has already passed — move it later.");
	return problems;
}

/** Another campaign already live for one of these sides? */
async function liveConflict(db: AnyDb, campaignId: string, audiences: CampaignAudience[]): Promise<string | null> {
	if (audiences.length === 0) return null;
	const rows = (await db
		.select({ name: campaigns.name, audience: campaignRewards.audience })
		.from(campaigns)
		.innerJoin(campaignRewards, eq(campaignRewards.campaignId, campaigns.id))
		.where(
			and(
				eq(campaigns.status, "live"),
				ne(campaigns.id, campaignId),
				or(isNull(campaigns.endsAt), gt(campaigns.endsAt, nowIso())),
				eq(campaignRewards.enabled, true),
				inArray(campaignRewards.audience, audiences),
			),
		)
		.limit(1)) as { name: string; audience: CampaignAudience }[];
	const hit = rows[0];
	return hit
		? `“${hit.name}” is already live for ${SIDE_LABEL[hit.audience].toLowerCase()}. Pause or end it first — only one campaign can run per side.`
		: null;
}

export async function updateCampaign(db: AnyDb, id: string, raw: unknown): Promise<Campaign> {
	const current = await requireCampaign(db, id);
	const input = parseCampaignInput(raw);
	const ended = current.phase === "finished";
	const drawn = CAMPAIGN_AUDIENCES.some((a) => current.rewards[a].drawnAt);

	if (current.status === "ended" && (input.startsOn !== current.startsOn || input.endsOn !== current.endsOn)) {
		throw new CampaignError("This campaign has ended, so its dates can't change.");
	}
	if (drawn && input.endsOn !== current.endsOn) throw new CampaignError("Winners have been picked, so the end date can't change.");
	if (input.endsOn && input.endsOn !== current.endsOn && input.endsOn < todayInMalaysia()) {
		throw new CampaignError("The end date can't be in the past.");
	}
	for (const a of CAMPAIGN_AUDIENCES) {
		const before = current.rewards[a];
		const next = input.rewards[a];
		const side = SIDE_LABEL[a].toLowerCase();
		if (next.type !== before.type && current.stats[a].claims > 0) {
			throw new CampaignError(`People have already claimed the ${side} reward, so its type can't change.`);
		}
		if (before.drawnAt && next.winnerCount !== before.winnerCount) {
			throw new CampaignError(`Winners have been picked for ${side}, so the number of winners can't change.`);
		}
		if (ended && next.enabled !== before.enabled) throw new CampaignError("This campaign has ended — sides can't be turned on or off.");
	}
	const staysLive = current.status === "live" && current.phase !== "finished";
	if (staysLive) {
		const problems = liveProblems(input, current.stats, { saving: true });
		if (problems.length) throw new CampaignError(`This campaign is live — ${problems[0]!.charAt(0).toLowerCase()}${problems[0]!.slice(1)}`);
		const turnedOn = CAMPAIGN_AUDIENCES.filter((a) => input.rewards[a].enabled && !current.rewards[a].enabled);
		const conflict = await liveConflict(db, id, turnedOn);
		if (conflict) throw new CampaignError(conflict, "CONFLICT");
	}

	await db.batch([
		db
			.update(campaigns)
			.set({
				name: input.name,
				needsApproval: input.needsApproval,
				startsAt: input.startsOn ? mytStartOfDay(input.startsOn).toISOString() : null,
				endsAt: input.endsOn ? mytEndOfDay(input.endsOn).toISOString() : null,
				terms: input.terms,
				updatedAt: sqliteNow(),
			})
			.where(eq(campaigns.id, id)),
		...CAMPAIGN_AUDIENCES.map((a) => {
			const r = input.rewards[a];
			return db
				.update(campaignRewards)
				.set({
					enabled: r.enabled,
					type: r.type,
					title: r.title,
					details: r.details,
					valueRm: r.valueRm,
					winnerCount: r.winnerCount,
					updatedAt: sqliteNow(),
				})
				.where(eq(campaignRewards.id, current.rewards[a].id));
		}),
	]);
	return requireCampaign(db, id);
}

export async function setCampaignStatus(db: AnyDb, id: string, action: "live" | "pause" | "end"): Promise<Campaign> {
	const current = await requireCampaign(db, id);
	if (action === "live") {
		if (current.status === "ended" || current.phase === "finished") throw new CampaignError("This campaign has ended. Start a new one instead.");
		if (current.status === "live") return current;
		const problems = liveProblems({ rewards: current.rewards, endsOn: current.endsOn }, current.stats);
		if (problems.length) throw new CampaignError(problems[0]!);
		const conflict = await liveConflict(
			db,
			id,
			CAMPAIGN_AUDIENCES.filter((a) => current.rewards[a].enabled),
		);
		if (conflict) throw new CampaignError(conflict, "CONFLICT");
		await db.update(campaigns).set({ status: "live", updatedAt: sqliteNow() }).where(eq(campaigns.id, id));
	} else if (action === "pause") {
		if (current.status !== "live" || current.phase === "finished") throw new CampaignError("Only a live campaign can be paused.");
		await db.update(campaigns).set({ status: "paused", updatedAt: sqliteNow() }).where(eq(campaigns.id, id));
	} else {
		if (current.status === "draft") throw new CampaignError("This campaign never went live — delete it instead.");
		if (current.status === "ended") return current;
		await db.update(campaigns).set({ status: "ended", endedAt: nowIso(), updatedAt: sqliteNow() }).where(eq(campaigns.id, id));
	}
	return requireCampaign(db, id);
}

export async function deleteCampaign(db: AnyDb, id: string): Promise<void> {
	const current = await requireCampaign(db, id);
	const claims = CAMPAIGN_AUDIENCES.reduce((n, a) => n + current.stats[a].claims, 0);
	if (claims > 0) {
		throw new CampaignError(
			"People have already claimed rewards from this campaign, so it can't be deleted. End it instead — their rewards stay safe.",
		);
	}
	if (current.status === "live" && current.phase !== "finished") throw new CampaignError("Pause or end the campaign before deleting it.");
	await db.delete(campaigns).where(eq(campaigns.id, id));
}

// ───────────────────────── Voucher codes ─────────────────────────

async function requireReward(db: AnyDb, campaignId: string, audience: CampaignAudience) {
	const campaign = await requireCampaign(db, campaignId);
	return { campaign, reward: campaign.rewards[audience] };
}

export async function addVoucherCodes(db: AnyDb, campaignId: string, audience: CampaignAudience, text: string, batchExpiresOn: string | null) {
	const { campaign, reward } = await requireReward(db, campaignId, audience);
	if (reward.type !== "voucher") throw new CampaignError("This side's reward is a lucky draw — it doesn't use codes.");
	if (campaign.status === "ended") throw new CampaignError("This campaign has ended.");
	if (!text.trim()) throw new CampaignError("Paste some codes, or choose a CSV file.");
	const expiry = batchExpiresOn || null;
	if (expiry !== null && !isIsoDate(expiry)) throw new CampaignError("The expiry date isn't a real date.");
	const parsed = parseVoucherCodes(text);
	if (parsed.codes.length === 0) {
		throw new CampaignError(parsed.invalid ? "None of those lines look like codes (one code per line, no spaces)." : "No codes found.");
	}
	if (parsed.codes.length > CODES_PER_UPLOAD_MAX) throw new CampaignError(`Upload at most ${CODES_PER_UPLOAD_MAX.toLocaleString()} codes at a time.`);
	let added = 0;
	// Small chunks: D1 limits how many values one statement may bind.
	for (let i = 0; i < parsed.codes.length; i += 20) {
		const chunk = parsed.codes.slice(i, i + 20);
		const rows = (await db
			.insert(campaignVoucherCodes)
			.values(chunk.map((c) => ({ id: crypto.randomUUID(), rewardId: reward.id, code: c.code, expiresOn: c.expiresOn ?? expiry })))
			.onConflictDoNothing()
			.returning({ id: campaignVoucherCodes.id })) as { id: string }[];
		added += rows.length;
	}
	return {
		campaign: await requireCampaign(db, campaignId),
		added,
		skipped: parsed.duplicates + (parsed.codes.length - added),
		invalid: parsed.invalid,
	};
}

export type VoucherCodeRow = {
	id: string;
	code: string;
	expiresOn: string | null;
	state: "available" | "expired" | "reserved" | "given";
	givenTo: string | null;
};

export async function listVoucherCodes(db: AnyDb, campaignId: string, audience: CampaignAudience): Promise<VoucherCodeRow[]> {
	const { reward } = await requireReward(db, campaignId, audience);
	const today = todayInMalaysia();
	const rows = (await db
		.select({
			id: campaignVoucherCodes.id,
			code: campaignVoucherCodes.code,
			expiresOn: campaignVoucherCodes.expiresOn,
			claimStatus: campaignClaims.status,
			email: campaignClaims.userEmail,
		})
		.from(campaignVoucherCodes)
		.leftJoin(campaignClaims, eq(campaignClaims.id, campaignVoucherCodes.claimId))
		.where(eq(campaignVoucherCodes.rewardId, reward.id))
		.orderBy(asc(campaignVoucherCodes.createdAt), asc(campaignVoucherCodes.code))) as {
		id: string;
		code: string;
		expiresOn: string | null;
		claimStatus: string | null;
		email: string | null;
	}[];
	return rows.map((r) => ({
		id: r.id,
		code: r.code,
		expiresOn: r.expiresOn,
		state: r.claimStatus === "approved" ? "given" : r.claimStatus ? "reserved" : r.expiresOn && r.expiresOn < today ? "expired" : "available",
		givenTo: r.email ?? null,
	}));
}

/** Removes codes nobody holds — one (`codeId`) or every unused one ("unused"). */
export async function removeVoucherCodes(db: AnyDb, campaignId: string, audience: CampaignAudience, codeId: string) {
	const { reward } = await requireReward(db, campaignId, audience);
	await db
		.delete(campaignVoucherCodes)
		.where(
			and(
				eq(campaignVoucherCodes.rewardId, reward.id),
				isNull(campaignVoucherCodes.claimId),
				codeId === "unused" ? undefined : eq(campaignVoucherCodes.id, codeId),
			),
		);
	return requireCampaign(db, campaignId);
}

// ───────────────────────── Claims (superadmin) ─────────────────────────

export async function listClaims(db: AnyDb, campaignId: string): Promise<CampaignClaimRow[]> {
	const rows = (await db
		.select({
			claim: campaignClaims,
			rewardType: campaignRewards.type,
			code: campaignVoucherCodes.code,
			codeExpiresOn: campaignVoucherCodes.expiresOn,
			accountCreatedAt: user.createdAt,
		})
		.from(campaignClaims)
		.innerJoin(campaignRewards, eq(campaignRewards.id, campaignClaims.rewardId))
		.leftJoin(campaignVoucherCodes, eq(campaignVoucherCodes.id, campaignClaims.codeId))
		.leftJoin(user, eq(user.id, campaignClaims.userId))
		.where(eq(campaignClaims.campaignId, campaignId))
		.orderBy(desc(campaignClaims.createdAt))) as {
		claim: ClaimRow;
		rewardType: string;
		code: string | null;
		codeExpiresOn: string | null;
		accountCreatedAt: string | null;
	}[];

	const userIds = [...new Set(rows.map((r) => r.claim.userId).filter((id): id is string => !!id))];
	const [seekers, owned] = userIds.length
		? await Promise.all([
				db
					.select({ userId: jobseekerProfile.userId, resume: jobseekerProfile.resumeFileName })
					.from(jobseekerProfile)
					.where(inArray(jobseekerProfile.userId, userIds)) as Promise<{ userId: string; resume: string | null }[]>,
				// The companies each person registered, with the phone on their own member row.
				db
					.select({
						userId: member.userId,
						companyName: organization.displayName,
						phone: member.phoneNumber,
						ssm: organization.ssmVerificationStatus,
					})
					.from(member)
					.innerJoin(organization, eq(organization.id, member.organizationId))
					.where(and(inArray(member.userId, userIds), eq(member.accessLevel, "owner"))) as Promise<
					{ userId: string; companyName: string; phone: string | null; ssm: string | null }[]
				>,
			])
		: [[], []];

	const now = Date.now();
	return rows.map(({ claim, rewardType, code, codeExpiresOn, accountCreatedAt }) => {
		const checks: CampaignClaimRow["checks"] = [];
		let companyName: string | null = null;
		if (!claim.userId || !accountCreatedAt) {
			checks.push({ label: "deleted", ok: false });
		} else {
			const days = Math.floor((now - new Date(toIso(accountCreatedAt)).getTime()) / 86_400_000);
			checks.push({ label: `joined:${days}`, ok: days >= 3 });
			if (claim.audience === "jobseeker") {
				const seeker = seekers.find((s) => s.userId === claim.userId);
				checks.push(seeker?.resume ? { label: "resume", ok: true } : { label: "noResume", ok: false });
			} else {
				const own = owned.filter((e) => e.userId === claim.userId);
				const company = own.find((e) => e.phone && toMalaysianMobileE164(e.phone) === claim.phone) ?? own[0];
				companyName = company?.companyName ?? null;
				checks.push(company?.ssm === "verified" ? { label: "ssm", ok: true } : { label: "noSsm", ok: false });
			}
		}
		return {
			id: claim.id,
			audience: claim.audience as CampaignAudience,
			rewardType: rewardType as CampaignRewardType,
			status: claim.status as CampaignClaimStatus,
			userId: claim.userId,
			userName: claim.userName,
			userEmail: claim.userEmail,
			phone: claim.phone,
			accountCreatedAt: accountCreatedAt ? toIso(accountCreatedAt) : null,
			companyName,
			checks,
			code: code ?? null,
			codeExpiresOn: codeExpiresOn ?? null,
			rejectReason: claim.rejectReason,
			reviewedByEmail: claim.reviewedByEmail,
			reviewedAt: claim.reviewedAt,
			createdAt: toIso(claim.createdAt),
		};
	});
}

/** Rewards waiting for a superadmin, across every campaign — for the sidebar count. */
export async function pendingApprovalCount(db: AnyDb): Promise<number> {
	const [row] = (await db
		.select({ n: count() })
		.from(campaignClaims)
		.where(inArray(campaignClaims.status, ["pending", "selected"]))) as { n: number }[];
	return Number(row?.n ?? 0);
}

/** A fair random pick: `n` ids out of `ids`, by Fisher–Yates with crypto randomness. */
function pickRandom(ids: string[], n: number): string[] {
	const out = [...ids];
	for (let i = out.length - 1; i > 0; i--) {
		const buf = new Uint32Array(1);
		crypto.getRandomValues(buf);
		const j = buf[0]! % (i + 1);
		[out[i], out[j]] = [out[j]!, out[i]!];
	}
	return out.slice(0, n);
}

/** Picks up to `n` random draw entries for this reward and marks them. */
async function drawEntries(db: AnyDb, rewardId: string, n: number, status: "selected" | "won"): Promise<number> {
	if (n <= 0) return 0;
	const entries = (await db
		.select({ id: campaignClaims.id })
		.from(campaignClaims)
		.where(and(eq(campaignClaims.rewardId, rewardId), eq(campaignClaims.status, "entered")))) as { id: string }[];
	const picked = pickRandom(
		entries.map((e) => e.id),
		n,
	);
	if (picked.length) {
		await db
			.update(campaignClaims)
			.set({ status, updatedAt: sqliteNow() })
			.where(and(inArray(campaignClaims.id, picked), eq(campaignClaims.status, "entered")));
	}
	return picked.length;
}

export async function reviewClaims(
	db: AnyDb,
	campaignId: string,
	ids: string[],
	decision: "approve" | "reject",
	reason: string | null,
	reviewerEmail: string,
) {
	await requireCampaign(db, campaignId);
	if (ids.length === 0 || ids.length > 1000) throw new CampaignError("Choose who to review.");
	const cleanReason = (reason ?? "").trim().slice(0, REJECT_REASON_MAX);
	const rows = (await db
		.select({ claim: campaignClaims })
		.from(campaignClaims)
		.where(and(eq(campaignClaims.campaignId, campaignId), inArray(campaignClaims.id, ids)))) as { claim: ClaimRow }[];
	const reviewed = { reviewedByEmail: reviewerEmail, reviewedAt: nowIso(), updatedAt: sqliteNow() };
	const rejectedWinnersByReward = new Map<string, number>();
	const messages: RewardMessage[] = [];
	let updated = 0;
	let replaced = 0;

	for (const { claim } of rows) {
		if (claim.status === "pending") {
			if (decision === "approve") {
				const done = (await db
					.update(campaignClaims)
					.set({ status: "approved", rejectReason: null, ...reviewed })
					.where(and(eq(campaignClaims.id, claim.id), eq(campaignClaims.status, "pending")))
					.returning({ id: campaignClaims.id })) as { id: string }[];
				if (done.length) messages.push({ claim, type: "campaign_reward_ready" });
			} else {
				// The code goes back into stock.
				await db.batch([
					db.update(campaignVoucherCodes).set({ claimId: null }).where(eq(campaignVoucherCodes.claimId, claim.id)),
					db
						.update(campaignClaims)
						.set({ status: "rejected", codeId: null, rejectReason: cleanReason || null, ...reviewed })
						.where(eq(campaignClaims.id, claim.id)),
				]);
				messages.push({
					claim,
					type: cleanReason ? "campaign_reward_rejected_reason" : "campaign_reward_rejected",
					reason: cleanReason,
				});
			}
			updated++;
		} else if (claim.status === "selected") {
			if (decision === "approve") {
				await db.update(campaignClaims).set({ status: "won", rejectReason: null, ...reviewed }).where(eq(campaignClaims.id, claim.id));
			} else {
				await db
					.update(campaignClaims)
					.set({ status: "rejected", rejectReason: cleanReason || null, ...reviewed })
					.where(eq(campaignClaims.id, claim.id));
				rejectedWinnersByReward.set(claim.rewardId, (rejectedWinnersByReward.get(claim.rewardId) ?? 0) + 1);
			}
			updated++;
		}
	}
	// A rejected winner is replaced by another random entry, still waiting for approval.
	for (const [rewardId, n] of rejectedWinnersByReward) replaced += await drawEntries(db, rewardId, n, "selected");

	if (updated === 0) throw new CampaignError("Those have already been reviewed.", "CONFLICT");
	await sendRewardMessages(db, messages);
	return { campaign: await requireCampaign(db, campaignId), updated, replaced };
}

// The lucky draw, in two steps: "Pick winners" draws them at random (nobody
// is told yet — the superadmin can swap anyone with "Pick someone else"),
// then "Confirm & announce" makes them winners.

export async function pickWinners(db: AnyDb, campaignId: string, audience: CampaignAudience) {
	const { campaign, reward } = await requireReward(db, campaignId, audience);
	if (reward.type !== "draw") throw new CampaignError("This side's reward isn't a lucky draw.");
	if (campaign.phase !== "finished") throw new CampaignError("Winners can be picked once the campaign has ended.");
	if (reward.drawnAt) throw new CampaignError("Winners have already been picked.", "CONFLICT");
	// Claim the draw first, so two clicks can't both pick.
	const marked = (await db
		.update(campaignRewards)
		.set({ drawnAt: nowIso(), updatedAt: sqliteNow() })
		.where(and(eq(campaignRewards.id, reward.id), isNull(campaignRewards.drawnAt)))
		.returning({ id: campaignRewards.id })) as { id: string }[];
	if (marked.length === 0) throw new CampaignError("Winners have already been picked.", "CONFLICT");
	const picked = await drawEntries(db, reward.id, reward.winnerCount, "selected");
	if (picked === 0) {
		await db.update(campaignRewards).set({ drawnAt: null }).where(eq(campaignRewards.id, reward.id));
		throw new CampaignError("Nobody entered this draw, so there's no one to pick.");
	}
	return { campaign: await requireCampaign(db, campaignId), picked };
}

/** Swaps one picked winner for another random entry (before the announcement). */
export async function swapWinner(db: AnyDb, campaignId: string, claimId: string) {
	await requireCampaign(db, campaignId);
	const done = (await db
		.update(campaignClaims)
		.set({ status: "not_selected", updatedAt: sqliteNow() })
		.where(and(eq(campaignClaims.id, claimId), eq(campaignClaims.campaignId, campaignId), eq(campaignClaims.status, "selected")))
		.returning({ rewardId: campaignClaims.rewardId })) as { rewardId: string }[];
	if (done.length === 0) throw new CampaignError("That person isn't a picked winner any more.", "CONFLICT");
	const replaced = (await drawEntries(db, done[0]!.rewardId, 1, "selected")) === 1;
	return { campaign: await requireCampaign(db, campaignId), replaced };
}

export async function announceResults(db: AnyDb, campaignId: string, audience: CampaignAudience, reviewerEmail: string) {
	const { reward } = await requireReward(db, campaignId, audience);
	if (reward.type !== "draw") throw new CampaignError("This side's reward isn't a lucky draw.");
	if (!reward.drawnAt) throw new CampaignError("Pick the winners first.");
	const marked = (await db
		.update(campaignRewards)
		.set({ announcedAt: nowIso(), updatedAt: sqliteNow() })
		.where(and(eq(campaignRewards.id, reward.id), isNull(campaignRewards.announcedAt)))
		.returning({ id: campaignRewards.id })) as { id: string }[];
	if (marked.length === 0) throw new CampaignError("The results have already been announced.", "CONFLICT");
	await db.batch([
		db
			.update(campaignClaims)
			.set({ status: "won", reviewedByEmail: reviewerEmail, reviewedAt: nowIso(), updatedAt: sqliteNow() })
			.where(and(eq(campaignClaims.rewardId, reward.id), eq(campaignClaims.status, "selected"))),
		db
			.update(campaignClaims)
			.set({ status: "not_selected", updatedAt: sqliteNow() })
			.where(and(eq(campaignClaims.rewardId, reward.id), eq(campaignClaims.status, "entered"))),
	]);
	// Everyone in the draw hears how it went.
	const everyone = (await db
		.select()
		.from(campaignClaims)
		.where(and(eq(campaignClaims.rewardId, reward.id), inArray(campaignClaims.status, ["won", "not_selected", "rejected"])))) as ClaimRow[];
	await sendRewardMessages(
		db,
		everyone.map((c) =>
			c.status === "won"
				? { claim: c, type: "campaign_draw_won" as const }
				: c.status === "rejected"
					? {
							claim: c,
							type: c.rejectReason ? ("campaign_draw_ineligible_reason" as const) : ("campaign_draw_ineligible" as const),
							reason: c.rejectReason ?? "",
						}
					: { claim: c, type: "campaign_draw_lost" as const },
		),
	);
	return { campaign: await requireCampaign(db, campaignId) };
}

type RewardMessage = {
	claim: ClaimRow;
	type:
		| "campaign_reward_ready"
		| "campaign_reward_rejected"
		| "campaign_reward_rejected_reason"
		| "campaign_draw_won"
		| "campaign_draw_ineligible"
		| "campaign_draw_ineligible_reason"
		| "campaign_draw_lost";
	reason?: string;
};

/** The redesign's campaign messages, to the bell on the side the claim was made on. */
async function sendRewardMessages(db: AnyDb, messages: RewardMessage[]) {
	if (messages.length === 0) return;
	const rewardIds = [...new Set(messages.map((m) => m.claim.rewardId))];
	const titles = new Map(
		(
			(await db
				.select({ id: campaignRewards.id, title: campaignRewards.title })
				.from(campaignRewards)
				.where(inArray(campaignRewards.id, rewardIds))) as { id: string; title: string }[]
		).map((r) => [r.id, r.title]),
	);
	for (const m of messages) {
		const audience = m.claim.audience as CampaignAudience;
		await notify(db, [m.claim.userId], audience, {
			type: m.type,
			params: { reward: titles.get(m.claim.rewardId) ?? "", ...(m.reason ? { reason: m.reason } : {}) },
			link: `/${audience}/rewards`,
		});
	}
}

function csvCell(value: string | null | undefined) {
	const v = value ?? "";
	// Leading = + - @ would run as a formula in a spreadsheet.
	const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
	return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export async function claimsCsv(db: AnyDb, campaignId: string): Promise<{ filename: string; csv: string }> {
	const campaign = await requireCampaign(db, campaignId);
	const rows = await listClaims(db, campaignId);
	const header = [
		"Side",
		"Name",
		"Email",
		"Phone",
		"Company",
		"Reward",
		"Status",
		"Voucher code",
		"Code expires",
		"Claimed (MYT)",
		"Reviewed by",
		"Reviewed (MYT)",
		"Reason",
	];
	const lines = rows.map((r) =>
		[
			SIDE_LABEL[r.audience],
			r.userName,
			r.userEmail,
			r.phone,
			r.companyName,
			campaign.rewards[r.audience].title,
			CLAIM_STATUS_LABEL[r.status],
			r.code,
			r.codeExpiresOn,
			formatMytDateTime(r.createdAt),
			r.reviewedByEmail,
			r.reviewedAt ? formatMytDateTime(r.reviewedAt) : "",
			r.rejectReason,
		]
			.map(csvCell)
			.join(","),
	);
	const slug =
		campaign.name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "") || "campaign";
	return { filename: `${slug}-claims.csv`, csv: `﻿${[header.join(","), ...lines].join("\r\n")}\r\n` };
}

// ───────────────────────── The person's side ─────────────────────────

type RunningReward = { campaign: CampaignRow; reward: RewardRow };

/** Is there an unexpired code nobody holds yet? */
async function hasCodeInStock(db: AnyDb, rewardId: string): Promise<boolean> {
	const [code] = (await db
		.select({ id: campaignVoucherCodes.id })
		.from(campaignVoucherCodes)
		.where(
			and(
				eq(campaignVoucherCodes.rewardId, rewardId),
				isNull(campaignVoucherCodes.claimId),
				or(isNull(campaignVoucherCodes.expiresOn), sql`${campaignVoucherCodes.expiresOn} >= ${todayInMalaysia()}`),
			),
		)
		.limit(1)) as { id: string }[];
	return !!code;
}

/** The campaign running for this side right now, if any. */
async function runningRewardFor(db: AnyDb, audience: CampaignAudience): Promise<RunningReward | null> {
	const now = nowIso();
	const [row] = (await db
		.select({ campaign: campaigns, reward: campaignRewards })
		.from(campaigns)
		.innerJoin(campaignRewards, eq(campaignRewards.campaignId, campaigns.id))
		.where(
			and(
				eq(campaigns.status, "live"),
				eq(campaigns.trigger, "phone_verified"),
				or(isNull(campaigns.startsAt), lte(campaigns.startsAt, now)),
				or(isNull(campaigns.endsAt), gt(campaigns.endsAt, now)),
				eq(campaignRewards.audience, audience),
				eq(campaignRewards.enabled, true),
			),
		)
		.orderBy(asc(campaigns.createdAt))
		.limit(1)) as RunningReward[];
	return row ?? null;
}

/**
 * Who qualifies on this side: a jobseeker, or the owner of a company they
 * registered — whose number on that profile is the account's verified phone.
 * Platform admins and sample accounts never do.
 */
async function qualifyingPerson(db: AnyDb, userId: string, audience: CampaignAudience) {
	if (userId.startsWith(SAMPLE_ID_PREFIX)) return null;
	const [account] = (await db
		.select({ email: user.email, name: user.name, role: user.role, phone: user.phoneNumber, verified: user.phoneVerified })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1)) as { email: string; name: string; role: string | null; phone: string; verified: boolean }[];
	if (!account || account.role === "admin" || !account.verified || !account.phone) return null;
	const verifiedPhone = toMalaysianMobileE164(account.phone);
	if (!verifiedPhone) return null;
	let phones: (string | null)[] = [];
	let name: string | null = account.name || null;
	if (audience === "employer") {
		// Owners only (never teammates), of a company they registered themselves.
		const rows = (await db
			.select({ phone: member.phoneNumber, name: member.name })
			.from(member)
			.innerJoin(organization, eq(organization.id, member.organizationId))
			.where(
				and(
					eq(member.userId, userId),
					eq(member.accessLevel, "owner"),
					eq(member.status, "active"),
					eq(organization.createdByUserId, userId),
				),
			)) as { phone: string | null; name: string | null }[];
		if (rows.length === 0) return null;
		phones = rows.map((r) => r.phone);
		name = rows[0]?.name || name;
	} else {
		const [profile] = (await db
			.select({ phone: jobseekerProfile.mobileNumber, fullName: jobseekerProfile.fullName })
			.from(jobseekerProfile)
			.where(eq(jobseekerProfile.userId, userId))
			.limit(1)) as { phone: string | null; fullName: string }[];
		if (!profile) return null;
		phones = [profile.phone];
		name = profile.fullName || name;
	}
	const matches = phones.some((p) => p && toMalaysianMobileE164(p) === verifiedPhone);
	return matches ? { email: account.email, name, phone: verifiedPhone } : null;
}

/**
 * Gives this person the running campaign's reward for their side, if they
 * qualify and haven't had one from it (on either side, or on this phone
 * number). Safe to call as often as you like — it only ever creates one.
 */
export async function ensureCampaignClaim(db: AnyDb, userId: string, audience: CampaignAudience): Promise<void> {
	const running = await runningRewardFor(db, audience);
	if (!running) return;
	const { campaign, reward } = running;
	const person = await qualifyingPerson(db, userId, audience);
	if (!person) return;
	const [taken] = (await db
		.select({ id: campaignClaims.id })
		.from(campaignClaims)
		.where(and(eq(campaignClaims.campaignId, campaign.id), or(eq(campaignClaims.userId, userId), eq(campaignClaims.phone, person.phone))))
		.limit(1)) as { id: string }[];
	if (taken) return;

	const claimId = crypto.randomUUID();
	const status: CampaignClaimStatus = reward.type === "draw" ? "entered" : campaign.needsApproval ? "pending" : "approved";
	const base = {
		id: claimId,
		campaignId: campaign.id,
		rewardId: reward.id,
		audience,
		userId,
		phone: person.phone,
		userEmail: person.email,
		userName: person.name,
		status,
	};
	try {
		if (reward.type === "draw") {
			await db.insert(campaignClaims).values(base);
			return;
		}
		// Soonest-expiring codes first, so fewer go to waste. A few tries in
		// case another request takes the same code at the same moment.
		for (let attempt = 0; attempt < 3; attempt++) {
			const [code] = (await db
				.select({ id: campaignVoucherCodes.id })
				.from(campaignVoucherCodes)
				.where(
					and(
						eq(campaignVoucherCodes.rewardId, reward.id),
						isNull(campaignVoucherCodes.claimId),
						or(isNull(campaignVoucherCodes.expiresOn), sql`${campaignVoucherCodes.expiresOn} >= ${todayInMalaysia()}`),
					),
				)
				.orderBy(sql`${campaignVoucherCodes.expiresOn} is null`, asc(campaignVoucherCodes.expiresOn), asc(campaignVoucherCodes.createdAt))
				.limit(1)) as { id: string }[];
			if (!code) return; // Out of stock: nothing to give (yet).
			await db.insert(campaignClaims).values({ ...base, codeId: code.id });
			const held = (await db
				.update(campaignVoucherCodes)
				.set({ claimId })
				.where(and(eq(campaignVoucherCodes.id, code.id), isNull(campaignVoucherCodes.claimId)))
				.returning({ id: campaignVoucherCodes.id })) as { id: string }[];
			if (held.length === 1) return;
			// Someone else got that code first — undo and try the next one.
			await db.delete(campaignClaims).where(eq(campaignClaims.id, claimId));
		}
	} catch (err) {
		// Another request got there first (the unique indexes) — that's fine.
		if (!/UNIQUE constraint failed/i.test(String((err as Error)?.message ?? err))) console.error("Failed to create a campaign claim", err);
	}
}

type ClaimWithReward = {
	claim: ClaimRow;
	reward: RewardRow;
	campaign: CampaignRow;
	code: string | null;
	codeExpiresOn: string | null;
};

function userState(claim: ClaimRow, reward: RewardRow): UserRewardState {
	if (reward.type === "voucher") {
		return claim.status === "approved" ? "ready" : claim.status === "rejected" ? "not_eligible" : "reviewing";
	}
	// Nothing about a draw shows until the results are announced.
	if (!reward.announcedAt) return "in_draw";
	return claim.status === "won" ? "won" : claim.status === "rejected" ? "not_eligible" : "not_won";
}

function toUserReward({ claim, reward, campaign, code, codeExpiresOn }: ClaimWithReward): UserReward {
	const state = userState(claim, reward);
	const endsAt = asDate(campaign.endsAt);
	return {
		id: claim.id,
		campaignName: campaign.name,
		audience: claim.audience as CampaignAudience,
		type: reward.type as CampaignRewardType,
		title: reward.title,
		details: reward.details,
		state,
		code: state === "ready" ? code : null,
		codeExpiresOn: state === "ready" ? codeExpiresOn : null,
		rejectReason: state === "not_eligible" ? claim.rejectReason : null,
		endsOn: endsAt ? mytLastDay(endsAt) : null,
		terms: campaign.terms,
		createdAt: toIso(claim.createdAt),
	};
}

async function userClaims(db: AnyDb, userId: string, audience: CampaignAudience): Promise<ClaimWithReward[]> {
	return (await db
		.select({
			claim: campaignClaims,
			reward: campaignRewards,
			campaign: campaigns,
			code: campaignVoucherCodes.code,
			codeExpiresOn: campaignVoucherCodes.expiresOn,
		})
		.from(campaignClaims)
		.innerJoin(campaignRewards, eq(campaignRewards.id, campaignClaims.rewardId))
		.innerJoin(campaigns, eq(campaigns.id, campaignClaims.campaignId))
		.leftJoin(campaignVoucherCodes, eq(campaignVoucherCodes.id, campaignClaims.codeId))
		.where(and(eq(campaignClaims.userId, userId), eq(campaignClaims.audience, audience)))
		.orderBy(desc(campaignClaims.createdAt))) as ClaimWithReward[];
}

export async function listUserRewards(db: AnyDb, userId: string, audience: CampaignAudience): Promise<UserReward[]> {
	await ensureCampaignClaim(db, userId, audience);
	return (await userClaims(db, userId, audience)).map(toUserReward);
}

/** May this person verify a phone on this side? Employers: owners of a company they registered; jobseekers: with a profile. */
async function mayVerifyOn(db: AnyDb, userId: string, audience: CampaignAudience): Promise<boolean> {
	if (audience === "employer") {
		const [row] = (await db
			.select({ id: member.id })
			.from(member)
			.innerJoin(organization, eq(organization.id, member.organizationId))
			.where(and(eq(member.userId, userId), eq(member.accessLevel, "owner"), eq(organization.createdByUserId, userId)))
			.limit(1)) as { id: string }[];
		return !!row;
	}
	const [profile] = (await db
		.select({ id: jobseekerProfile.id })
		.from(jobseekerProfile)
		.where(eq(jobseekerProfile.userId, userId))
		.limit(1)) as { id: string }[];
	return !!profile;
}

/**
 * Everything the dashboard needs about rewards and phone verification: the
 * "Verify your phone number" bar (and the reward it offers — type and title;
 * the web words the line), whether to show "My Rewards", and an earned reward
 * not yet seen (the popup).
 */
export async function getRewardHints(db: AnyDb, userId: string, audience: CampaignAudience) {
	const [account] = (await db
		.select({ role: user.role, verified: user.phoneVerified, dismissedAt: user.phoneBannerDismissedAt })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1)) as { role: string | null; verified: boolean; dismissedAt: string | null }[];
	const phoneVerified = Boolean(account?.verified);
	if (phoneVerified) await ensureCampaignClaim(db, userId, audience);
	const claims = await userClaims(db, userId, audience);
	const mayVerify = !phoneVerified && account?.role !== "admin" && !userId.startsWith(SAMPLE_ID_PREFIX) && (await mayVerifyOn(db, userId, audience));
	let verifyOffer: { type: CampaignRewardType; title: string } | null = null;
	if (mayVerify) {
		const running = await runningRewardFor(db, audience);
		if (running?.reward.title && !claims.some((c) => c.campaign.id === running.campaign.id)) {
			if (running.reward.type === "draw" || (await hasCodeInStock(db, running.reward.id))) {
				verifyOffer = { type: running.reward.type as CampaignRewardType, title: running.reward.title };
			}
		}
	}
	// The popup celebrates something earned — never a "not selected" or "not eligible" result.
	const rewards = claims.map(toUserReward);
	const unseen = rewards.find((r, i) => !claims[i]!.claim.seenAt && r.state !== "not_won" && r.state !== "not_eligible");
	return {
		// Closed bars stay closed — unless a reward is on offer, the bigger reason to verify.
		showVerifyBar: mayVerify && (!account?.dismissedAt || !!verifyOffer),
		verifyOffer,
		hasRewards: claims.length > 0,
		popup: unseen ?? null,
	};
}

/** The verify bar was closed — remembered on the account. */
export async function dismissVerifyBar(db: AnyDb, userId: string) {
	await db.update(user).set({ phoneBannerDismissedAt: nowIso() }).where(eq(user.id, userId));
}

export async function markRewardSeen(db: AnyDb, userId: string, claimId: string): Promise<void> {
	await db
		.update(campaignClaims)
		.set({ seenAt: nowIso() })
		.where(and(eq(campaignClaims.id, claimId), eq(campaignClaims.userId, userId), isNull(campaignClaims.seenAt)));
}
