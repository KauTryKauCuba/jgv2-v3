import { jobseekerProfile } from "@jobgiga-app/db/schema/auth";
import { videoPitches, videoPitchViews } from "@jobgiga-app/db/schema/video-interviews";
import { ORPCError } from "@orpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure } from "../index";
import { extensionForMime } from "../lib/uploads";
import {
	deleteStoredMedia,
	getPitchRowForProfile,
	getVideoPitchForProfile,
	recordPitchView,
	resolvePitchAccess,
} from "../lib/video-interviews/video-pitch";
import { MAX_PITCH_INTRO, MAX_PITCH_SECONDS, MAX_PITCH_STRENGTHS, MAX_PITCH_UPLOAD_BYTES } from "../shared/video-pitch";

// The redesign's api/jobseeker/video-pitch (GET / POST / PATCH / DELETE) and
// api/video-pitches/[id]/view, as oRPC procedures. Same rules and messages.
// The redesign's /stream route is v3's /files route (apps/server/src/app.ts),
// which checks resolvePitchAccess and serves byte ranges.
// Different on purpose: no ffmpeg in the API, so the video is stored as
// uploaded (MP4 or WebM — the formats every browser plays) and its length
// is the one the browser measured.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

const VIDEO_TYPES = ["video/mp4", "video/webm"];
const sqliteNow = () => new Date().toISOString().replace("T", " ").slice(0, 19);

function bad(message: string): never {
	throw new ORPCError("BAD_REQUEST", { message });
}

async function requireJobseekerProfile(db: AnyDb, userId: string) {
	const [profile] = (await db
		.select({
			id: jobseekerProfile.id,
			professionalSkills: jobseekerProfile.professionalSkills,
			softSkills: jobseekerProfile.softSkills,
			otherSkills: jobseekerProfile.otherSkills,
		})
		.from(jobseekerProfile)
		.where(eq(jobseekerProfile.userId, userId))
		.limit(1)) as { id: string; professionalSkills: string[]; softSkills: string[]; otherSkills: string[] }[];
	if (!profile) throw new ORPCError("UNAUTHORIZED", { message: "Not signed in as a jobseeker." });
	return profile;
}

