import { jobseekerProfile, member, organization, user } from "@jobgiga-app/db/schema/auth";
import { chatMessage, conversation, conversationParticipant } from "@jobgiga-app/db/schema/chat";
import { application, job } from "@jobgiga-app/db/schema/jobs";
import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { loadEmployerAccess } from "../lib/employer/dashboard";
import { canManageApplication, canViewJob } from "../lib/employer/scope";
import { liveJobWhere } from "../lib/jobs/public-postings";
import { notify } from "../lib/notifications/notify";
import { talentPool } from "../lib/superadmin/match-map";
import { extensionForMime, fileUrl } from "../lib/uploads";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's chat (apps/server/src/chat.ts + /api/chat/* routes, hr-manager/chat,
// job-seeker/chat) on v1's tables, with the user's choices:
// - employers start a chat (from an applicant or Search talent) with one
//   jobseeker; the jobseeker replies. One conversation per team member +
//   jobseeker + company, reused when started again. Teammates don't see
//   each other's chats (v1);
// - the pages check for new messages every few seconds instead of v1's
//   WebSockets, so it works the same on Cloudflare and Bun;
// - text, images and documents (no video), stored under chat/<id>/ and
//   readable only by the two people (see lib/storage/file-access.ts);
// - an unread badge, and one bell notification per run of unread messages
//   (v1 sent push + email; v3 is in-app only).
// v1's "delete" (employer) hides the chat from the jobseeker; archive is
// per person.

type Side = "employer" | "jobseeker";
const sideInput = z.enum(["employer", "jobseeker"]);

const MAX_TEXT = 4000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const FILE_TYPES = [
	"application/pdf",
	"application/msword",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
const PAGE = 100;

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}
function notFound(): never {
	throw new ORPCError("NOT_FOUND", { message: "Not found." });
}
const nowText = () => new Date().toISOString().replace("T", " ").slice(0, 19);

/** Which conversations this person sees on this side: their company's (employer), or not hidden (jobseeker). */
async function sideScope(context: { db: unknown; session: { user: { id: string } }; activeOrganizationId?: string | null }, side: Side) {
	const db = context.db as AnyDb;
	const userId = context.session.user.id;
	if (side === "employer") {
		const access = await loadEmployerAccess(db, userId, context.activeOrganizationId);
		if (!access) notFound();
		return { db, userId, access, where: eq(conversation.organizationId, access.organizationId) };
	}
	return { db, userId, access: null, where: eq(conversation.jobseekerHidden, false) };
}

/** My seat in a conversation on this side, or NOT_FOUND. */
async function loadSeat(
	context: { db: unknown; session: { user: { id: string } }; activeOrganizationId?: string | null },
	side: Side,
	conversationId: number,
) {
	const scope = await sideScope(context, side);
	const [row] = (await scope.db
		.select({
			seatId: conversationParticipant.id,
			lastRead: conversationParticipant.lastReadMessageId,
			archived: conversationParticipant.isArchived,
			id: conversation.id,
			organizationId: conversation.organizationId,
			jobTitle: conversation.jobTitle,
			applicationId: conversation.applicationId,
			hidden: conversation.jobseekerHidden,
			lastMessageId: conversation.lastMessageId,
		})
		.from(conversationParticipant)
		.innerJoin(conversation, eq(conversation.id, conversationParticipant.conversationId))
		.where(
			and(
				eq(conversationParticipant.conversationId, conversationId),
				eq(conversationParticipant.userId, scope.userId),
				eq(conversationParticipant.role, side),
				scope.where,
			),
		)
		.limit(1)) as AnyDb[];
	if (!row) notFound();
	const [other] = (await scope.db
		.select({
			seatId: conversationParticipant.id,
			userId: conversationParticipant.userId,
			role: conversationParticipant.role,
			lastRead: conversationParticipant.lastReadMessageId,
			lastNotified: conversationParticipant.lastNotifiedMessageId,
		})
		.from(conversationParticipant)
		.where(and(eq(conversationParticipant.conversationId, conversationId), ne(conversationParticipant.userId, scope.userId)))
		.limit(1)) as AnyDb[];
	return { ...scope, seat: row, other: other ?? null };
}

