import { jobseekerProfile, organization } from "@jobgiga-app/db/schema/auth";
import { application, job } from "@jobgiga-app/db/schema/jobs";
import { videoPitches, videoPitchViews } from "@jobgiga-app/db/schema/video-interviews";
import { and, eq, inArray } from "drizzle-orm";
import { toIso } from "../../shared/application-status";
import type { ApplicantVideoPitch, JobseekerVideoPitch } from "../../shared/video-pitch";
import { loadEmployerAccess } from "../employer/dashboard";
import { canViewApplication } from "../employer/scope";
import { inChunks } from "../jobs/queries";
import type { Storage } from "../storage/types";
import { notify } from "../notifications/notify";
import { fileUrl } from "../uploads";
import { latestPanels } from "./access";

// The redesign's src/lib/video-pitch.ts on v3's tables and storage. Without
// ffmpeg (the API runs on Cloudflare Workers too) a pitch is stored exactly
// as the browser recorded or picked it — MP4 or WebM — with its length and
// size checked in the browser (as the Advertisement page does for ad videos).
// Not ported: the "an employer watched your pitch" notification (v3 has no
// notifications yet).

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

type PitchRow = typeof videoPitches.$inferSelect;

// Sample data's shared clips ship with the web app (apps/web/public/samples)
// rather than in storage, so they play from the web app itself.
export const SAMPLE_MEDIA_PREFIX = "samples/";

/** Where the browser plays a stored pitch or answer from. */
export function mediaUrl(origin: string, key: string): string {
	if (key.startsWith(SAMPLE_MEDIA_PREFIX)) return `/${key}`;
	return fileUrl(origin, key) ?? "";
}

/** Deletes a stored file; a missing one (or a shared sample clip) is fine. */
export async function deleteStoredMedia(storage: Storage | undefined, key: string | null | undefined) {
	if (!storage || !key || key.startsWith(SAMPLE_MEDIA_PREFIX)) return;
	try {
		await storage.delete(key);
	} catch {
		// The row is what matters.
	}
}

function toJobseekerShape(origin: string, pitch: PitchRow, watchedByCount: number): JobseekerVideoPitch {
	const updatedAt = toIso(pitch.updatedAt);
	return {
		id: pitch.id,
		durationSeconds: pitch.durationSeconds,
		intro: pitch.intro ?? null,
		strengths: pitch.strengths ?? [],
		visible: Boolean(pitch.visible),
		updatedAt,
		watchedByCount,
		// Cache-busted by updatedAt so a replaced video never shows the old one.
		videoUrl: `${mediaUrl(origin, pitch.mediaKey)}?v=${encodeURIComponent(updatedAt)}`,
	};
}

export async function getPitchRowForProfile(db: AnyDb, jobseekerProfileId: string): Promise<PitchRow | null> {
	const [pitch] = (await db
		.select()
		.from(videoPitches)
		.where(eq(videoPitches.jobseekerProfileId, jobseekerProfileId))
		.limit(1)) as PitchRow[];
	return pitch ?? null;
}

/** The redesign's getVideoPitchForProfile: the jobseeker's own pitch with how many companies watched it. */
export async function getVideoPitchForProfile(db: AnyDb, origin: string, jobseekerProfileId: string) {
	const pitch = await getPitchRowForProfile(db, jobseekerProfileId);
	if (!pitch) return null;
	const views = (await db
		.select({ id: videoPitchViews.id })
		.from(videoPitchViews)
		.where(eq(videoPitchViews.videoPitchId, pitch.id))) as { id: string }[];
	return toJobseekerShape(origin, pitch, views.length);
}

/**
 * The redesign's getPitchSummariesForEmployer: visible pitches for a set of
 * jobseekers as one company sees them (incl. whether that company has
 * already watched each), keyed by jobseeker profile id. Hidden pitches are
 * left out entirely.
 */
export async function getPitchSummariesForEmployer(
	db: AnyDb,
	origin: string,
	organizationId: string,
	jobseekerProfileIds: string[],
): Promise<Map<string, ApplicantVideoPitch>> {
	const result = new Map<string, ApplicantVideoPitch>();
	const ids = [...new Set(jobseekerProfileIds)];
	if (ids.length === 0) return result;
	const pitches = (await inChunks(ids, (chunk) =>
		db
			.select()
			.from(videoPitches)
			.where(and(inArray(videoPitches.jobseekerProfileId, chunk), eq(videoPitches.visible, true))),
	)) as PitchRow[];
	if (pitches.length === 0) return result;
	const watched = (await inChunks(
		pitches.map((p) => p.id),
		(chunk) =>
			db
				.select({ videoPitchId: videoPitchViews.videoPitchId })
				.from(videoPitchViews)
				.where(and(inArray(videoPitchViews.videoPitchId, chunk), eq(videoPitchViews.organizationId, organizationId))),
	)) as { videoPitchId: string }[];
	const watchedIds = new Set(watched.map((w) => w.videoPitchId));
	for (const p of pitches) {
		result.set(p.jobseekerProfileId, {
			id: p.id,
			durationSeconds: p.durationSeconds,
			intro: p.intro ?? null,
			strengths: p.strengths ?? [],
			watchedByMyCompany: watchedIds.has(p.id),
			videoUrl: mediaUrl(origin, p.mediaKey),
		});
	}
	return result;
}

