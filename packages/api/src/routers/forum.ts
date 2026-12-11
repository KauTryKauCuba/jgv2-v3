import { user } from "@jobgiga-app/db/schema/auth";
import { hrgigaForumCheckins } from "@jobgiga-app/db/schema/forum";
import { ORPCError } from "@orpc/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure } from "../index";
import { toIso } from "../shared/application-status";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

/** The pass's code from whatever the QR says: v1's link (?code=…) or the bare code. */
function forumCode(raw: string): string | null {
	const value = raw.trim();
	const fromLink = /[?&]code=([^&#\s]+)/i.exec(value)?.[1];
	const code = (fromLink ?? value).trim().toUpperCase();
	return /^[A-Z0-9]{8,24}$/.test(code) ? code : null;
}

const toCheckin = (row: AnyDb) => ({
	id: row.checkin.id as number,
	code: row.checkin.publicCode as string,
	checkedInAt: toIso(row.checkin.checkedInAt),
	checkedInBy: ((row.adminName as string | null) || (row.adminEmail as string | null)) ?? null,
	notes: (row.checkin.notes as string | null) ?? null,
});

const checkins = (db: AnyDb) =>
	db
		.select({ checkin: hrgigaForumCheckins, adminName: user.name, adminEmail: user.email })
		.from(hrgigaForumCheckins)
		.leftJoin(user, eq(user.id, hrgigaForumCheckins.checkedInByUserId));

// The HRGiga Forum's door (v1's admin/hrgiga-forum-qr page). The passes come
// from outside JobGiga, so any well-formed code is let in once. v1 keeps the
// scans in the browser doing the scanning; here everyone at the door shares
// one list.
export const forumRouter = {
	list: adminProcedure.handler(async ({ context }) => {
		const rows = (await checkins(context.db).orderBy(desc(hrgigaForumCheckins.id)).limit(2000)) as AnyDb[];
		return rows.map(toCheckin);
	}),

	scan: adminProcedure.input(z.object({ value: z.string().min(1).max(500) })).handler(async ({ context, input }) => {
		const db = context.db as AnyDb;
		const code = forumCode(input.value);
		if (!code) return { kind: "invalid" as const };
		const inserted = await db
			.insert(hrgigaForumCheckins)
			.values({
				publicCode: code,
				checkedInAt: new Date().toISOString(),
				checkedInByUserId: context.session.user.id,
				notes: input.value.trim().toUpperCase() === code ? null : input.value.trim(),
			})
			.onConflictDoNothing()
			.returning({ id: hrgigaForumCheckins.id });
		const [row] = (await checkins(db).where(eq(hrgigaForumCheckins.publicCode, code)).limit(1)) as AnyDb[];
		return { kind: inserted[0] ? ("checked-in" as const) : ("already" as const), checkin: toCheckin(row) };
	}),

	/** Undo one check-in. */
	remove: adminProcedure.input(z.object({ id: z.number().int() })).handler(async ({ context, input }) => {
		const removed = await (context.db as AnyDb)
			.delete(hrgigaForumCheckins)
			.where(eq(hrgigaForumCheckins.id, input.id))
			.returning({ code: hrgigaForumCheckins.publicCode });
		if (!removed[0]) throw new ORPCError("NOT_FOUND", { message: "Not found." });
		return { ok: true };
	}),

	/** Start over. */
	clear: adminProcedure.handler(async ({ context }) => {
		const rows = await (context.db as AnyDb).delete(hrgigaForumCheckins).returning({ code: hrgigaForumCheckins.publicCode });
		context.audit.set({ oldValues: { checkins: rows.length } });
		return { cleared: rows.length as number };
	}),
};
