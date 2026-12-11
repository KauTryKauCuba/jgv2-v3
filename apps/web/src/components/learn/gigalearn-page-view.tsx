import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimatedRibbon } from "@/components/landing/animated-ribbon";
import { AuthModal, type AuthMode } from "@/components/landing/auth-modal";
import { Footer } from "@/components/landing/footer";
import { Hero } from "@/components/landing/hero";
import { Navbar } from "@/components/landing/navbar";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";
import { LearnClassDetails } from "./class-modal";
import { ExploreClasses } from "./explore-classes";
import type { LearnClassItem } from "./types";

/** v1's public GigaLearn page: what's on. Joining needs a jobseeker account. */
export function GigalearnPageView() {
	const { t } = useTranslation("common");
	const navigate = useNavigate();
	const { data: session } = authClient.useSession();
	const classesQuery = useQuery({ ...orpc.learn.publicList.queryOptions({ input: { limit: 100 } }), meta: { suppressErrorToast: true } });
	const categoriesQuery = useQuery({ ...orpc.learn.categories.queryOptions(), meta: { suppressErrorToast: true } });
	const [open, setOpen] = useState<LearnClassItem | null>(null);
	const [authMode, setAuthMode] = useState<AuthMode | null>(null);
	const upcoming = (classesQuery.data ?? []).filter((c) => !c.over);

	function join(item: LearnClassItem) {
		if (session) void navigate({ to: "/jobseeker/gigalearn", search: { class: item.id } });
		else {
			setOpen(null);
			setAuthMode("get-started");
		}
	}
	const action = (item: LearnClassItem) => (
		<button
			type="button"
			onClick={() => join(item)}
			className="flex h-[38px] w-full items-center justify-center rounded-full bg-brand-gold text-sm text-[#141B2E] hover:opacity-90"
		>
			{t("gigalearn.join.button")}
		</button>
	);

	return (
		<main id="top" className="flex min-h-[100svh] flex-col overflow-x-clip bg-brand-gold-page">
			<Navbar pageRole="jobseeker" />
			<Hero heading={t("gigalearn.public.title")} subheading={t("gigalearn.public.subheading")} headingGradient="var(--brand-gradient-jobseeker)" showRoleToggle={false} />
			<div className="shell pb-[96px]">
				{classesQuery.isPending ? (
					<p className="text-center text-xs text-[#9AA3B2]">{t("nav.loading")}</p>
				) : (
					<ExploreClasses classes={upcoming} categories={categoriesQuery.data ?? []} onOpen={setOpen} renderAction={action} />
				)}
			</div>
			<div className="flex-1" />
			<Footer accent="gold" />
			<div className="h-[80px] overflow-hidden sm:h-[110px] lg:h-[150px]">
				<AnimatedRibbon accent="gold" />
			</div>
			{open && <LearnClassDetails item={open} action={action(open)} onClose={() => setOpen(null)} />}
			{authMode && (
				<AuthModal
					mode={authMode}
					role="jobseeker"
					onClose={() => setAuthMode(null)}
					onSwitchToGetStarted={() => setAuthMode("get-started")}
					onAuthenticated={() => setAuthMode(null)}
					// (Sends someone new to onboarding first.)
					redirectTo="/jobseeker/gigalearn"
				/>
			)}
		</main>
	);
}
