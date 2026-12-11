import { jobseekerProfile, user } from "@jobgiga-app/db/schema/auth";
import { BLAST_AUDIENCE, BLAST_STATUS, BLAST_TYPE, pushNotificationBlasts } from "@jobgiga-app/db/schema/push-notification-blasts";
import { userPushTokens } from "@jobgiga-app/db/schema/user-push-tokens";
import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure, protectedProcedure } from "../index";
import { sendBlast } from "../lib/push/blasts";
import { toIso } from "../shared/application-status";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's pushNotification router: the mobile app registers its device here,
// under v1's names.
export const pushNotificationRouter = {
	registerToken: protectedProcedure
		.input(z.object({ token: z.string().min(1).max(4096), deviceId: z.string().min(1).max(200), platform: z.enum(["android", "ios"]) }))
		.handler(async ({ context, input }) => {
			const userId = context.session.user.id;
			await (context.db as AnyDb)
				.insert(userPushTokens)
				.values({ userId, ...input })
				.onConflictDoUpdate({
					target: [userPushTokens.userId, userPushTokens.deviceId],
					set: { token: input.token, platform: input.platform },
				});
			return { success: true };
		}),

	unregisterToken: protectedProcedure.input(z.object({ deviceId: z.string().min(1).max(200) })).handler(async ({ context, input }) => {
		await (context.db as AnyDb)
			.delete(userPushTokens)
			.where(and(eq(userPushTokens.userId, context.session.user.id), eq(userPushTokens.deviceId, input.deviceId)));
		return { success: true };
	}),
};

const blastFields = z.object({
	title: z.string().trim().min(1).max(200),
	body: z.string().trim().min(1).max(500),
	type: z.enum([BLAST_TYPE.DEFAULT, BLAST_TYPE.ANNOUNCEMENT, BLAST_TYPE.PROMO, BLAST_TYPE.REMINDER]).default(BLAST_TYPE.DEFAULT),
	deepLink: z.string().trim().max(300).optional(),
	targetAudience: z.enum([
		BLAST_AUDIENCE.JOBSEEKERS,
		BLAST_AUDIENCE.SPECIFIC_USERS,
		BLAST_AUDIENCE.NO_RESUME,
		BLAST_AUDIENCE.INCOMPLETE_PROFILE,
	]),
	specificUserIds: z.array(z.string()).max(500).optional(),
});

function blastValues(input: z.infer<typeof blastFields>, createdBy: string) {
	if (input.targetAudience === BLAST_AUDIENCE.SPECIFIC_USERS && !input.specificUserIds?.length) {
		throw new ORPCError("BAD_REQUEST", { message: "Choose who to send it to." });
	}
	return {
		id: crypto.randomUUID(),
		title: input.title,
		body: input.body,
		type: input.type,
		deepLink: input.deepLink || null,
		targetAudience: input.targetAudience,
		specificUserIds: input.targetAudience === BLAST_AUDIENCE.SPECIFIC_USERS ? JSON.stringify(input.specificUserIds) : null,
		createdBy,
	};
}

