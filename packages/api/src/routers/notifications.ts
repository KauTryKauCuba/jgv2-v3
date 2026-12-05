import { notifications } from "@jobgiga-app/db/schema/notifications";
import { ORPCError } from "@orpc/server";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { inChunks } from "../lib/jobs/queries";
import { isNotificationType } from "../shared/notifications";
import { toIso } from "../shared/application-status";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// The redesign's /api/notifications on v1's notifications table: the bell's
// latest messages for the side of the app the person is on, and "mark read".
const LIST_LIMIT = 30;
// The full Notifications page (v1's notification page) loads more at once.
const PAGE_LIMIT = 200;
const audience = z.enum(["employer", "jobseeker"]);
const sqliteNow = () => new Date().toISOString().replace("T", " ").slice(0, 19);

export const notificationsRouter = {
	list: protectedProcedure.input(z.object({ audience, all: z.boolean().optional() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const scope = and(
			eq(notifications.userId, context.session.user.id),
			eq(notifications.audience, input.audience),
			eq(notifications.isArchived, false),
		);
		const [rows, [unread]] = await Promise.all([
			db
				.select({
					id: notifications.id,
					type: notifications.type,
					title: notifications.title,
					message: notifications.message,
					params: notifications.params,
					link: notifications.link,
					isRead: notifications.isRead,
					createdAt: notifications.createdAt,
				})
				.from(notifications)
				.where(scope)
				// rowid breaks ties between messages made in the same second.
				.orderBy(desc(notifications.createdAt), desc(sql`rowid`))
				.limit(input.all ? PAGE_LIMIT : LIST_LIMIT) as Promise<AnyDb[]>,
			db
				.select({ n: count() })
				.from(notifications)
				.where(and(scope, eq(notifications.isRead, false))) as Promise<{ n: number }[]>,
		]);
		return {
			items: rows.map((r) => ({
				id: r.id as string,
				// Types this build doesn't know show their stored English text.
				type: isNotificationType(r.type) ? (r.type as string) : null,
				title: r.title as string,
				message: r.message as string,
				params: (r.params ?? {}) as Record<string, string | number>,
				link: (r.link as string | null) ?? null,
				isRead: !!r.isRead,
				createdAt: toIso(r.createdAt),
			})),
			unreadCount: unread?.n ?? 0,
		};
	}),

	// `ids` for specific ones, or `all: true`.
	markRead: protectedProcedure
		.input(z.object({ audience, ids: z.array(z.string().min(1)).max(100).optional(), all: z.boolean().optional() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const scope = and(
				eq(notifications.userId, context.session.user.id),
				eq(notifications.audience, input.audience),
				eq(notifications.isRead, false),
			);
			const set = { isRead: true, readAt: sqliteNow() };
			if (input.all) {
				await db.update(notifications).set(set).where(scope);
			} else if (input.ids?.length) {
				await inChunks(input.ids, async (chunk) => {
					await db.update(notifications).set(set).where(and(scope, inArray(notifications.id, chunk)));
					return [];
				});
			} else {
				throw new ORPCError("BAD_REQUEST", { message: "Pass `ids` or `all: true`." });
			}
			return { ok: true as const };
		}),

	// v1's notification.archive: dismissed ones leave the bell and the page
	// (notifications.is_archived), they aren't deleted.
	archive: protectedProcedure
		.input(z.object({ audience, ids: z.array(z.string().min(1)).min(1).max(100) }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			await inChunks(input.ids, async (chunk) => {
				await db
					.update(notifications)
					.set({ isArchived: true, isRead: true, readAt: sqliteNow() })
					.where(
						and(
							eq(notifications.userId, context.session.user.id),
							eq(notifications.audience, input.audience),
							inArray(notifications.id, chunk),
						),
					);
				return [];
			});
			return { ok: true as const };
		}),
};
