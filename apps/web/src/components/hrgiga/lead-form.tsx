import { EMPLOYEE_BANDS, type EmployeeBand, HR_METHODS, HR_MODULES, PARTNERSHIP_TYPES, type PartnershipType } from "@jobgiga-app/api/shared/leads";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dropdown } from "@/components/landing/dropdown";
import { Field } from "@/components/landing/field";
import { CheckCircleIcon, CheckIcon } from "@/components/landing/icons";
import { gradientFrameClass, inputClass, textareaClass } from "@/lib/landing/form-styles";
import { orpc } from "@/utils/orpc";

type Kind = "demo" | "partnership";
// v1's dial codes.
const COUNTRY_CODES = ["+60", "+65", "+62", "+66", "+63", "+84", "+673", "+91", "+86", "+852", "+81", "+82", "+61", "+44", "+1", "+971", "+966"];
const EMPTY = { firstName: "", lastName: "", fullName: "", email: "", phone: "", company: "", website: "", jobTitle: "", hrOther: "", partnershipOther: "", message: "" };
const quiet = { meta: { suppressErrorToast: true } };

/** v1's two HRGiga forms: ask for a demo, or to become a partner. They land in Superadmin → Leads. */
export function LeadForm() {
	const { t, i18n } = useTranslation("common");
	const [kind, setKind] = useState<Kind>("demo");
	const [form, setForm] = useState(EMPTY);
	const [code, setCode] = useState("+60");
	const [band, setBand] = useState<EmployeeBand | "">("");
	const [method, setMethod] = useState("");
	const [modules, setModules] = useState<string[]>([]);
	const [kinds, setKinds] = useState<PartnershipType[]>([]);
	const [consentContact, setConsentContact] = useState(false);
	const [consentPrivacy, setConsentPrivacy] = useState(false);
	const demo = useMutation({ ...orpc.salesInquiry.requestDemo.mutationOptions(), ...quiet });
	const partner = useMutation({ ...orpc.salesInquiry.submitPartnership.mutationOptions(), ...quiet });
	const active = kind === "demo" ? demo : partner;
	const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
	const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
	const input = inputClass("teal");

	const shared = form.email.trim() && form.phone.trim() && form.company.trim();
	const ready =
		kind === "demo"
			? shared && form.firstName.trim() && form.lastName.trim() && band && method && (method !== "Other" || form.hrOther.trim())
			: shared &&
				form.fullName.trim() &&
				form.jobTitle.trim() &&
				kinds.length > 0 &&
				(!kinds.includes("others") || form.partnershipOther.trim()) &&
				consentContact &&
				consentPrivacy;

	function submit(e: React.FormEvent) {
		e.preventDefault();
		if (!ready || active.isPending) return;
		const common = {
			email: form.email,
			companyName: form.company,
			phoneCountryCode: code,
			phone: form.phone,
			message: form.message || undefined,
			sourcePage: "/hrgiga",
			locale: i18n.resolvedLanguage,
		};
		if (kind === "demo" && band) {
			demo.mutate({
				...common,
				firstName: form.firstName,
				lastName: form.lastName,
				jobTitle: form.jobTitle || undefined,
				employeeCountBand: band,
				hrManagementMethod: method,
				hrManagementOther: method === "Other" ? form.hrOther : undefined,
				modulesInterested: modules.length > 0 ? modules : undefined,
			});
		} else if (kind === "partnership") {
			partner.mutate({
				...common,
				fullName: form.fullName,
				jobTitle: form.jobTitle,
				companyWebsite: form.website || undefined,
				partnershipTypes: kinds,
				partnershipOtherNote: kinds.includes("others") ? form.partnershipOther : undefined,
				consentContact: true,
				consentPrivacy: true,
			});
		}
	}

	if (active.isSuccess) {
		return (
			<div className={`mx-auto max-w-[560px] ${gradientFrameClass("teal")}`}>
				<div className="flex flex-col items-center rounded-[19px] bg-white p-[32px] text-center">
					<CheckCircleIcon className="h-[32px] w-[32px] text-brand-teal-dark" />
					<p className="mt-[12px] text-base font-semibold text-[#141B2E]">{t("leads.thanksTitle")}</p>
					<p className="mt-[6px] text-sm text-[#4B5468]">{t(`leads.thanks.${kind}`)}</p>
				</div>
			</div>
		);
	}

	return (
		<form onSubmit={submit} className={`mx-auto max-w-[720px] text-left ${gradientFrameClass("teal")}`}>
			<div className="rounded-[19px] bg-white p-[18px] sm:p-[28px]">
				<div role="tablist" className="mx-auto mb-[20px] grid w-full max-w-[380px] grid-cols-2 gap-[4px] rounded-full bg-[#F1F4F8] p-[4px]">
					{(["demo", "partnership"] as const).map((key) => (
						<button
							key={key}
							type="button"
							role="tab"
							aria-selected={key === kind}
							onClick={() => setKind(key)}
							className="rounded-full px-[14px] py-[8px] text-sm text-[#4B5468] aria-selected:bg-white aria-selected:text-[#141B2E] aria-selected:shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
						>
							{t(`leads.tabs.${key}`)}
						</button>
					))}
				</div>
				<div data-db={`leads.${kind}`} className="grid grid-cols-1 gap-[12px] sm:grid-cols-2">
					{kind === "demo" ? (
						<>
							<Field label={t("leads.firstName")} htmlFor="ld-first" required>
								<input id="ld-first" autoComplete="given-name" value={form.firstName} onChange={set("firstName")} maxLength={100} className={input} />
							</Field>
							<Field label={t("leads.lastName")} htmlFor="ld-last" required>
								<input id="ld-last" autoComplete="family-name" value={form.lastName} onChange={set("lastName")} maxLength={100} className={input} />
							</Field>
						</>
					) : (
						<Field label={t("leads.fullName")} htmlFor="ld-name" required className="sm:col-span-2">
							<input id="ld-name" autoComplete="name" value={form.fullName} onChange={set("fullName")} maxLength={200} className={input} />
						</Field>
					)}
					<Field label={t("leads.workEmail")} htmlFor="ld-email" required>
						<input id="ld-email" type="email" autoComplete="email" value={form.email} onChange={set("email")} maxLength={254} className={input} />
					</Field>
					<Field label={t("leads.phone")} htmlFor="ld-phone" required>
						<div className="grid grid-cols-[96px_1fr] gap-[8px]">
							<Dropdown label={t("leads.countryCode")} value={code} onChange={setCode} options={COUNTRY_CODES.map((value) => ({ value, label: value }))} />
							<input id="ld-phone" type="tel" autoComplete="tel-national" value={form.phone} onChange={set("phone")} maxLength={30} className={input} />
						</div>
					</Field>
					<Field label={t("leads.company")} htmlFor="ld-company" required>
						<input id="ld-company" autoComplete="organization" value={form.company} onChange={set("company")} maxLength={200} className={input} />
					</Field>
					<Field label={t("leads.jobTitle")} htmlFor="ld-job" required={kind === "partnership"}>
						<input id="ld-job" autoComplete="organization-title" value={form.jobTitle} onChange={set("jobTitle")} maxLength={200} className={input} />
					</Field>

					{kind === "demo" ? (
						<>
							<Field label={t("leads.employees")} htmlFor="ld-band" required>
								<Dropdown
									id="ld-band"
									label={t("leads.employees")}
									value={band}
									onChange={setBand}
									options={[{ value: "" as const, label: t("leads.choose") }, ...EMPLOYEE_BANDS.map((value) => ({ value, label: value }))]}
								/>
							</Field>
							<Field label={t("leads.hrToday")} htmlFor="ld-method" required>
								<Dropdown
									id="ld-method"
									label={t("leads.hrToday")}
									value={method}
									onChange={setMethod}
									options={[{ value: "", label: t("leads.choose") }, ...HR_METHODS.map((value) => ({ value, label: t(`leads.hrMethods.${value}`, { defaultValue: value }) }))]}
								/>
							</Field>
							{method === "Other" && (
								<Field label={t("leads.hrOther")} htmlFor="ld-other" required className="sm:col-span-2">
									<input id="ld-other" value={form.hrOther} onChange={set("hrOther")} maxLength={200} className={input} />
								</Field>
							)}
							<Field label={t("leads.modules")} htmlFor="ld-modules" className="sm:col-span-2">
								<div className="flex flex-wrap gap-[6px]">
									{HR_MODULES.map((name) => (
										<button
											key={name}
											type="button"
											aria-pressed={modules.includes(name)}
											onClick={() => setModules(toggle(modules, name))}
											className="flex items-center gap-[6px] rounded-full border border-black/[0.1] px-[14px] py-[7px] text-sm text-[#4B5468] hover:bg-black/[0.02] aria-pressed:border-brand-teal-dark aria-pressed:bg-brand-teal-soft aria-pressed:text-brand-teal-dark"
										>
											{modules.includes(name) && <CheckIcon className="h-[10px] w-[10px]" />}
											{t(`leads.hrModules.${name}`, { defaultValue: name })}
										</button>
									))}
								</div>
							</Field>
						</>
					) : (
						<>
							<Field label={t("leads.website")} htmlFor="ld-website" className="sm:col-span-2">
								<input id="ld-website" autoComplete="url" value={form.website} onChange={set("website")} maxLength={500} placeholder="https://" className={input} />
							</Field>
							<Field label={t("leads.partnership")} htmlFor="ld-kinds" required className="sm:col-span-2">
								<div className="flex flex-wrap gap-[6px]">
									{PARTNERSHIP_TYPES.map((value) => (
										<button
											key={value}
											type="button"
											aria-pressed={kinds.includes(value)}
											onClick={() => setKinds(toggle(kinds, value))}
											className="flex items-center gap-[6px] rounded-full border border-black/[0.1] px-[14px] py-[7px] text-sm text-[#4B5468] hover:bg-black/[0.02] aria-pressed:border-brand-teal-dark aria-pressed:bg-brand-teal-soft aria-pressed:text-brand-teal-dark"
										>
											{kinds.includes(value) && <CheckIcon className="h-[10px] w-[10px]" />}
											{t(`leads.partnershipTypes.${value}`)}
										</button>
									))}
								</div>
							</Field>
							{kinds.includes("others") && (
								<Field label={t("leads.partnershipOther")} htmlFor="ld-kind-other" required className="sm:col-span-2">
									<input id="ld-kind-other" value={form.partnershipOther} onChange={set("partnershipOther")} maxLength={500} className={input} />
								</Field>
							)}
						</>
					)}
					<Field label={t("leads.message")} htmlFor="ld-message" className="sm:col-span-2">
						<textarea id="ld-message" value={form.message} onChange={set("message")} rows={3} maxLength={2000} className={textareaClass("teal")} />
					</Field>
				</div>

				{kind === "partnership" && (
					<div className="mt-[14px] flex flex-col gap-[8px] text-xs text-[#4B5468]">
						<label className="flex items-start gap-[8px]">
							<input type="checkbox" className="mt-[2px]" checked={consentContact} onChange={(e) => setConsentContact(e.target.checked)} />
							{t("leads.consentContact")}
						</label>
						<label className="flex items-start gap-[8px]">
							<input type="checkbox" className="mt-[2px]" checked={consentPrivacy} onChange={(e) => setConsentPrivacy(e.target.checked)} />
							<span>
								{t("leads.consentPrivacy")}{" "}
								<Link to="/employer/privacy" target="_blank" className="text-brand-teal-dark hover:underline">
									{t("leads.privacyPolicy")}
								</Link>
							</span>
						</label>
					</div>
				)}
				{active.isError && <p className="mt-[12px] text-xs text-red-500">{active.error.message}</p>}
				<button
					type="submit"
					disabled={!ready || active.isPending}
					className="mt-[20px] flex h-[42px] w-full items-center justify-center rounded-full bg-brand-teal-dark text-sm text-white hover:opacity-90 disabled:opacity-60"
				>
					{t(active.isPending ? "leads.sending" : `leads.submit.${kind}`)}
				</button>
				{kind === "demo" && <p className="mt-[10px] text-center text-xs text-[#9AA3B2]">{t("leads.demoConsent")}</p>}
			</div>
		</form>
	);
}
