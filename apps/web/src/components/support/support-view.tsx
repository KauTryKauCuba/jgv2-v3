import { useTranslation } from "react-i18next";
import { MailIcon } from "@/components/landing/icons";
import { gradientFrameClass } from "@/lib/landing/form-styles";

// v1's Support page (hr-manager/support, panel/support) in the redesign's
// style: how to reach the JobGiga team, and where the office is. v1's own
// contact details.
const SUPPORT_EMAIL = "sales@jobgiga.com";
const OFFICE_ADDRESS =
	"G01-G05A, Ground Floor, CoPlace 8, Block 2310, Century Square, Jalan Usahawan, Cyber 6, 63000 Cyberjaya, Selangor Darul Ehsan.";

export function SupportView({ accent = "teal" }: { accent?: "teal" | "gold" }) {
	const { t } = useTranslation("common");
	const accentText = accent === "gold" ? "text-brand-gold-dark" : "text-brand-teal-dark";
	const query = encodeURIComponent(OFFICE_ADDRESS);
	return (
		<div className="flex flex-col gap-[16px]">
			<div className={`animate-fade-in-up ${gradientFrameClass(accent)}`}>
				<div className="rounded-[19px] bg-white p-[20px] sm:p-[28px]">
					<p className="text-xl font-semibold text-[#141B2E]" style={{ lineHeight: 1.2, letterSpacing: "-0.02em" }}>
						{t("support.titleLine1")}
						<br />
						{t("support.titleLine2")}
					</p>
					<p className="mt-[8px] text-sm text-[#4B5468]">{t("support.tagline")}</p>
				</div>
			</div>

			<div className="grid grid-cols-1 gap-[16px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
				<div className={`animate-fade-in-up ${gradientFrameClass(accent)}`} style={{ animationDelay: "60ms" }}>
					<div className="flex h-full flex-col gap-[10px] rounded-[19px] bg-white p-[20px] sm:p-[24px]">
						<span className={`flex h-[40px] w-[40px] items-center justify-center rounded-full bg-[#F1F4F8] ${accentText}`}>
							<MailIcon className="h-[18px] w-[18px]" />
						</span>
						<p className="text-sm font-semibold text-[#141B2E]">{t("support.emailTitle")}</p>
						<p className="text-sm text-[#4B5468]">{t("support.emailBody")}</p>
						<a href={`mailto:${SUPPORT_EMAIL}`} className={`text-sm ${accentText} hover:underline`}>
							{SUPPORT_EMAIL}
						</a>
					</div>
				</div>

				<div className={`animate-fade-in-up ${gradientFrameClass(accent)}`} style={{ animationDelay: "120ms" }}>
					<div className="flex h-full flex-col gap-[10px] rounded-[19px] bg-white p-[20px] sm:p-[24px]">
						<p className="text-sm font-semibold text-[#141B2E]">{t("support.locationTitle")}</p>
						<p className="text-xs text-[#9AA3B2]">{t("support.addressLabel")}</p>
						<p className="text-sm text-[#4B5468]">{OFFICE_ADDRESS}</p>
						<div className="mt-[4px] overflow-hidden rounded-[14px] border border-[#EAEDF2]">
							<iframe
								title={t("support.mapTitle")}
								src={`https://maps.google.com/maps?q=${query}&z=16&output=embed`}
								className="h-[240px] w-full"
								loading="lazy"
							/>
						</div>
						<a
							href={`https://www.google.com/maps/search/?api=1&query=${query}`}
							target="_blank"
							rel="noopener noreferrer"
							className={`text-xs ${accentText} hover:underline`}
						>
							{t("support.openInMaps")}
						</a>
					</div>
				</div>
			</div>
		</div>
	);
}
