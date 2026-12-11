import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimatedRibbon } from "@/components/landing/animated-ribbon";
import { Footer } from "@/components/landing/footer";
import { Hero } from "@/components/landing/hero";
import { Navbar } from "@/components/landing/navbar";
import { inputClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

// v1's /pre-register: leave your email to hear from JobGiga.
export const Route = createFileRoute("/pre-register")({
	component: PreRegisterPage,
});

function PreRegisterPage() {
	const { t } = useTranslation("common");
	return (
		<main id="top" className="flex min-h-[100svh] flex-col overflow-x-clip bg-brand-gold-page">
			<Navbar pageRole="jobseeker" />
			<Hero
				heading={t("preRegister.title")}
				subheading={t("preRegister.subheading")}
				headingGradient="var(--brand-gradient-jobseeker)"
				showRoleToggle={false}
				belowNav={<PreRegisterForm />}
			/>
			<div className="flex-1" />
			<Footer accent="gold" />
			<div className="h-[80px] overflow-hidden sm:h-[110px] lg:h-[150px]">
				<AnimatedRibbon accent="gold" />
			</div>
		</main>
	);
}

function PreRegisterForm() {
	const { t } = useTranslation("common");
	const [email, setEmail] = useState("");
	const [agreed, setAgreed] = useState(false);
	const subscribe = useMutation({ ...orpc.preRegister.subscribe.mutationOptions(), meta: { suppressErrorToast: true } });
	if (subscribe.isSuccess) {
		return (
			<p role="status" className="mx-auto mt-[26px] max-w-[440px] rounded-[16px] bg-white p-[20px] text-sm text-[#141B2E]">
				{t("preRegister.thanks")}
			</p>
		);
	}
	return (
		<form
			className="mx-auto mt-[26px] max-w-[440px] text-left"
			onSubmit={(e) => {
				e.preventDefault();
				if (email.trim() && agreed && !subscribe.isPending) subscribe.mutate({ email });
			}}
		>
			<div data-db="preRegister.form" className="flex gap-[8px]">
				<input
					type="email"
					autoComplete="email"
					value={email}
					onChange={(e) => setEmail(e.target.value)}
					maxLength={254}
					placeholder={t("preRegister.email")}
					aria-label={t("preRegister.email")}
					className={`${inputClass("gold")} !h-[42px] bg-white`}
				/>
				<button
					type="submit"
					disabled={!email.trim() || !agreed || subscribe.isPending}
					className="flex h-[42px] shrink-0 items-center rounded-full bg-brand-gold px-[20px] text-sm text-[#141B2E] hover:opacity-90 disabled:opacity-60"
				>
					{t("preRegister.button")}
				</button>
			</div>
			<label className="mt-[12px] flex items-start gap-[8px] text-xs text-[#4B5468]">
				<input type="checkbox" className="mt-[2px]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
				<span>
					{t("preRegister.agree")}{" "}
					<Link to="/jobseeker/privacy" target="_blank" className="text-brand-gold-dark hover:underline">
						{t("leads.privacyPolicy")}
					</Link>
				</span>
			</label>
			{subscribe.isError && <p className="mt-[8px] text-xs text-red-500">{subscribe.error.message}</p>}
		</form>
	);
}