// v1's admin blast calls (packages/api/src/routers/admin.ts), under v1's
// names. Added to adminRouter.
export const adminPushProcedures = {
	listBlastNotifications: adminProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const [rows, [devices]] = await Promise.all([
			db
				.select({ blast: pushNotificationBlasts, createdByName: user.name, createdByEmail: user.email })
				.from(pushNotificationBlasts)
				.leftJoin(user, eq(user.id, pushNotificationBlasts.createdBy))
				.orderBy(desc(pushNotificationBlasts.createdAt))
				.limit(200) as Promise<AnyDb[]>,
			db.select({ n: sql<number>`count(distinct ${userPushTokens.userId})` }).from(userPushTokens),
		]);
		return {
			/** Is Firebase set up on this server? */
			ready: !!context.firebaseServiceAccount,
			/** People with the app's notifications on. */
			reachable: Number(devices?.n ?? 0),
			blasts: rows.map(({ blast, createdByName, createdByEmail }) => ({
				id: blast.id as string,
				title: blast.title as string,
				body: blast.body as string,
				type: blast.type as string,
				deepLink: (blast.deepLink as string | null) ?? null,
				targetAudience: blast.targetAudience as string,
				status: blast.status as string,
				scheduledAt: (blast.scheduledAt as string | null) ?? null,
				sentAt: (blast.sentAt as string | null) ?? null,
				recipientCount: (blast.recipientCount as number | null) ?? null,
				successCount: (blast.successCount as number | null) ?? null,
				createdAt: toIso(blast.createdAt),
				createdBy: ((createdByName as string | null) || (createdByEmail as string | null)) ?? "",
			})),
		};
	}),

	sendBlastNotification: adminProcedure.input(blastFields).handler(async ({ context, input }) => {
		if (!context.firebaseServiceAccount) {
			throw new ORPCError("BAD_REQUEST", { message: "Push notifications aren't set up yet: the server needs FIREBASE_SERVICE_ACCOUNT_JSON." });
		}
		const db = context.db as AnyDb;
		const values = { ...blastValues(input, context.session.user.id), status: BLAST_STATUS.SENDING };
		const [blast] = await db.insert(pushNotificationBlasts).values(values).returning();
		try {
			const result = await sendBlast(db, context.firebaseServiceAccount, blast);
			context.audit.set({ resourceId: blast.id, newValues: { title: input.title, targetAudience: input.targetAudience, ...result } });
			return { ok: true, ...result };
		} catch (err) {
			console.error("[push] blast failed", blast.id, err);
			throw new ORPCError("BAD_REQUEST", { message: "The push notification couldn't be sent. Check the Firebase settings." });
		}
	}),

	scheduleBlastNotification: adminProcedure
		.input(blastFields.extend({ scheduledAt: z.string().datetime({ offset: true }) }))
		.handler(async ({ context, input }) => {
			const at = new Date(input.scheduledAt);
			if (at.getTime() <= Date.now()) throw new ORPCError("BAD_REQUEST", { message: "Choose a time in the future." });
			const values = { ...blastValues(input, context.session.user.id), status: BLAST_STATUS.PENDING, scheduledAt: at.toISOString() };
			await (context.db as AnyDb).insert(pushNotificationBlasts).values(values);
			context.audit.set({ resourceId: values.id, newValues: { title: input.title, targetAudience: input.targetAudience, scheduledAt: values.scheduledAt } });
			return { ok: true, blastId: values.id };
		}),

	cancelScheduledBlast: adminProcedure.input(z.object({ blastId: z.string().min(1) })).handler(async ({ context, input }) => {
		const updated = await (context.db as AnyDb)
			.update(pushNotificationBlasts)
			.set({ status: BLAST_STATUS.CANCELLED })
			.where(and(eq(pushNotificationBlasts.id, input.blastId), eq(pushNotificationBlasts.status, BLAST_STATUS.PENDING)))
			.returning({ id: pushNotificationBlasts.id });
		if (updated.length === 0) throw new ORPCError("BAD_REQUEST", { message: "Only one that's still waiting can be cancelled." });
		return { ok: true };
	}),

	deleteBlastNotification: adminProcedure.input(z.object({ blastId: z.string().min(1) })).handler(async ({ context, input }) => {
		const [deleted] = await (context.db as AnyDb)
			.delete(pushNotificationBlasts)
			.where(eq(pushNotificationBlasts.id, input.blastId))
			.returning({ title: pushNotificationBlasts.title, status: pushNotificationBlasts.status });
		if (!deleted) throw new ORPCError("NOT_FOUND", { message: "Not found." });
		context.audit.set({ oldValues: deleted });
		return { ok: true };
	}),

	/** People to send one to: jobseekers with the app's notifications on. */
	searchJobseekersForBlast: adminProcedure.input(z.object({ search: z.string().trim().min(1).max(40) })).handler(async ({ context, input }) => {
		const term = `%${input.search}%`;
		const rows = (await (context.db as AnyDb)
			.select({
				id: user.id,
				email: user.email,
				accountName: user.name,
				fullName: jobseekerProfile.fullName,
				hasApp: sql<number>`exists (select 1 from ${userPushTokens} where ${userPushTokens.userId} = ${user.id})`,
			})
			.from(jobseekerProfile)
			.innerJoin(user, eq(user.id, jobseekerProfile.userId))
			.where(
				and(
					sql`${user.deletedAt} is null`,
					or(sql`${jobseekerProfile.fullName} like ${term}`, sql`${user.name} like ${term}`, sql`${user.email} like ${term}`),
				),
			)
			.orderBy(asc(jobseekerProfile.fullName))
			.limit(10)) as AnyDb[];
		return rows.map((r) => ({
			id: r.id as string,
			name: ((r.fullName as string | null) || (r.accountName as string | null) || "") as string,
			email: r.email as string,
			hasApp: !!r.hasApp,
		}));
	}),
};
