import { useMutation } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AnimatedRibbon } from "@/components/landing/animated-ribbon";
import { Navbar } from "@/components/landing/navbar";
import { gradientFrameClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

// v1's /unsubscribe?id=…, the link at the bottom of an email blast. A button
// does it (v1 did it on opening), so a mail scanner opening the link doesn't.
export const Route = createFileRoute("/unsubscribe")({
	validateSearch: (search: Record<string, unknown>): { id?: string } => (typeof search.id === "string" && search.id ? { id: search.id } : {}),
	component: UnsubscribePage,
});

function UnsubscribePage() {
	const { t } = useTranslation("common");
	const { id } = Route.useSearch();
	const unsubscribe = useMutation({ ...orpc.preRegister.unsubscribe.mutationOptions(), meta: { suppressErrorToast: true } });
	const state = !id ? "invalid" : unsubscribe.isSuccess ? "done" : unsubscribe.isError ? "failed" : "ask";
	return (
		<main className="flex min-h-[100svh] flex-col overflow-x-clip bg-brand-gold-page">
			<Navbar pageRole="jobseeker" />
			<div className="shell flex flex-1 items-center justify-center py-[60px]">
				<div className={`w-full max-w-[440px] ${gradientFrameClass("gold")}`}>
					<div className="rounded-[19px] bg-white p-[28px] text-center">
						<h1 data-db="preRegister.unsubscribe" className="text-base font-semibold text-[#141B2E]">
							{t(`unsubscribe.${state}.title`)}
						</h1>
						<p className="mt-[8px] text-sm leading-[21px] text-[#4B5468]">{t(`unsubscribe.${state}.body`)}</p>
						{id && (state === "ask" || state === "failed") && (
							<button
								type="button"
								disabled={unsubscribe.isPending}
								onClick={() => unsubscribe.mutate({ id })}
								className="mt-[18px] h-[42px] w-full rounded-full bg-brand-gold text-sm text-[#141B2E] hover:opacity-90 disabled:opacity-60"
							>
								{t("unsubscribe.button")}
							</button>
						)}
					</div>
				</div>
			</div>
			<div className="h-[80px] overflow-hidden sm:h-[110px] lg:h-[150px]">
				<AnimatedRibbon accent="gold" />
			</div>
		</main>
	);
}