/** Names and pictures for the people on the other side of each chat. */
async function loadPeople(db: AnyDb, origin: string, userIds: string[], organizationIds: string[]) {
	const people = new Map<string, { name: string; avatarUrl: string | null }>();
	const companies = new Map<string, { name: string; logoUrl: string | null }>();
	const ids = [...new Set(userIds)];
	if (ids.length) {
		for (let i = 0; i < ids.length; i += 90) {
			const chunk = ids.slice(i, i + 90);
			const rows = (await db
				.select({ id: user.id, name: user.name, image: user.image, fullName: jobseekerProfile.fullName, avatarKey: jobseekerProfile.avatarKey })
				.from(user)
				.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, user.id))
				.where(sql`${user.id} in (${sql.join(chunk.map((c) => sql`${c}`), sql`, `)})`)) as AnyDb[];
			for (const r of rows) {
				people.set(r.id, {
					name: (r.fullName as string | null) || (r.name as string | null) || "",
					avatarUrl: fileUrl(origin, r.avatarKey) ?? (r.image as string | null) ?? null,
				});
			}
		}
	}
	const orgIds = [...new Set(organizationIds.filter(Boolean))];
	// A team member's name lives on their membership (member.name) when the account has none.
	const unnamed = [...people.entries()].filter(([, p]) => !p.name).map(([id]) => id);
	if (unnamed.length && orgIds.length) {
		const rows = (await db
			.select({ userId: member.userId, name: member.name })
			.from(member)
			.where(
				and(
					sql`${member.userId} in (${sql.join(unnamed.slice(0, 50).map((c) => sql`${c}`), sql`, `)})`,
					sql`${member.organizationId} in (${sql.join(orgIds.slice(0, 40).map((c) => sql`${c}`), sql`, `)})`,
				),
			)) as { userId: string; name: string | null }[];
		for (const r of rows) {
			const p = people.get(r.userId);
			if (p && !p.name && r.name) p.name = r.name;
		}
	}
	for (let i = 0; i < orgIds.length; i += 90) {
		const chunk = orgIds.slice(i, i + 90);
		const rows = (await db
			.select({ id: organization.id, name: organization.displayName, logo: organization.companyLogo })
			.from(organization)
			.where(sql`${organization.id} in (${sql.join(chunk.map((c) => sql`${c}`), sql`, `)})`)) as AnyDb[];
		for (const r of rows) companies.set(r.id, { name: (r.name as string) ?? "", logoUrl: fileUrl(origin, r.logo) });
	}
	return { people, companies };
}

/** Unread messages per conversation for this person (others' messages after their last read). */
async function unreadByConversation(db: AnyDb, userId: string, side: Side, where: unknown) {
	const rows = (await db
		.select({ conversationId: chatMessage.conversationId, n: sql<number>`count(*)` })
		.from(chatMessage)
		.innerJoin(
			conversationParticipant,
			and(eq(conversationParticipant.conversationId, chatMessage.conversationId), eq(conversationParticipant.userId, userId)),
		)
		.innerJoin(conversation, eq(conversation.id, chatMessage.conversationId))
		.where(
			and(
				eq(conversationParticipant.role, side),
				eq(conversationParticipant.isArchived, false),
				ne(chatMessage.senderId, userId),
				isNull(chatMessage.deletedAt),
				gt(chatMessage.id, sql`coalesce(${conversationParticipant.lastReadMessageId}, 0)`),
				where as never,
			),
		)
		.groupBy(chatMessage.conversationId)) as { conversationId: number; n: number }[];
	return new Map(rows.map((r) => [r.conversationId, Number(r.n)]));
}

function messageOut(origin: string, userId: string, m: AnyDb) {
	return {
		id: m.id as number,
		mine: m.senderId === userId,
		type: m.messageType as "text" | "image" | "file" | "system",
		text: (m.content as string | null) ?? null,
		attachment: m.attachmentKey
			? {
					url: fileUrl(origin, m.attachmentKey)!,
					name: (m.attachmentName as string | null) ?? "file",
					size: (m.attachmentSize as number | null) ?? 0,
					type: (m.attachmentType as string | null) ?? "",
				}
			: null,
		createdAt: new Date(`${String(m.createdAt).replace(" ", "T")}Z`).toISOString(),
	};
}

