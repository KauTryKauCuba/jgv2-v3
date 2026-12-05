import { ageFromBirthYear } from "@jobgiga-app/api/shared/age";
import { formatSpokenLanguage } from "@jobgiga-app/api/shared/languages";
import { formatWorkPlaces } from "@jobgiga-app/api/shared/work-locations";
import { useTranslation } from "react-i18next";
import { RichTextContent } from "@/components/jobs/rich-text-content";
import { FileIcon } from "@/components/landing/icons";
import { orpc } from "@/utils/orpc";
import { optionLabel } from "./applicant-detail-modal";

// A jobseeker's full profile as an employer sees it — about, contact &
// personal, links, soft skills, work, education, certifications, languages
// and references. Shared by the applicant modal (application.applicantProfile)
// and Search talent (employer.talentProfile).
export type ApplicantProfileData = NonNullable<
	Awaited<ReturnType<typeof orpc.application.applicantProfile.call>>
>["profile"];

export function ApplicantProfileDetails({ profile: fullProfile }: { profile: ApplicantProfileData }) {
  const { t } = useTranslation("common");
  const age = ageFromBirthYear(fullProfile.birthYear);
  const workPlaces = formatWorkPlaces(fullProfile.preferredWorkPlaces);
  return (
    <>
      {fullProfile.bio && (
        <div>
          <p className="text-xs text-[#141B2E]">{t("applicants.modal.about")}</p>
          <RichTextContent html={fullProfile.bio} className="mt-[4px] text-xs text-[#4B5468]" />
        </div>
      )}

      <div>
        <p className="text-xs text-[#141B2E]">{t("applicants.modal.contactPersonal")}</p>
        <div className="mt-[10px] grid grid-cols-1 gap-x-[16px] gap-y-[10px] sm:grid-cols-2">
          {fullProfile.phone && (
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("applicants.modal.phone")}</p>
              <p className="text-xs text-[#141B2E]">{fullProfile.phone}</p>
            </div>
          )}
          {age !== null && (
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("applicants.modal.age")}</p>
              <p className="text-xs text-[#141B2E]">{age}</p>
            </div>
          )}
          {workPlaces && (
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("applicants.modal.preferredWorkLocation")}</p>
              <p className="text-xs text-[#141B2E]">{workPlaces}</p>
            </div>
          )}
          {fullProfile.gender && (
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("applicants.modal.gender")}</p>
              <p className="text-xs text-[#141B2E]">
                {optionLabel(t, "jobseekerOnboarding.options.gender", fullProfile.gender)}
              </p>
            </div>
          )}
          {fullProfile.maritalStatus && (
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("applicants.modal.maritalStatus")}</p>
              <p className="text-xs text-[#141B2E]">
                {optionLabel(t, "jobseekerOnboarding.options.maritalStatus", fullProfile.maritalStatus)}
              </p>
            </div>
          )}
          {fullProfile.nationality && (
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("applicants.modal.nationality")}</p>
              <p className="text-xs text-[#141B2E]">{fullProfile.nationality}</p>
            </div>
          )}
          <div>
            <p className="text-xs text-[#9AA3B2]">{t("applicants.modal.workAuthorization")}</p>
            <p className="text-xs text-[#141B2E]">
              {optionLabel(t, "landing.jobs.workAuthorizationType", fullProfile.workAuthorization)}
            </p>
          </div>
          {fullProfile.drivingLicense && (
            <div>
              <p className="text-xs text-[#9AA3B2]">{t("applicants.modal.drivingLicense")}</p>
              <p className="text-xs text-[#141B2E]">
                {optionLabel(t, "employerJobs.drivingLicenses", fullProfile.drivingLicense)}
              </p>
            </div>
          )}
        </div>
      </div>

      {(fullProfile.linkedinUrl || fullProfile.portfolioUrl || fullProfile.githubUrl) && (
        <div>
          <p className="text-xs text-[#141B2E]">{t("applicants.modal.links")}</p>
          <div className="mt-[6px] flex flex-wrap gap-[8px] text-xs">
            {fullProfile.linkedinUrl && (
              <a href={fullProfile.linkedinUrl} target="_blank" rel="noopener noreferrer" className="text-brand-teal-dark hover:underline">
                LinkedIn
              </a>
            )}
            {fullProfile.portfolioUrl && (
              <a href={fullProfile.portfolioUrl} target="_blank" rel="noopener noreferrer" className="text-brand-teal-dark hover:underline">
                {t("applicants.modal.portfolio")}
              </a>
            )}
            {fullProfile.githubUrl && (
              <a href={fullProfile.githubUrl} target="_blank" rel="noopener noreferrer" className="text-brand-teal-dark hover:underline">
                GitHub
              </a>
            )}
          </div>
        </div>
      )}

      {fullProfile.softSkills.length > 0 && (
        <div>
          <p className="text-xs text-[#141B2E]">{t("applicants.modal.softSkills")}</p>
          <div className="mt-[6px] flex flex-wrap gap-[6px]">
            {fullProfile.softSkills.map((skill) => (
              <span key={skill} className="rounded-full bg-brand-teal-dark px-[10px] py-[4px] text-xs text-white">
                {skill}
              </span>
            ))}
          </div>
        </div>
      )}

      {fullProfile.workExperiences.length > 0 && (
        <div>
          <p className="text-xs text-[#141B2E]">{t("applicants.modal.workExperience")}</p>
          <div className="mt-[8px] flex flex-col gap-[10px]">
            {fullProfile.workExperiences.map((exp) => (
              <div key={exp.id} className="rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]">
                <p className="text-xs text-[#141B2E]">{exp.title}</p>
                <p className="text-xs text-[#4B5468]">{exp.company}</p>
                <p className="mt-[2px] text-xs text-[#9AA3B2]">
                  {exp.startDate} – {exp.isCurrent ? t("form.present") : exp.endDate}
                </p>
                {exp.achievements && (
                  <RichTextContent html={exp.achievements} className="mt-[4px] text-xs text-[#4B5468]" />
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {fullProfile.education.length > 0 && (
        <div>
          <p className="text-xs text-[#141B2E]">{t("applicants.modal.education")}</p>
          <div className="mt-[8px] flex flex-col gap-[10px]">
            {fullProfile.education.map((edu) => (
              <div key={edu.id} className="rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]">
                <p className="text-xs text-[#141B2E]">
                  {optionLabel(t, "jobseekerOnboarding.options.qualification", edu.qualificationTier, "")}
                  {edu.fieldOfStudy ? ` — ${edu.fieldOfStudy}` : ""}
                </p>
                <p className="text-xs text-[#4B5468]">{edu.institution}</p>
                <p className="mt-[2px] text-xs text-[#9AA3B2]">
                  {[edu.graduationYear, edu.cgpa ? t("applicants.modal.cgpa", { cgpa: edu.cgpa }) : null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {fullProfile.certifications.length > 0 && (
        <div>
          <p className="text-xs text-[#141B2E]">{t("applicants.modal.certifications")}</p>
          <div className="mt-[8px] flex flex-col gap-[6px]">
            {fullProfile.certifications.map((cert) => (
              <div key={cert.id} className="flex items-center justify-between gap-[8px]">
                <p className="text-xs text-[#141B2E]">
                  {cert.name}
                  {cert.issuer ? ` · ${cert.issuer}` : ""}
                  {cert.year ? ` · ${cert.year}` : ""}
                </p>
                {cert.fileUrl && (
                  <a
                    href={cert.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 text-xs text-brand-teal-dark hover:underline"
                  >
                    {t("applicants.modal.viewFile")}
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {fullProfile.languages.length > 0 && (
        <div>
          <p className="text-xs text-[#141B2E]">{t("applicants.modal.languages")}</p>
          <div className="mt-[6px] flex flex-wrap gap-[6px]">
            {fullProfile.languages.map((lang) => (
              <span key={lang.id} className="rounded-full bg-[#F1F4F8] px-[10px] py-[4px] text-xs text-[#141B2E]">
                {t("applicants.modal.languageLevels", {
                  language: formatSpokenLanguage(lang.language, lang.dialects),
                  spoken: optionLabel(t, "landing.jobs.languageLevel", lang.spokenLevel),
                  written: optionLabel(t, "landing.jobs.languageLevel", lang.writtenLevel),
                })}
              </span>
            ))}
          </div>
        </div>
      )}

      {fullProfile.references.length > 0 && (
        <div>
          <p className="text-xs text-[#141B2E]">{t("applicants.modal.references")}</p>
          <div className="mt-[8px] flex flex-col gap-[8px]">
            {fullProfile.references.map((ref) => (
              <div key={ref.id} className="text-xs text-[#141B2E]">
                <p>
                  {ref.fullName}
                  {ref.jobTitle || ref.company ? ` · ${[ref.jobTitle, ref.company].filter(Boolean).join(", ")}` : ""}
                </p>
                {(ref.phone || ref.email) && (
                  <p className="text-[#4B5468]">{[ref.phone, ref.email].filter(Boolean).join(" · ")}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