export const videoPitchRouter = {
	// GET: the jobseeker's own pitch, and the profile skills strengths are picked from.
	mine: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		// Signed in but not onboarded yet (e.g. browsing /jobseeker): no pitch,
		// rather than an error — the redesign worked this out on the server
		// while building the page, so no request ever failed there.
		const [hasProfile] = (await db
			.select({ id: jobseekerProfile.id })
			.from(jobseekerProfile)
			.where(eq(jobseekerProfile.userId, context.session.user.id))
			.limit(1)) as { id: string }[];
		if (!hasProfile) return { pitch: null, skills: [] as string[] };
		const profile = await requireJobseekerProfile(db, context.session.user.id);
		return {
			pitch: await getVideoPitchForProfile(db, context.origin, profile.id),
			skills: [...new Set([...(profile.professionalSkills ?? []), ...(profile.softSkills ?? []), ...(profile.otherSkills ?? [])])],
		};
	}),

	// POST: upload a new pitch — replaces any existing one, and resets who's
	// watched it, since it's a new video.
	upload: protectedProcedure
		.input(z.object({ video: z.instanceof(File), durationSeconds: z.number().nullable() }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const profile = await requireJobseekerProfile(db, context.session.user.id);
			const file = input.video;
			if (!file || file.size === 0) bad("No video received.");
			if (file.size > MAX_PITCH_UPLOAD_BYTES) {
				throw new ORPCError("PAYLOAD_TOO_LARGE", { message: "That video is too large (max 100 MB). Try a shorter clip." });
			}
			const type = file.type.split(";")[0]!.trim().toLowerCase();
			if (!type.startsWith("video/")) bad("That file doesn't look like a video we can read. Try recording again.");
			if (!VIDEO_TYPES.includes(type)) bad("Upload the video as an MP4 or WebM file.");
			// A little slack for recorder rounding.
			const measured = input.durationSeconds;
			if (measured !== null && measured > MAX_PITCH_SECONDS + 5) {
				bad(`Your video is longer than ${MAX_PITCH_SECONDS} seconds. Please keep it to one minute.`);
			}
			if (!context.storage) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "File storage isn't set up." });

			const key = `video-pitches/${crypto.randomUUID()}.${extensionForMime(type)}`;
			await context.storage.save(key, new Uint8Array(await file.arrayBuffer()), type);
			const durationSeconds = Math.max(1, Math.round(Math.min(measured ?? MAX_PITCH_SECONDS, MAX_PITCH_SECONDS)));

			const existing = await getPitchRowForProfile(db, profile.id);
			if (existing) {
				await db.batch([
					db
						.update(videoPitches)
						.set({ mediaKey: key, durationSeconds, sizeBytes: file.size, updatedAt: sqliteNow() })
						.where(eq(videoPitches.id, existing.id)),
					db.delete(videoPitchViews).where(eq(videoPitchViews.videoPitchId, existing.id)),
				]);
				await deleteStoredMedia(context.storage, existing.mediaKey);
			} else {
				try {
					await db.insert(videoPitches).values({
						id: crypto.randomUUID(),
						jobseekerProfileId: profile.id,
						mediaKey: key,
						durationSeconds,
						sizeBytes: file.size,
					});
				} catch (err) {
					// Two uploads at once: the other one won.
					await deleteStoredMedia(context.storage, key);
					throw err;
				}
			}
			return { pitch: await getVideoPitchForProfile(db, context.origin, profile.id) };
		}),

	// PATCH: the skimmable details or visibility.
	update: protectedProcedure
		.input(
			z.object({
				intro: z.string().nullable().optional(),
				strengths: z.array(z.string()).optional(),
				visible: z.boolean().optional(),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			const profile = await requireJobseekerProfile(db, context.session.user.id);
			const existing = await getPitchRowForProfile(db, profile.id);
			if (!existing) throw new ORPCError("NOT_FOUND", { message: "Record a video pitch first." });

			const changes: Partial<typeof videoPitches.$inferInsert> = {};
			if (input.intro !== undefined) {
				const trimmed = (input.intro ?? "").trim();
				if (trimmed.length > MAX_PITCH_INTRO) bad(`Keep your intro under ${MAX_PITCH_INTRO} characters.`);
				changes.intro = trimmed || null;
			}
			if (input.strengths !== undefined) {
				// Strengths are picked from the jobseeker's own profile skills —
				// never free text. Ones no longer on the profile are dropped
				// rather than failing the whole save.
				if (input.strengths.length > MAX_PITCH_STRENGTHS) bad(`Pick up to ${MAX_PITCH_STRENGTHS} strengths from your skills.`);
				const allowed = new Set([...(profile.professionalSkills ?? []), ...(profile.softSkills ?? []), ...(profile.otherSkills ?? [])]);
				changes.strengths = [...new Set(input.strengths.filter((s) => allowed.has(s)))];
			}
			if (input.visible !== undefined) changes.visible = input.visible;
			if (Object.keys(changes).length === 0) bad("Nothing to save.");

			await db
				.update(videoPitches)
				.set({ ...changes, updatedAt: sqliteNow() })
				.where(eq(videoPitches.id, existing.id));
			return { pitch: await getVideoPitchForProfile(db, context.origin, profile.id) };
		}),

	// DELETE: the pitch entirely — the file is removed from storage, not just hidden.
	remove: protectedProcedure.handler(async ({ context }) => {
		const db = context.db as AnyDb;
		const profile = await requireJobseekerProfile(db, context.session.user.id);
		const existing = await getPitchRowForProfile(db, profile.id);
		if (!existing) return { ok: true };
		await db.delete(videoPitches).where(eq(videoPitches.id, existing.id));
		await deleteStoredMedia(context.storage, existing.mediaKey);
		return { ok: true };
	}),

	// The redesign's api/video-pitches/[id]/view: an employer started
	// watching — marks it "Watched" for their company (first watch only).
	recordView: protectedProcedure.input(z.object({ pitchId: z.string() })).handler(async ({ input, context }) => {
		const db = context.db as AnyDb;
		const user = context.session.user as { id: string; role?: string | null };
		const access = await resolvePitchAccess(db, user, context.activeOrganizationId, { pitchId: input.pitchId });
		if (!access.ok || access.viewer !== "employer") throw new ORPCError("NOT_FOUND", { message: "Not found." });
		await recordPitchView(db, { pitchId: access.pitch.id, organizationId: access.organizationId, viewerUserId: user.id });
		return { ok: true };
	}),
};