export const chatRouter = {
	// The chat list: newest first, with the other person, the last message
	// and how many are unread.
	list: protectedProcedure
		.input(z.object({ side: sideInput, archived: z.boolean().optional() }))
		.handler(async ({ input, context }) => {
			const { db, userId, where } = await sideScope(context, input.side);
			const rows = (await db
				.select({
					id: conversation.id,
					organizationId: conversation.organizationId,
					jobTitle: conversation.jobTitle,
					lastMessageAt: conversation.lastMessageAt,
					createdAt: conversation.createdAt,
					hidden: conversation.jobseekerHidden,
					lastType: chatMessage.messageType,
					lastText: chatMessage.content,
					lastSender: chatMessage.senderId,
					lastAttachmentName: chatMessage.attachmentName,
				})
				.from(conversationParticipant)
				.innerJoin(conversation, eq(conversation.id, conversationParticipant.conversationId))
				.leftJoin(chatMessage, eq(chatMessage.id, conversation.lastMessageId))
				.where(
					and(
						eq(conversationParticipant.userId, userId),
						eq(conversationParticipant.role, input.side),
						eq(conversationParticipant.isArchived, input.archived ?? false),
						where,
					),
				)
				.orderBy(desc(conversation.lastMessageAt), desc(conversation.id))
				.limit(200)) as AnyDb[];
			const others = (await db
				.select({ conversationId: conversationParticipant.conversationId, userId: conversationParticipant.userId })
				.from(conversationParticipant)
				.innerJoin(conversation, eq(conversation.id, conversationParticipant.conversationId))
				.innerJoin(
					sql`conversation_participants as me`,
					sql`me.conversation_id = ${conversationParticipant.conversationId} and me.user_id = ${userId}`,
				)
				.where(and(ne(conversationParticipant.userId, userId), where))) as { conversationId: number; userId: string }[];
			const otherOf = new Map(others.map((o) => [o.conversationId, o.userId]));
			const [unread, { people, companies }] = await Promise.all([
				unreadByConversation(db, userId, input.side, where),
				loadPeople(
					db,
					context.origin,
					[...otherOf.values()],
					rows.map((r) => r.organizationId as string),
				),
			]);
			return rows.map((r) => {
				const otherId = otherOf.get(r.id);
				const person = otherId ? people.get(otherId) : undefined;
				const company = r.organizationId ? companies.get(r.organizationId) : undefined;
				return {
					id: r.id as number,
					// Employers see the jobseeker; jobseekers see the person and their company.
					name: person?.name ?? "",
					avatarUrl: input.side === "jobseeker" ? (company?.logoUrl ?? person?.avatarUrl ?? null) : (person?.avatarUrl ?? null),
					companyName: company?.name ?? null,
					jobTitle: (r.jobTitle as string | null) ?? null,
					last: r.lastType
						? {
								mine: r.lastSender === userId,
								type: r.lastType as string,
								text: (r.lastText as string | null) ?? (r.lastAttachmentName as string | null) ?? null,
							}
						: null,
					lastMessageAt: new Date(`${String(r.lastMessageAt ?? r.createdAt).replace(" ", "T")}Z`).toISOString(),
					unread: unread.get(r.id) ?? 0,
				};
			});
		}),

	// The unread badge on the menu.
	unreadCount: protectedProcedure.input(z.object({ side: sideInput })).handler(async ({ input, context }) => {
		const { db, userId, where } = await sideScope(context, input.side).catch(() => ({ db: null, userId: "", where: null }));
		if (!db) return { count: 0 };
		const unread = await unreadByConversation(db, userId, input.side, where);
		return { count: [...unread.values()].reduce((a, b) => a + b, 0) };
	}),

	// One chat's messages — the latest page, or only the ones after `afterId`
	// (the page asks every few seconds). Opening it marks everything read.
	thread: protectedProcedure
		.input(z.object({ side: sideInput, conversationId: z.number().int(), afterId: z.number().int().optional() }))
		.handler(async ({ input, context }) => {
			const { db, userId, seat, other } = await loadSeat(context, input.side, input.conversationId);
			const base = and(eq(chatMessage.conversationId, seat.id), isNull(chatMessage.deletedAt));
			const rows = (
				input.afterId !== undefined
					? await db.select().from(chatMessage).where(and(base, gt(chatMessage.id, input.afterId))).orderBy(asc(chatMessage.id)).limit(PAGE)
					: (await db.select().from(chatMessage).where(base).orderBy(desc(chatMessage.id)).limit(PAGE)).reverse()
			) as AnyDb[];
			const newest = rows.at(-1)?.id as number | undefined;
			if (newest && newest > (seat.lastRead ?? 0)) {
				await db.update(conversationParticipant).set({ lastReadMessageId: newest }).where(eq(conversationParticipant.id, seat.seatId));
			}
			const { people, companies } = await loadPeople(db, context.origin, other ? [other.userId] : [], seat.organizationId ? [seat.organizationId] : []);
			const person = other ? people.get(other.userId) : undefined;
			const company = seat.organizationId ? companies.get(seat.organizationId) : undefined;
			return {
				header: {
					id: seat.id as number,
					name: person?.name ?? "",
					avatarUrl: input.side === "jobseeker" ? (company?.logoUrl ?? person?.avatarUrl ?? null) : (person?.avatarUrl ?? null),
					companyName: company?.name ?? null,
					jobTitle: (seat.jobTitle as string | null) ?? null,
					applicationId: (seat.applicationId as string | null) ?? null,
					archived: Boolean(seat.archived),
					// Their last read message — "Seen" under mine.
					otherLastRead: (other?.lastRead as number | null) ?? null,
				},
				messages: rows.map((m) => messageOut(context.origin, userId, m)),
				hasMore: input.afterId === undefined && rows.length === PAGE,
			};
		}),

	// Send a message: text, or an image/document with an optional caption.
	send: protectedProcedure
		.input(
			z.object({
				side: sideInput,
				conversationId: z.number().int(),
				text: z.string().optional(),
				file: z.instanceof(File).optional(),
			}),
		)
		.handler(async ({ input, context }) => {
			const { db, userId, seat, other } = await loadSeat(context, input.side, input.conversationId);
			const text = input.text?.trim() ?? "";
			if (text.length > MAX_TEXT) bad(`Messages can be up to ${MAX_TEXT} characters.`);
			const file = input.file && input.file.size > 0 ? input.file : null;
			if (!text && !file) bad("Write a message or attach a file.");
			let attachment: { key: string; name: string; size: number; type: string } | null = null;
			if (file) {
				const type = file.type.split(";")[0]!.trim().toLowerCase();
				if (![...IMAGE_TYPES, ...FILE_TYPES].includes(type)) bad("Send a JPG, PNG or WebP image, or a PDF or Word document.");
				if (file.size > MAX_FILE_BYTES) bad("That file is too large (max 10 MB).");
				if (!context.storage) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "File storage isn't set up." });
				const key = `chat/${seat.id}/${crypto.randomUUID()}.${extensionForMime(type)}`;
				await context.storage.save(key, new Uint8Array(await file.arrayBuffer()), type);
				attachment = { key, name: file.name.slice(0, 200) || "file", size: file.size, type };
			}
			const now = nowText();
			const [msg] = (await db
				.insert(chatMessage)
				.values({
					conversationId: seat.id,
					senderId: userId,
					messageType: attachment ? (IMAGE_TYPES.includes(attachment.type) ? "image" : "file") : "text",
					content: text || null,
					attachmentKey: attachment?.key ?? null,
					attachmentName: attachment?.name ?? null,
					attachmentSize: attachment?.size ?? null,
					attachmentType: attachment?.type ?? null,
					createdAt: now,
				})
				.returning()) as AnyDb[];
			// A new message brings the chat back for both (archive is per person);
			// an employer writing again un-deletes it for the jobseeker.
			const queries: unknown[] = [
				db
					.update(conversation)
					.set({ lastMessageId: msg.id, lastMessageAt: now, ...(input.side === "employer" ? { jobseekerHidden: false } : {}) })
					.where(eq(conversation.id, seat.id)),
				db
					.update(conversationParticipant)
					.set({ lastReadMessageId: msg.id, isArchived: false })
					.where(eq(conversationParticipant.id, seat.seatId)),
			];
			// One bell per run of unread messages: only if they'd read everything we last told them about.
			const tellThem = other && (other.lastNotified ?? 0) <= (other.lastRead ?? 0);
			if (other) {
				queries.push(
					db
						.update(conversationParticipant)
						.set({ isArchived: false, ...(tellThem ? { lastNotifiedMessageId: msg.id } : {}) })
						.where(eq(conversationParticipant.id, other.seatId)),
				);
			}
			await db.batch(queries);
			if (other && tellThem) {
				const [me] = (await db
					.select({
						name: user.name,
						fullName: jobseekerProfile.fullName,
						memberName: member.name,
						company: organization.displayName,
					})
					.from(user)
					.leftJoin(jobseekerProfile, eq(jobseekerProfile.userId, user.id))
					.leftJoin(organization, eq(organization.id, sql`${seat.organizationId}`))
					.leftJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, sql`${seat.organizationId}`)))
					.where(eq(user.id, userId))
					.limit(1)) as AnyDb[];
				const recipientSide = other.role as Side;
				// An employer's name is on their team membership (the account's is often blank).
				const sender =
					input.side === "employer" ? me?.memberName || me?.name || me?.fullName : me?.fullName || me?.name;
				await notify(db, [other.userId], recipientSide, {
					type: recipientSide === "jobseeker" ? "chat_message_from_employer" : "chat_message_from_jobseeker",
					params: {
						sender: (sender ?? "") as string,
						company: (me?.company ?? "") as string,
						// Its email (an hour later) goes only if this message is still unread.
						messageId: msg.id as number,
					},
					link: `/${recipientSide}/messages?c=${seat.id}`,
					conversationId: seat.id,
				});
			}
			return { message: messageOut(context.origin, userId, msg) };
		}),

	// Employer: start (or reopen) a chat with an applicant or a Search talent candidate.
	start: protectedProcedure
		.input(z.object({ applicationId: z.string().optional(), profileId: z.string().optional() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const userId = context.session.user.id;
			const access = await loadEmployerAccess(db, userId, context.activeOrganizationId);
			if (!access) notFound();
			if (!access.canManage) throw new ORPCError("FORBIDDEN", { message: "Panel members can't start chats." });
			let jobseekerId: string;
			let jobTitle: string | null = null;
			let applicationId: string | null = null;
			if (input.applicationId) {
				const [row] = (await db
					.select({ userId: application.userId, jobId: job.id, title: job.title })
					.from(application)
					.innerJoin(job, eq(job.id, application.jobId))
					.where(and(eq(application.id, input.applicationId), eq(job.organizationId, access.organizationId)))
					.limit(1)) as AnyDb[];
				if (!row || !canManageApplication(access.scope, row.jobId)) notFound();
				jobseekerId = row.userId;
				jobTitle = row.title;
				applicationId = input.applicationId;
			} else if (input.profileId) {
				const jobs = (
					(await db
						.select({ id: job.id })
						.from(job)
						.where(liveJobWhere(eq(job.organizationId, access.organizationId)))) as { id: string }[]
				).filter((j) => canViewJob(access.scope, j.id));
				const pool = await talentPool(
					db,
					context.origin,
					jobs.map((j) => j.id),
				);
				const candidate = pool.find((c) => c.profileId === input.profileId);
				if (!candidate) notFound();
				jobseekerId = candidate.userId;
				jobTitle = candidate.job.title;
			} else {
				bad("Choose who to message.");
			}
			if (jobseekerId === userId) bad("You can't message yourself.");

			// v1: one chat per team member + jobseeker + company, reused.
			const [existing] = (await db
				.select({ id: conversation.id })
				.from(conversation)
				.innerJoin(
					conversationParticipant,
					and(eq(conversationParticipant.conversationId, conversation.id), eq(conversationParticipant.userId, userId)),
				)
				.innerJoin(
					sql`conversation_participants as js`,
					sql`js.conversation_id = ${conversation.id} and js.user_id = ${jobseekerId} and js.role = 'jobseeker'`,
				)
				.where(and(eq(conversation.organizationId, access.organizationId), eq(conversationParticipant.role, "employer")))
				.limit(1)) as AnyDb[];
			if (existing) {
				await db
					.update(conversationParticipant)
					.set({ isArchived: false })
					.where(and(eq(conversationParticipant.conversationId, existing.id), eq(conversationParticipant.userId, userId)));
				return { conversationId: existing.id as number, reused: true };
			}
			const now = nowText();
			const [created] = (await db
				.insert(conversation)
				.values({
					type: applicationId ? "application" : "direct",
					applicationId,
					jobTitle,
					organizationId: access.organizationId,
					createdBy: userId,
					lastMessageAt: now,
					createdAt: now,
				})
				.returning({ id: conversation.id })) as { id: number }[];
			await db.batch([
				db.insert(conversationParticipant).values({ conversationId: created!.id, userId, role: "employer", joinedAt: now }),
				db.insert(conversationParticipant).values({ conversationId: created!.id, userId: jobseekerId, role: "jobseeker", joinedAt: now }),
			]);
			return { conversationId: created!.id, reused: false };
		}),

	// Archive or bring back — for me only.
	archive: protectedProcedure
		.input(z.object({ side: sideInput, conversationId: z.number().int(), archived: z.boolean() }))
		.handler(async ({ input, context }) => {
			const { db, seat } = await loadSeat(context, input.side, input.conversationId);
			await db.update(conversationParticipant).set({ isArchived: input.archived }).where(eq(conversationParticipant.id, seat.seatId));
			return { ok: true as const };
		}),

	// Employer: v1's delete — the jobseeker no longer sees the chat, and it's
	// archived for the employer. Writing again brings it back.
	remove: protectedProcedure.input(z.object({ conversationId: z.number().int() })).handler(async ({ input, context }) => {
		const { db, seat } = await loadSeat(context, "employer", input.conversationId);
		await db.batch([
			db.update(conversation).set({ jobseekerHidden: true }).where(eq(conversation.id, seat.id)),
			db.update(conversationParticipant).set({ isArchived: true }).where(eq(conversationParticipant.id, seat.seatId)),
		]);
		return { ok: true as const };
	}),
};