export type PitchAccess =
	| { ok: true; pitch: PitchRow; viewer: "owner" }
	| { ok: true; pitch: PitchRow; viewer: "employer"; organizationId: string }
	| { ok: true; pitch: PitchRow; viewer: "superadmin" }
	| { ok: false };

/**
 * The redesign's resolvePitchAccess: who may watch a pitch — the jobseeker
 * who owns it, or an employer (as their current company) this jobseeker
 * has applied to, for a candidate in their hiring scope. Hidden pitches are
 * owner-only. Platform admins may also watch any pitch, for moderation —
 * only as a fallback, so it never counts as an employer "watch".
 * v3 has no per-session role, so the owner check comes first.
 */
export async function resolvePitchAccess(
	db: AnyDb,
	viewer: { id: string; role?: string | null },
	activeOrganizationId: string | null,
	find: { pitchId: string } | { mediaKey: string },
): Promise<PitchAccess> {
	const [row] = (await db
		.select({ pitch: videoPitches, ownerUserId: jobseekerProfile.userId })
		.from(videoPitches)
		.innerJoin(jobseekerProfile, eq(videoPitches.jobseekerProfileId, jobseekerProfile.id))
		.where("pitchId" in find ? eq(videoPitches.id, find.pitchId) : eq(videoPitches.mediaKey, find.mediaKey))
		.limit(1)) as { pitch: PitchRow; ownerUserId: string }[];
	if (!row) return { ok: false };
	if (row.ownerUserId === viewer.id) return { ok: true, pitch: row.pitch, viewer: "owner" };

	if (row.pitch.visible) {
		const access = await loadEmployerAccess(db, viewer.id, activeOrganizationId);
		if (access) {
			const applications = (await db
				.select({ id: application.id, jobId: application.jobId })
				.from(application)
				.innerJoin(job, eq(job.id, application.jobId))
				.where(and(eq(application.userId, row.ownerUserId), eq(job.organizationId, access.organizationId)))) as {
				id: string;
				jobId: string;
			}[];
			if (applications.length > 0) {
				const panels = access.scope.kind === "all" ? new Map<string, string[]>() : await latestPanels(db, applications.map((a) => a.id));
				// A Hiring manager / Panel member only for a candidate they can see.
				if (applications.some((a) => canViewApplication(access.scope, a.jobId, panels.get(a.id)))) {
					return { ok: true, pitch: row.pitch, viewer: "employer", organizationId: access.organizationId };
				}
			}
		}
	}
	if (viewer.role === "admin") return { ok: true, pitch: row.pitch, viewer: "superadmin" };
	return { ok: false };
}

/**
 * The redesign's recordPitchView: a company watched a pitch. Only the first
 * watch per company counts. (The redesign then notifies the jobseeker —
 * v3 has no notifications yet.)
 */
export async function recordPitchView(db: AnyDb, params: { pitchId: string; organizationId: string; viewerUserId: string }) {
	const inserted = (await db
		.insert(videoPitchViews)
		.values({
			id: crypto.randomUUID(),
			videoPitchId: params.pitchId,
			organizationId: params.organizationId,
			viewerUserId: params.viewerUserId,
		})
		.onConflictDoNothing()
		.returning({ id: videoPitchViews.id })) as { id: string }[];
	// The redesign tells the jobseeker the first time each company watches.
	if (inserted.length === 0) return;
	const [owner] = (await db
		.select({ userId: jobseekerProfile.userId, companyName: organization.displayName })
		.from(videoPitches)
		.innerJoin(jobseekerProfile, eq(jobseekerProfile.id, videoPitches.jobseekerProfileId))
		.innerJoin(organization, eq(organization.id, params.organizationId))
		.where(eq(videoPitches.id, params.pitchId))
		.limit(1)) as { userId: string; companyName: string }[];
	if (!owner) return;
	await notify(db, [owner.userId], "jobseeker", {
		type: "video_pitch_watched",
		params: { company: owner.companyName },
		link: "/jobseeker/profile#video-pitch",
	});
}
