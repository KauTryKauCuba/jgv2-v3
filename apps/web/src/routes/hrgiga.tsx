import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { LeadForm } from "@/components/hrgiga/lead-form";
import { AnimatedRibbon } from "@/components/landing/animated-ribbon";
import { Footer } from "@/components/landing/footer";
import { Hero } from "@/components/landing/hero";
import { Navbar } from "@/components/landing/navbar";

// v1's /hrgiga: its "Request a demo" form, with the partnership form from
// v1's contact page. (v1's product pages aren't here.)
export const Route = createFileRoute("/hrgiga")({
	component: HrgigaPage,
});

function HrgigaPage() {
	const { t } = useTranslation("common");
	return (
		<main id="top" className="flex min-h-[100svh] flex-col overflow-x-clip bg-brand-teal-page">
			<Navbar pageRole="employer" />
			<Hero heading={t("leads.title")} subheading={t("leads.subheading")} headingGradient="var(--brand-gradient-employer)" showRoleToggle={false} belowNav={<LeadForm />} />
			<div className="flex-1" />
			<Footer />
			<div className="h-[80px] overflow-hidden sm:h-[110px] lg:h-[150px]">
				<AnimatedRibbon />
			</div>
		</main>
	);
}
