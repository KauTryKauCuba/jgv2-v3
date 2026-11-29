// The redesign's video pitch limits and shapes (src/lib/video-pitch.ts,
// VideoPitchCard.tsx, VideoPitchBadge.tsx), shared by the API and the web
// app. The five guide questions, the example and the filming tips are
// text, so they live in the locale files (videoPitch.guide.*); only their
// timings are here.

export const MAX_PITCH_SECONDS = 60;
export const MAX_PITCH_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_PITCH_INTRO = 150;
export const MAX_PITCH_STRENGTHS = 3;

// The redesign's PITCH_QUESTIONS[].startsAt: the second each on-screen question appears.
export const PITCH_QUESTION_STARTS = [0, 10, 25, 40, 50] as const;

/** The question to show at a given second of recording (the redesign's questionIndexAt). */
export function pitchQuestionIndexAt(seconds: number) {
	let index = 0;
	PITCH_QUESTION_STARTS.forEach((startsAt, i) => {
		if (seconds >= startsAt) index = i;
	});
	return index;
}

// The jobseeker's own view of their pitch (VideoPitchCard's JobseekerVideoPitch).
export type JobseekerVideoPitch = {
	id: string;
	durationSeconds: number;
	intro: string | null;
	strengths: string[];
	visible: boolean;
	updatedAt: string;
	watchedByCount: number;
	// v3: where the video plays from (the /files route checks who may watch).
	videoUrl: string;
};

// An applicant's pitch as one company sees it (the redesign's ApplicantVideoPitch).
export type ApplicantVideoPitch = {
	id: string;
	durationSeconds: number;
	intro: string | null;
	strengths: string[];
	watchedByMyCompany: boolean;
	videoUrl: string;
};
