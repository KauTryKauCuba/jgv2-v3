// The redesign's src/components/EmployerOnboardingForm.tsx (the company
// onboarding form — and later Company Profile / My Profile), ported. Same UI
// and behaviour; changed for v3's stack: TanStack Router, the data layer
// follows v1 (TanStack Query mutations over the oRPC client instead of the
// redesign's fetch calls), v3 import paths, useEffectEvent from
// @/hooks/use-effect-event (React 19.1), and photos resized in the browser
// before upload (the redesign's server used sharp — see lib/resize-image.ts).
import type { AddressSuggestion } from "@jobgiga-app/api/lib/geo/address-search";
import type { PostcodeMatch } from "@jobgiga-app/api/lib/geo/postcodes";
import { areaAfterRoad, extractRoad, splitPostcode, titleCase } from "@jobgiga-app/api/shared/address-text";
import {
  AWARD_TITLE_MAX,
  DRESS_CODES,
  FACILITIES,
  FACILITY_MAX,
  LEADER_FIELD_MAX,
  MAX_AWARDS,
  MAX_CUSTOM_FACILITIES,
  MAX_GALLERY_PHOTOS,
  MAX_LEADERS,
  facilityProblem,
  isKnownFacility,
  normalizeFacility,
  type Award,
  type DressCode,
  type Facility,
  type Leader,
} from "@jobgiga-app/api/shared/company-workplace";
import type { EmployerAddress, EmployerProfile } from "@jobgiga-app/api/shared/employer-profile";
import { INDUSTRIES } from "@jobgiga-app/api/shared/industries";
import { defaultJobAddress } from "@jobgiga-app/api/shared/job-address";
import { COMPANY_BENEFITS } from "@jobgiga-app/api/shared/job-posting-options";
import { MALAYSIA_STATES } from "@jobgiga-app/api/shared/malaysia";
import { isValidMalaysianPhone } from "@jobgiga-app/api/shared/phone";
import { CONTACT_ROLES, POSITIONS } from "@jobgiga-app/api/shared/positions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CompanyBadgesCard } from "@/components/companies/company-badges-card";
import { CompanyBanner } from "@/components/companies/company-banner";
import { AddressSearchInput } from "@/components/form/address-search-input";
import { ChecklistDoneBadge } from "@/components/form/checklist-done-badge";
import { InlineIllustration } from "@/components/form/inline-illustration";
import { PhoneInput } from "@/components/form/phone-input";
import { PhoneVerifiedAvatarBadge } from "@/components/form/phone-verified-avatar-badge";
import { RichTextEditor } from "@/components/form/rich-text-editor";
import { useRegisterUnsavedChangesGuard } from "@/components/form/unsaved-changes-guard";
import { Dropdown } from "@/components/landing/dropdown";
import { Field } from "@/components/landing/field";
import { CheckIcon, ChevronDownIcon, PencilIcon, PlusIcon, UserIcon, XIcon } from "@/components/landing/icons";
import { Modal } from "@/components/landing/modal";
import { SiriOrb } from "@/components/landing/siri-orb";
import { VerifiedBadgeIcon } from "@/components/landing/verified-badge";
import { useDraftName } from "@/components/onboarding/draft-name-context";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useEffectEvent } from "@/hooks/use-effect-event";
import type { BadgeKey } from "@/lib/companies/badges";
import { gradientFrameClass, inputClass as formInputClass } from "@/lib/landing/form-styles";
import { resizeImageFile, resizeImageToDataUrl } from "@/lib/resize-image";
import { forgetReferralCode, readReferralCode } from "@/lib/referral-code";
import { client, orpc } from "@/utils/orpc";

const OTHER_POSITION = "__other__" as const;

const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-500", "500+"] as const;
const COMPANY_TYPES = ["Startup", "SME", "MNC", "GLC", "Government"] as const;
// Shared with Post a job (POSTING_BENEFITS adds EPF/SOCSO/EIS on top).
const SUGGESTED_BENEFITS = COMPANY_BENEFITS;
// Suggested benefits shown before "Show all".
const BENEFITS_SHOWN_FIRST = 8;
const CURRENT_YEAR = new Date().getFullYear();

// `key` is client-only (React list identity / draft round-tripping) — the
// server assigns its own row id on save, since the whole list is replaced
// wholesale rather than diffed (see /api/employer/profile).
type AddressEntry = {
  key: string;
  label: string;
  addressLine1: string;
  addressLine2: string;
  // Optional neighbourhood, e.g. "Bangsar South" (missing from older drafts).
  area?: string;
  city: string;
  state: (typeof MALAYSIA_STATES)[number] | "";
  postcode: string;
  // The address new job postings start with — see jobDefaultKey below.
  isJobDefault?: boolean;
};

// `key` doubles as the inputs' id/htmlFor, so the address rendered on first
// load needs a fixed one — a random key would differ between the server
// render and hydration. Addresses added later (client-only) can be random.
function blankAddress(label = "", key = Math.random().toString(36).slice(2)): AddressEntry {
  return {
    key,
    label,
    addressLine1: "",
    addressLine2: "",
    area: "",
    city: "",
    state: "",
    postcode: "",
  };
}

function addressFromSaved(address: EmployerAddress): AddressEntry {
  return {
    key: address.id,
    label: address.label,
    addressLine1: address.addressLine1,
    addressLine2: address.addressLine2 ?? "",
    area: address.area ?? "",
    city: address.city,
    state: MALAYSIA_STATES.find((s) => s === address.state) ?? "",
    postcode: address.postcode,
    isJobDefault: address.isJobDefault,
  };
}

function isCompleteAddress(a: AddressEntry) {
  return (
    a.label.trim().length > 0 &&
    a.addressLine1.trim().length > 0 &&
    a.city.trim().length > 0 &&
    a.state.length > 0 &&
    /^\d{5}$/.test(a.postcode.trim())
  );
}

function isValidFoundedYear(value: string) {
  if (value.trim() === "") return true;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1800 && n <= CURRENT_YEAR;
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function isValidOptionalEmail(value: string) {
  return value.trim() === "" || isValidEmail(value);
}

function isValidOptionalPhone(value: string) {
  return value.trim() === "" || isValidMalaysianPhone(value);
}

const AVATAR_ACCEPT = "image/*";
const AVATAR_MAX_BYTES = 3 * 1024 * 1024;
const LOGO_ACCEPT = "image/*";
const LOGO_MAX_BYTES = 3 * 1024 * 1024;
// A phone photo straight off the camera fits; the server shrinks it to a
// light 1500x500 WebP anyway.
const BANNER_MAX_BYTES = 8 * 1024 * 1024;

// Year kept as typed text while editing; converted to a number on save.
type AwardEntry = { title: string; year: string };

function awardsFromSaved(awards: Award[] | undefined): AwardEntry[] {
  return (awards ?? []).map((a) => ({ title: a.title, year: a.year ? String(a.year) : "" }));
}

function isValidAwardYear(value: string) {
  if (value.trim() === "") return true;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1900 && n <= CURRENT_YEAR;
}

// How each kind of company-profile photo is stored (the redesign's server
// did this with sharp): gallery photos keep their shape, just made web-sized;
// leadership photos are square headshots.
const PHOTO_SIZES = {
  gallery: { width: 1600, height: 1600, fit: "inside" },
  leader: { width: 400, height: 400, fit: "cover" },
} as const;

/** Uploads one profile photo straight away (see employer.uploadPhoto) and returns its URL. */
async function uploadProfilePhoto(kind: "gallery" | "leader", file: File, unreadableMessage: string): Promise<string> {
  let image: File;
  try {
    image = await resizeImageFile(file, PHOTO_SIZES[kind]);
  } catch {
    throw new Error(unreadableMessage);
  }
  const { url } = await client.employer.uploadPhoto({ kind, image });
  return url;
}

const cardClass = gradientFrameClass("teal");
const inputClass = formInputClass("teal");

type DraftData = {
  avatarUrl: string | null;
  contactName: string;
  contactRole: (typeof CONTACT_ROLES)[number] | "";
  contactPosition: string;
  contactPhone: string;
  contactEmail: string;
  companyName: string;
  ssmNumber: string;
  industry: string;
  industryCategory: (typeof INDUSTRIES)[number] | "";
  companySize: (typeof COMPANY_SIZES)[number] | "";
  addresses: AddressEntry[];
  companyDescription: string;
  websiteUrl: string;
  companyEmail: string;
  companyPhone: string;
  companyLinkedin: string;
  companyFacebook: string;
  companyInstagram: string;
  foundedYear: string;
  companyType: (typeof COMPANY_TYPES)[number] | "";
  logoUrl: string | null;
  officePhotoUrl: string | null;
  // Saved by the draft route as soon as they're picked, so a refresh keeps them.
  bannerUrl: string | null;
  ssmDocumentUrl: string | null;
  recentNews: { title: string; url: string }[];
  benefits: string[];
  // The workplace (see company-workplace.ts) — photos are already-uploaded URLs.
  galleryPhotos: string[];
  facilities: Facility[];
  dressCode: DressCode | "";
  awards: AwardEntry[];
  leaders: Leader[];
  // Whether "Fill with AI" has actually completed for the current company
  // name — persisted explicitly rather than inferred from which other
  // fields happen to be non-empty, so resuming this draft later can restore
  // the exact same locked/"Edit"-button state a completed lookup leaves
  // behind, instead of falling back to the ambiguous "ran or just typed by
  // hand?" guess.
  hasConfirmedCompanyName: boolean;
};

export function EmployerOnboardingForm({
  mode = "onboarding",
  initialProfile,
  initialAddresses,
  initialAvatarUrl,
  initialContactEmail,
  initialDraft,
  only,
  sidebarSlot,
  earnedBadges,
  createNew = false,
  initialPhoneStatus,
}: {
  // Whether the phone the form starts with is verified (from the server), so
  // it shows correctly on the first frame instead of loading in.
  initialPhoneStatus?: { canVerify: boolean; verified: boolean };
  mode?: "onboarding" | "edit";
  // "Add a company": an existing employer registering another company —
  // onboarding layout, but never touches the onboarding draft and asks the
  // server to create a new company rather than update the current one.
  createNew?: boolean;
  initialProfile?: EmployerProfile;
  initialAddresses?: EmployerAddress[];
  initialAvatarUrl?: string | null;
  initialContactEmail?: string;
  initialDraft?: Partial<DraftData> | null;
  only?: "contact" | "company";
  // Rendered next to "About you", splitting its flex-[3] evenly into
  // flex-[1.5]/flex-[1.5] — lets the My Profile page's AiUsageCard sit
  // beside the contact card instead of stacked in its own row below, while
  // keeping the required-fields checklist (flex-[1], rendered further down
  // unconditionally) the same width it has on the Company Profile page.
  sidebarSlot?: React.ReactNode;
  // Company Profile page only — rendered as the first card in the company
  // column, above "Company name", so it sits in the same flex row as the
  // required-fields checklist sidebar and both start at the same height
  // instead of the checklist starting lower than a badges card rendered
  // separately above this whole form.
  earnedBadges?: Record<BadgeKey, Date | undefined>;
} = {}) {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const saveDraftMutation = useMutation(orpc.employer.saveDraft.mutationOptions());
  const lookupCompanyMutation = useMutation(orpc.employer.lookupCompany.mutationOptions());
  const saveProfileMutation = useMutation(orpc.employer.saveProfile.mutationOptions());
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  // Both sections (My Profile's contact fields, Company Profile's company
  // fields) are always editable in edit mode — unsaved work is detected by
  // dirtiness (isContactDirty / isCompanyDirty below), not an editing toggle.

  // Same "intercept sidebar navigation" pattern as Post a Job's unsaved-work
  // guard and the jobseeker profile form — making changes here without
  // saving prompts a confirm dialog instead of silently discarding edits.
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [pendingProceed, setPendingProceed] = useState<(() => void) | null>(null);
  // Shown once, right after onboarding (or "Add a company") finishes saving
  // — same "you're all set" moment the jobseeker side already has.
  const [showFinishSuccess, setShowFinishSuccess] = useState(false);
  function guardNavigation(proceed: () => void) {
    if (mode === "edit" && (isContactDirty || isCompanyDirty)) {
      setPendingProceed(() => proceed);
      setShowLeaveConfirm(true);
    } else {
      proceed();
    }
  }
  async function saveAndLeave() {
    setShowLeaveConfirm(false);
    const saved = await handleSubmit();
    if (saved) {
      pendingProceed?.();
      setPendingProceed(null);
    }
  }
  function discardAndLeave() {
    setShowLeaveConfirm(false);
    pendingProceed?.();
    setPendingProceed(null);
  }
  // This form is rendered as `children` *inside* EmployerDashboardShell
  // (edit mode) — its sidebar sits above this component in the tree, so a
  // context Provider rendered here could never reach it. Registers into the
  // shell's own UnsavedChangesGuardBoundary instead (see that file for why).
  useRegisterUnsavedChangesGuard(guardNavigation);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(
    initialProfile?.avatarUrl ?? initialDraft?.avatarUrl ?? initialAvatarUrl ?? null,
  );
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const [contactName, setContactName] = useState(initialProfile?.contactName ?? initialDraft?.contactName ?? "");
  const draftContext = useDraftName();
  const setDraftName = draftContext?.setDraftName;
  useEffect(() => {
    setDraftName?.(contactName);
  }, [contactName, setDraftName]);
  const setDraftAvatarUrl = draftContext?.setDraftAvatarUrl;
  useEffect(() => {
    setDraftAvatarUrl?.(avatarUrl);
  }, [avatarUrl, setDraftAvatarUrl]);
  const [contactRole, setContactRole] = useState<(typeof CONTACT_ROLES)[number] | "">(
    (initialProfile?.contactRole as (typeof CONTACT_ROLES)[number] | undefined) ??
      initialDraft?.contactRole ??
      "",
  );
  // Position is stored as one plain string (`contactPosition`), but picked
  // via a searchable standardized list + an "Other" free-text fallback — the
  // split only exists in this component's own state, not persisted as two
  // fields, so editing an existing custom ("Other") value still round-trips.
  const initialContactPositionValue = initialProfile?.contactPosition ?? initialDraft?.contactPosition ?? "";
  const [contactPositionChoice, setContactPositionChoice] = useState<(typeof POSITIONS)[number] | "" | "__other__">(
    () => {
      if (!initialContactPositionValue) return "";
      return (POSITIONS as readonly string[]).includes(initialContactPositionValue)
        ? (initialContactPositionValue as (typeof POSITIONS)[number])
        : OTHER_POSITION;
    },
  );
  const [contactPositionOther, setContactPositionOther] = useState(
    contactPositionChoice === OTHER_POSITION ? initialContactPositionValue : "",
  );
  const contactPosition = contactPositionChoice === OTHER_POSITION ? contactPositionOther : contactPositionChoice;
  const [contactPhone, setContactPhone] = useState(initialProfile?.contactPhone ?? initialDraft?.contactPhone ?? "");
  // Whether the number in the phone field is verified — shown as a seal on the avatar
  // here, and (during onboarding) on the navbar's avatar too.
  const [phoneVerified, setPhoneVerified] = useState(initialPhoneStatus?.verified ?? false);
  const setDraftPhoneVerified = draftContext?.setDraftPhoneVerified;
  useEffect(() => {
    setDraftPhoneVerified?.(phoneVerified);
  }, [phoneVerified, setDraftPhoneVerified]);
  const [contactEmail] = useState(
    initialProfile?.contactEmail ?? initialDraft?.contactEmail ?? initialContactEmail ?? "",
  );
  // Snapshot of the values the contact section loaded with, so edits to the
  // always-editable fields can still be detected for the leave-confirm guard.
  const initialContactSnapshot = useRef({ avatarUrl, contactName, contactRole, contactPosition, contactPhone });
  const isContactDirty =
    avatarUrl !== initialContactSnapshot.current.avatarUrl ||
    contactName !== initialContactSnapshot.current.contactName ||
    contactRole !== initialContactSnapshot.current.contactRole ||
    contactPosition !== initialContactSnapshot.current.contactPosition ||
    contactPhone !== initialContactSnapshot.current.contactPhone;
  const [companyName, setCompanyName] = useState(initialProfile?.companyName ?? initialDraft?.companyName ?? "");
  const [ssmNumber, setSsmNumber] = useState(initialProfile?.ssmNumber ?? initialDraft?.ssmNumber ?? "");
  const [industry, setIndustry] = useState(initialProfile?.industry ?? initialDraft?.industry ?? "");
  // Standardized alongside the free-text `industry` above (kept as-is) so it
  // can be compared 1:1 against jobseekerProfiles.preferredIndustry and
  // jobPostings.industry, which already use this same INDUSTRIES list.
  const [industryCategory, setIndustryCategory] = useState<(typeof INDUSTRIES)[number] | "">(
    INDUSTRIES.find((i) => i === initialProfile?.industryCategory) ??
      INDUSTRIES.find((i) => i === initialDraft?.industryCategory) ??
      "",
  );
  // Starts unpicked (and required) — a pre-selected "1-10" let a big company
  // finish onboarding as a tiny one without ever noticing.
  const [companySize, setCompanySize] = useState<(typeof COMPANY_SIZES)[number] | "">(
    (initialProfile?.companySize as (typeof COMPANY_SIZES)[number] | undefined) ??
      initialDraft?.companySize ??
      "",
  );
  const [addresses, setAddresses] = useState<AddressEntry[]>(
    initialAddresses?.length
      ? initialAddresses.map(addressFromSaved)
      : (initialDraft?.addresses?.length ? initialDraft.addresses : [blankAddress(t("employerOnboarding.headquarters"), "address-initial")]),
  );

  function addAddress() {
    setAddresses((prev) => [...prev, blankAddress()]);
  }
  function removeAddress(key: string) {
    setAddresses((prev) => (prev.length > 1 ? prev.filter((a) => a.key !== key) : prev));
  }
  function updateAddress(key: string, patch: Partial<Omit<AddressEntry, "key">>) {
    setAddresses((prev) => prev.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  }
  function setJobDefault(key: string) {
    setAddresses((prev) => prev.map((a) => ({ ...a, isJobDefault: a.key === key })));
  }

  // Postcode → town and state. A full 5-digit postcode is looked up (results
  // cached per postcode) and fills in the state, plus the city unless the
  // employer typed their own.
  const postcodeCache = useRef(new Map<string, PostcodeMatch[]>());
  const [postcodeResults, setPostcodeResults] = useState<Record<string, { postcode: string; matches: PostcodeMatch[] }>>(
    {},
  );
  // address key → the city/area these lookups last filled in, so a later
  // change can replace them without ever touching what was typed by hand.
  const autoFilledCity = useRef<Record<string, string>>({});
  const autoFilledArea = useRef<Record<string, string>>({});

  function handlePostcodeChange(key: string, raw: string) {
    const postcode = raw.replace(/\D/g, "").slice(0, 5);
    updateAddress(key, { postcode });
    if (postcode.length === 5) void fillFromPostcode(key, postcode);
  }

  async function fillFromPostcode(key: string, postcode: string) {
    let matches = postcodeCache.current.get(postcode);
    if (!matches) {
      try {
        const data = await queryClient.fetchQuery(orpc.geo.postcode.queryOptions({ input: { postcode } }));
        matches = Array.isArray(data?.matches) ? (data.matches as PostcodeMatch[]) : [];
      } catch {
        return; // Offline — the employer can still fill these in by hand.
      }
      postcodeCache.current.set(postcode, matches);
    }
    setPostcodeResults((prev) => ({ ...prev, [key]: { postcode, matches } }));
    if (matches.length === 0) return;
    const [first] = matches;
    // Read once, outside the updater — React may run an updater twice, and
    // the second run must see the same "was this city ours?" answer.
    const previousAutoCity = autoFilledCity.current[key];
    setAddresses((prev) =>
      prev.map((a) => {
        // Skipped if the postcode changed again while this was looking up.
        if (a.key !== key || a.postcode !== postcode) return a;
        const cityIsOurs = !a.city.trim() || a.city === previousAutoCity;
        if (cityIsOurs) autoFilledCity.current[key] = first.city;
        return { ...a, city: cityIsOurs ? first.city : a.city, state: first.state };
      }),
    );
  }

  // Street address + postcode → area (e.g. "Jalan Kerinchi", 59200 →
  // "Bangsar South"), looked up once both are filled in and typing pauses.
  // Only fills an empty area or one it filled itself. Addresses as they first
  // load (an existing profile, a resumed draft) are left alone until edited,
  // so opening the page never changes anything by itself.
  const areaLookedUp = useRef<Record<string, string> | null>(null);
  const [areaLookupKeys, setAreaLookupKeys] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const signature = (a: AddressEntry) => `${a.addressLine1.trim().toLowerCase()}|${a.postcode}`;
    if (!areaLookedUp.current) {
      areaLookedUp.current = Object.fromEntries(addresses.map((a) => [a.key, signature(a)]));
      return;
    }
    const timeout = setTimeout(() => {
      for (const a of addresses) {
        const street = a.addressLine1.trim();
        if (!street || !/^\d{5}$/.test(a.postcode)) continue;
        const sig = signature(a);
        if (areaLookedUp.current?.[a.key] === sig) continue;
        const areaIsOurs = !a.area?.trim() || a.area === autoFilledArea.current[a.key];
        if (!areaIsOurs) continue;
        areaLookedUp.current![a.key] = sig;
        void fillAreaFromAddress(a.key, street, a.postcode, sig);
      }
    }, 800);
    return () => clearTimeout(timeout);
  }, [addresses]);

  // A picked address suggestion fills in the whole address at once. What was
  // typed around the road is kept: the unit/lot/building before it ("no. 1
  // lot 4139", "Menara Test") stays in front, and a neighbourhood typed after
  // it ("kampung sungai pinang dalam") is used as the area.
  function pickAddressSuggestion(key: string, s: AddressSuggestion, typed: string) {
    const parts = extractRoad(splitPostcode(typed).rest);
    const houseNumber = parts
      ? parts.before
      : typed.match(/^\s*((?:no\.?\s*)?[a-z]?\d[\w-/]*)\s*,?\s+/i)?.[1];
    // Not repeated when the suggestion is itself "Building, Road".
    const keepPrefix =
      !!houseNumber && !/^\d/.test(s.addressLine1) && !s.addressLine1.toLowerCase().startsWith(houseNumber.toLowerCase());
    const addressLine1 = keepPrefix ? `${houseNumber}, ${s.addressLine1}` : s.addressLine1;
    const typedArea = parts ? areaAfterRoad(parts.after) : null;
    const area =
      typedArea && typedArea.toLowerCase() !== s.city.toLowerCase() ? titleCase(typedArea) : (s.area ?? "");
    autoFilledCity.current[key] = s.city;
    autoFilledArea.current[key] = area;
    // Already complete — the street + postcode area lookup has nothing to add.
    if (areaLookedUp.current) areaLookedUp.current[key] = `${addressLine1.trim().toLowerCase()}|${s.postcode}`;
    setPostcodeResults((prev) => ({ ...prev, [key]: { postcode: s.postcode, matches: [{ city: s.city, state: s.state }] } }));
    updateAddress(key, { addressLine1, postcode: s.postcode, city: s.city, state: s.state, area });
  }

  // A whole address typed into the street field ("…, 41400 klang selangor")
  // without picking a suggestion is split into the fields: the postcode moves
  // to Postcode (which fills in the city and state), a neighbourhood named
  // after the road to Area (if that's empty), and the town/state at the end
  // — now in their own fields — are dropped from the street line.
  function splitPastedAddress(key: string) {
    const address = addresses.find((a) => a.key === key);
    if (!address) return;
    const { rest, postcode } = splitPostcode(address.addressLine1);
    if (!postcode) return;
    const parts = extractRoad(rest);
    const typedArea = parts ? areaAfterRoad(parts.after) : null;
    const moveArea = !!typedArea && !address.area?.trim();
    updateAddress(key, {
      addressLine1: moveArea && parts ? [parts.before, parts.road].filter(Boolean).join(", ") : rest,
      ...(moveArea && typedArea ? { area: titleCase(typedArea) } : {}),
    });
    handlePostcodeChange(key, postcode);
  }

  async function fillAreaFromAddress(key: string, street: string, postcode: string, sig: string) {
    setAreaLookupKeys((prev) => ({ ...prev, [key]: true }));
    let area: string | null = null;
    try {
      const data = await queryClient.fetchQuery(orpc.geo.addressArea.queryOptions({ input: { street, postcode } }));
      area = typeof data?.area === "string" ? data.area : null;
    } catch {
      // Offline — the area can be typed in.
    } finally {
      setAreaLookupKeys((prev) => ({ ...prev, [key]: false }));
    }
    const previousAutoArea = autoFilledArea.current[key];
    setAddresses((prev) =>
      prev.map((a) => {
        // Skipped if the address changed again, or the area was typed in, meanwhile.
        if (a.key !== key || `${a.addressLine1.trim().toLowerCase()}|${a.postcode}` !== sig) return a;
        const areaIsOurs = !a.area?.trim() || a.area === previousAutoArea;
        if (!areaIsOurs) return a;
        // Nothing found for the new address: an area filled in for the old one is cleared.
        autoFilledArea.current[key] = area ?? "";
        return { ...a, area: area ?? "" };
      }),
    );
  }

  function pickPostcodeTown(key: string, city: string) {
    autoFilledCity.current[key] = city;
    updateAddress(key, { city });
  }
  // The address Post a job pre-fills: the one marked, else the first — the
  // same rule the server applies on save (defaultJobAddress).
  const jobDefaultKey = defaultJobAddress(addresses)?.key ?? null;
  const [companyDescription, setCompanyDescription] = useState(
    initialProfile?.companyDescription ?? initialDraft?.companyDescription ?? "",
  );
  const [websiteUrl, setWebsiteUrl] = useState(initialProfile?.websiteUrl ?? initialDraft?.websiteUrl ?? "");
  const [companyEmail, setCompanyEmail] = useState(initialProfile?.companyEmail ?? initialDraft?.companyEmail ?? "");
  const [companyPhone, setCompanyPhone] = useState(initialProfile?.companyPhone ?? initialDraft?.companyPhone ?? "");
  const [companyLinkedin, setCompanyLinkedin] = useState(
    initialProfile?.companyLinkedin ?? initialDraft?.companyLinkedin ?? "",
  );
  const [companyFacebook, setCompanyFacebook] = useState(
    initialProfile?.companyFacebook ?? initialDraft?.companyFacebook ?? "",
  );
  const [companyInstagram, setCompanyInstagram] = useState(
    initialProfile?.companyInstagram ?? initialDraft?.companyInstagram ?? "",
  );
  const [foundedYear, setFoundedYear] = useState(
    initialProfile?.foundedYear != null ? String(initialProfile.foundedYear) : (initialDraft?.foundedYear ?? ""),
  );
  const [referralCode, setReferralCode] = useState(() => readReferralCode("employer") ?? "");
  const debouncedReferralCode = useDebouncedValue(referralCode.trim(), 500);
  const referralCheck = useQuery({
    ...orpc.employer.validateReferralCode.queryOptions({ input: { code: debouncedReferralCode } }),
    enabled: mode !== "edit" && debouncedReferralCode.length >= 3,
    meta: { suppressErrorToast: true },
  });
  const [companyType, setCompanyType] = useState<(typeof COMPANY_TYPES)[number] | "">(
    (initialProfile?.companyType as (typeof COMPANY_TYPES)[number] | null | undefined) ??
      initialDraft?.companyType ??
      "",
  );

  const logoInputRef = useRef<HTMLInputElement>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(initialProfile?.logoUrl ?? initialDraft?.logoUrl ?? null);
  const [logoError, setLogoError] = useState<string | null>(null);

  // SSM verification document — a freshly picked file is a data URL until
  // the draft autosave (onboarding) or Save (edit) stores it privately.
  const ssmDocumentInputRef = useRef<HTMLInputElement>(null);
  const [ssmDocumentUrl, setSsmDocumentUrl] = useState<string | null>(
    initialProfile?.ssmDocumentUrl ?? initialDraft?.ssmDocumentUrl ?? null,
  );
  const [ssmDocumentError, setSsmDocumentError] = useState<string | null>(null);
  const ssmVerificationStatus = initialProfile?.ssmVerificationStatus ?? "unverified";
  const ssmRejectionReason = initialProfile?.ssmRejectionReason ?? null;

  const [officePhotoUrl, setOfficePhotoUrl] = useState<string | null>(
    initialProfile?.officePhotoUrl ?? initialDraft?.officePhotoUrl ?? null,
  );
  // Cover banner — a freshly picked image is a data URL until the draft
  // autosave (onboarding) or Save (edit) crops it to 3:1 and stores it.
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(
    initialProfile?.bannerUrl ?? initialDraft?.bannerUrl ?? null,
  );
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [recentNews, setRecentNews] = useState<{ title: string; url: string }[]>(
    initialProfile?.recentNews ?? initialDraft?.recentNews ?? [],
  );

  const [benefits, setBenefits] = useState<string[]>(
    initialProfile?.benefits ?? initialDraft?.benefits ?? ["EPF", "SOCSO", "EIS"],
  );
  const [benefitInput, setBenefitInput] = useState("");

  // Workplace — office/team photos, facilities, dress code, awards, leadership.
  const [galleryPhotos, setGalleryPhotos] = useState<string[]>(
    initialProfile?.galleryPhotos ?? initialDraft?.galleryPhotos ?? [],
  );
  const [galleryUploading, setGalleryUploading] = useState(0);
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [facilities, setFacilities] = useState<Facility[]>(
    ((initialProfile?.facilities ?? initialDraft?.facilities ?? []) as unknown[]).filter(
      (f): f is Facility => typeof f === "string" && facilityProblem(f) === null,
    ),
  );
  // The "Add another facility" box.
  const [customFacility, setCustomFacility] = useState("");
  const [customFacilityError, setCustomFacilityError] = useState<string | null>(null);
  const customFacilityCount = facilities.filter((f) => !isKnownFacility(f)).length;
  const [dressCode, setDressCode] = useState<DressCode | "">(
    DRESS_CODES.find((d) => d === initialProfile?.dressCode) ?? DRESS_CODES.find((d) => d === initialDraft?.dressCode) ?? "",
  );
  const [awards, setAwards] = useState<AwardEntry[]>(
    initialProfile ? awardsFromSaved(initialProfile.awards) : (initialDraft?.awards ?? []),
  );
  const [leaders, setLeaders] = useState<Leader[]>(initialProfile?.leaders ?? initialDraft?.leaders ?? []);
  const [leaderUploading, setLeaderUploading] = useState<number | null>(null);
  const [leaderError, setLeaderError] = useState<string | null>(null);
  const leaderPhotoInputRef = useRef<HTMLInputElement>(null);
  const leaderPhotoTarget = useRef<number | null>(null);

  async function addGalleryFiles(files: FileList | File[] | null) {
    const picked = Array.from(files ?? []);
    if (galleryInputRef.current) galleryInputRef.current.value = "";
    if (picked.length === 0) return;
    const room = MAX_GALLERY_PHOTOS - galleryPhotos.length - galleryUploading;
    if (room <= 0) {
      setGalleryError(t("employerOnboarding.galleryFull", { max: MAX_GALLERY_PHOTOS }));
      return;
    }
    const usable = picked.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type) && f.size <= 10 * 1024 * 1024);
    const toUpload = usable.slice(0, room);
    const skipped = picked.length - toUpload.length;
    setGalleryError(
      skipped > 0
        ? usable.length < picked.length
          ? t("employerOnboarding.someFilesSkipped")
          : t("employerOnboarding.onlyMorePhotosFit", { count: room, max: MAX_GALLERY_PHOTOS })
        : null,
    );
    setGalleryUploading((n) => n + toUpload.length);
    await Promise.all(
      toUpload.map(async (file) => {
        try {
          const url = await uploadProfilePhoto("gallery", file, t("employerOnboarding.weCouldntReadThatPhotoTry"));
          setGalleryPhotos((prev) => (prev.length < MAX_GALLERY_PHOTOS ? [...prev, url] : prev));
        } catch (err) {
          setGalleryError(err instanceof Error ? err.message : t("employerOnboarding.couldntUploadThatPhoto"));
        } finally {
          setGalleryUploading((n) => n - 1);
        }
      }),
    );
  }

  function toggleFacility(facility: Facility) {
    setFacilities((prev) => (prev.includes(facility) ? prev.filter((f) => f !== facility) : [...prev, facility]));
  }

  // Adds what they typed as a facility of their own. Typing one already on the
  // list (in any letter case) just ticks that one. Returns whether it was added.
  function addCustomFacility(): boolean {
    const value = normalizeFacility(customFacility);
    if (!value) return false;
    const problem = facilityProblem(value);
    if (problem) {
      setCustomFacilityError(problem);
      return false;
    }
    if (facilities.some((f) => f.toLowerCase() === value.toLowerCase())) {
      setCustomFacilityError(t("employerOnboarding.youveAlreadyAddedThatOne"));
      return false;
    }
    if (!isKnownFacility(value) && customFacilityCount >= MAX_CUSTOM_FACILITIES) {
      setCustomFacilityError(t("employerOnboarding.customFacilityLimit", { max: MAX_CUSTOM_FACILITIES }));
      return false;
    }
    setFacilities((prev) => [...prev, value]);
    setCustomFacility("");
    setCustomFacilityError(null);
    return true;
  }

  function updateAward(index: number, patch: Partial<AwardEntry>) {
    setAwards((prev) => prev.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  }

  function updateLeader(index: number, patch: Partial<Leader>) {
    setLeaders((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }

  async function uploadLeaderPhoto(file: File | undefined) {
    const index = leaderPhotoTarget.current;
    if (leaderPhotoInputRef.current) leaderPhotoInputRef.current.value = "";
    if (!file || index === null) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) {
      setLeaderError(t("employerOnboarding.useAJpgPngOrWebp"));
      return;
    }
    setLeaderError(null);
    setLeaderUploading(index);
    try {
      const url = await uploadProfilePhoto("leader", file, t("employerOnboarding.weCouldntReadThatPhotoTry"));
      updateLeader(index, { photoUrl: url });
    } catch (err) {
      setLeaderError(err instanceof Error ? err.message : t("employerOnboarding.couldntUploadThatPhoto"));
    } finally {
      setLeaderUploading(null);
    }
  }

  // Same idea as initialContactSnapshot — the company fields as they loaded
  // (or were last saved), serialized so any edit, including to addresses,
  // benefits or news entries, flips isCompanyDirty for the leave-confirm guard.
  const companySnapshotValue = JSON.stringify({
    companyName,
    ssmNumber,
    ssmDocumentUrl,
    industry,
    industryCategory,
    companySize,
    // `key` is a client-only React list id, not saved data — left out.
    addresses: addresses.map((a) => [
      a.label,
      a.addressLine1,
      a.addressLine2,
      a.area ?? "",
      a.city,
      a.state,
      a.postcode,
      a.key === jobDefaultKey,
    ]),
    companyDescription,
    websiteUrl,
    companyEmail,
    companyPhone,
    companyLinkedin,
    companyFacebook,
    companyInstagram,
    foundedYear,
    companyType,
    logoUrl,
    officePhotoUrl,
    bannerUrl,
    recentNews,
    benefits,
    galleryPhotos,
    facilities,
    dressCode,
    awards,
    leaders,
  });
  const initialCompanySnapshot = useRef(companySnapshotValue);
  const isCompanyDirty = companySnapshotValue !== initialCompanySnapshot.current;

  // Editing an existing profile prefills every field from initialProfile
  // above and skips the draft fetch/autosave machinery below entirely —
  // that machinery exists only to survive a refresh *before* a profile
  // exists, which doesn't apply once one does.
  const showContact = !only || only === "contact";
  const showCompany = !only || only === "company";
  const bothShown = showContact && showCompany;
  const saveLabel = mode === "edit" ? t("employerOnboarding.saveChanges") : t("employerOnboarding.finish");

  useEffect(() => {
    if (!savedAt) return;
    const timeout = setTimeout(() => setSavedAt(null), 3000);
    return () => clearTimeout(timeout);
  }, [savedAt]);

  const [aiLookupLoading, setAiLookupLoading] = useState(false);
  const [aiLookupElapsedMs, setAiLookupElapsedMs] = useState(0);
  const [aiLookupError, setAiLookupError] = useState<string | null>(null);
  const [aiLookupStatus, setAiLookupStatus] = useState<string | null>(null);
  const [aiLookupTokens, setAiLookupTokens] = useState<number | null>(null);
  const [aiLookupDurationMs, setAiLookupDurationMs] = useState<number | null>(null);
  // An address "Fill with AI" found that differs from the one already filled
  // in — shown under the first address to use or dismiss.
  const [aiAddressSuggestion, setAiAddressSuggestion] = useState<{
    addressLine1: string;
    city: string | null;
    state: (typeof MALAYSIA_STATES)[number] | null;
    postcode: string | null;
  } | null>(null);

  const draftSaveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiLookupRequestId = useRef(0);
  // Name this form last ran a lookup for — seeded with whatever company name
  // it already started with (edit mode's existing profile, or "" for a
  // brand-new onboarding) rather than always `null`, so a name change is
  // detected correctly even on the very first "Fill with AI" click. Getting
  // this wrong on the edit-mode page in particular meant: change the name,
  // click "Fill with AI" once — since it's the first click ever, the old
  // (unrelated) code treated it as "no baseline yet, don't clear," which
  // fell back to only filling empty fields — and an edit-mode profile
  // already has virtually everything filled in, so nothing visibly changed.
  // Updated again once a create-mode draft's own company name loads (below),
  // so the same first-click case is handled there too. Only a genuine name
  // change *relative to this baseline* clears the AI-fillable fields — see
  // handleAiLookup.
  const lastLookedUpCompanyName = useRef<string | null>(
    initialProfile?.companyName?.trim() || initialDraft?.companyName?.trim() || null,
  );
  // Locked (read-only, with an "Edit" button) whenever the name field
  // already holds a confirmed value — an existing edit-mode profile, a
  // resumed draft, or the result of a completed "Fill with AI" — so a stray
  // keystroke can never silently diverge the name from what the rest of the
  // form describes. Explicitly unlocked via the "Edit" button; a completed
  // lookup (successful or not) locks it again. Renaming without AI is still
  // fully supported: click Edit, retype, then Save/Finish directly — the
  // other fields are untouched either way, since this only gates the input
  // itself, not what gets submitted.
  const [companyNameLocked, setCompanyNameLocked] = useState(
    Boolean(initialProfile?.companyName?.trim()) || Boolean(initialDraft?.hasConfirmedCompanyName),
  );
  // Separate from `companyNameLocked` itself: the "Edit" button stays
  // visible in both the locked AND unlocked states once something has been
  // confirmed (so it's always there to toggle back), but on a genuinely
  // blank, first-ever entry — nothing typed yet, nothing to protect — there
  // is no confirmed value for it to edit, so it shouldn't show at all. Reset
  // clears this back to false along with everything else.
  const [hasConfirmedCompanyName, setHasConfirmedCompanyName] = useState(
    Boolean(initialProfile?.companyName?.trim()) || Boolean(initialDraft?.hasConfirmedCompanyName),
  );
  const companyNameInputRef = useRef<HTMLInputElement | null>(null);
  // Captured the moment "Edit" unlocks the field — what to snap back to if
  // the user clicks/tabs away without clicking "Save". null whenever the
  // field isn't mid-edit.
  const preEditCompanyNameRef = useRef<string | null>(null);

  // Debounced autosave — waits for a pause in typing rather than saving on
  // every keystroke. Skipped in edit mode — there's no draft to autosave to
  // once a profile exists.
  // Draft saves go out one at a time, newest last: while one is still
  // uploading, a newer draft waits (replacing any older one waiting), so they
  // can't finish out of order. Files a save already stored are remembered
  // and swapped in before the next send, so the same picture is never
  // uploaded twice even before the form's state catches up.
  const draftSaving = useRef(false);
  const draftWaiting = useRef<DraftData | null>(null);
  const storedUploads = useRef(new Map<string, string | null>());
  const UPLOAD_FIELDS = ["avatarUrl", "logoUrl", "officePhotoUrl", "bannerUrl", "ssmDocumentUrl"] as const;

  const queueDraftSave = useEffectEvent((payload: DraftData) => {
    draftWaiting.current = payload;
    if (draftSaving.current) return;
    draftSaving.current = true;
    void (async () => {
      while (draftWaiting.current) {
        const draft: DraftData = { ...draftWaiting.current };
        draftWaiting.current = null;
        for (const field of UPLOAD_FIELDS) {
          const value = draft[field];
          if (typeof value === "string" && storedUploads.current.has(value)) draft[field] = storedUploads.current.get(value) ?? null;
        }
        try {
          const data: { resolved?: Record<string, string | null> } | null = await saveDraftMutation.mutateAsync(draft);
          // Freshly picked files come back as their stored paths — used from
          // now on, so later autosaves (and Finish) don't upload them again.
          // Skipped if the file was changed again while this request ran.
          const resolved = data?.resolved ?? {};
          const swap = (field: (typeof UPLOAD_FIELDS)[number], set: (update: (prev: string | null) => string | null) => void) => {
            const next = resolved[field];
            const sent = draft[field];
            if (next === undefined) return;
            if (typeof sent === "string") storedUploads.current.set(sent, next);
            set((prev) => (prev === sent ? next : prev));
          };
          swap("avatarUrl", setAvatarUrl);
          swap("logoUrl", setLogoUrl);
          swap("officePhotoUrl", setOfficePhotoUrl);
          swap("bannerUrl", setBannerUrl);
          swap("ssmDocumentUrl", setSsmDocumentUrl);
        } catch {
          // Best-effort — the next change saves again.
        }
      }
      draftSaving.current = false;
    })();
  });

  useEffect(() => {
    if (mode === "edit" || createNew) return;
    if (draftSaveTimeout.current) clearTimeout(draftSaveTimeout.current);
    draftSaveTimeout.current = setTimeout(() => {
      const payload: DraftData = {
        avatarUrl,
        contactName,
        contactRole,
        contactPosition,
        contactPhone,
        contactEmail,
        companyName,
        ssmNumber,
        industry,
        industryCategory,
        companySize,
        addresses,
        companyDescription,
        websiteUrl,
        companyEmail,
        companyPhone,
        companyLinkedin,
        companyFacebook,
        companyInstagram,
        foundedYear,
        companyType,
        logoUrl,
        officePhotoUrl,
        bannerUrl,
        ssmDocumentUrl,
        recentNews,
        benefits,
        galleryPhotos,
        facilities,
        dressCode,
        awards,
        leaders,
        hasConfirmedCompanyName,
      };
      queueDraftSave(payload);
    }, 1000);
    return () => {
      if (draftSaveTimeout.current) clearTimeout(draftSaveTimeout.current);
    };
  }, [
    mode,
    createNew,
    avatarUrl,
    contactName,
    contactRole,
    contactPosition,
    contactPhone,
    contactEmail,
    companyName,
    ssmNumber,
    industry,
    industryCategory,
    companySize,
    addresses,
    companyDescription,
    websiteUrl,
    companyEmail,
    companyPhone,
    companyLinkedin,
    companyFacebook,
    companyInstagram,
    foundedYear,
    companyType,
    logoUrl,
    officePhotoUrl,
    bannerUrl,
    ssmDocumentUrl,
    recentNews,
    benefits,
    galleryPhotos,
    facilities,
    dressCode,
    awards,
    leaders,
    hasConfirmedCompanyName,
  ]);

  useEffect(() => {
    if (!aiLookupLoading) return;
    const startedAt = Date.now();
    const interval = setInterval(() => setAiLookupElapsedMs(Date.now() - startedAt), 100);
    return () => clearInterval(interval);
  }, [aiLookupLoading]);

  const formValid =
    contactName.trim().length > 0 &&
    contactRole.trim().length > 0 &&
    contactPosition.trim().length > 0 &&
    contactPhone.trim().length > 0 &&
    isValidEmail(contactEmail) &&
    companyName.trim().length > 0 &&
    ssmNumber.trim().length > 0 &&
    industry.trim().length > 0 &&
    industryCategory.length > 0 &&
    companySize.length > 0 &&
    addresses.length > 0 &&
    addresses.every(isCompleteAddress) &&
    isValidFoundedYear(foundedYear) &&
    isValidOptionalEmail(companyEmail) &&
    isValidOptionalPhone(companyPhone);

  // Tells the employer which required field(s) are blocking the disabled
  // Finish button — otherwise it just sits unclickable with no explanation.
  const contactRequiredChecklist = [
    { label: t("employerOnboarding.fullName"), done: contactName.trim().length > 0, fieldId: "contactName" },
    { label: t("employerOnboarding.yourRole"), done: contactRole.trim().length > 0, fieldId: "contactRole" },
    { label: t("employerOnboarding.position"), done: contactPosition.trim().length > 0, fieldId: "contactPosition" },
    { label: t("employerOnboarding.phoneNumber"), done: contactPhone.trim().length > 0, fieldId: "contactPhone" },
  ];
  const companyRequiredChecklist = [
    { label: t("employerOnboarding.companyName"), done: companyName.trim().length > 0, fieldId: "companyName" },
    { label: t("employerOnboarding.ssmRegistrationNumber"), done: ssmNumber.trim().length > 0, fieldId: "ssmNumber" },
    { label: t("employerOnboarding.industry"), done: industry.trim().length > 0, fieldId: "industry" },
    { label: t("employerOnboarding.industryCategory"), done: industryCategory.length > 0, fieldId: "industryCategory" },
    {
      label: t("employerOnboarding.companyAddress"),
      done: addresses.length > 0 && addresses.every(isCompleteAddress),
      fieldId: addresses.find((a) => !isCompleteAddress(a))?.key ?? "addresses",
    },
    { label: t("employerOnboarding.companySize"), done: companySize.length > 0, fieldId: "companySize" },
  ];
  // Full onboarding shows one continuous list; the standalone My Profile /
  // Company Profile pages each only show the fields that live on that page.
  const requiredFieldChecklist = bothShown
    ? [...contactRequiredChecklist, ...companyRequiredChecklist]
    : showCompany
      ? companyRequiredChecklist
      : contactRequiredChecklist;

  // Not required to submit, but each one makes the company profile more
  // convincing to candidates — friendly nudges, not blockers, so this never
  // touches formValid.
  const boostChecklist = [
    {
      label: t("employerOnboarding.companyLogo"),
      done: Boolean(logoUrl),
      fieldId: "logoUploadButton",
    },
    {
      label: t("employerOnboarding.companyDescription"),
      done: companyDescription.trim().length > 0,
      fieldId: "companyDescription",
    },
    {
      label: t("employerOnboarding.website"),
      done: websiteUrl.trim().length > 0,
      fieldId: "websiteUrl",
    },
    {
      label: t("employerOnboarding.companyEmail"),
      done: companyEmail.trim().length > 0,
      fieldId: "companyEmail",
    },
    {
      label: t("employerOnboarding.companyPhone"),
      done: companyPhone.trim().length > 0,
      fieldId: "companyPhone",
    },
    {
      label: t("employerOnboarding.linkedin"),
      done: companyLinkedin.trim().length > 0,
      fieldId: "companyLinkedin",
    },
    {
      label: t("employerOnboarding.foundedYear"),
      done: foundedYear.trim().length > 0,
      fieldId: "foundedYear",
    },
    {
      label: t("employerOnboarding.companyType"),
      done: companyType.trim().length > 0,
      fieldId: "companyType",
    },
    {
      label: t("employerOnboarding.officePhotos"),
      done: galleryPhotos.length > 0,
      fieldId: "galleryAddButton",
    },
    {
      label: t("employerOnboarding.facilities"),
      done: facilities.length > 0,
      fieldId: "facilities",
    },
    {
      label: t("employerOnboarding.leadership"),
      done: leaders.some((l) => l.name.trim() && l.title.trim()),
      fieldId: "leadership",
    },
  ];
  const boostChecklistRemaining = boostChecklist.filter((item) => !item.done).length;
  const requiredChecklistComplete = requiredFieldChecklist.every((item) => item.done);

  // Folded away during onboarding (see "Make your company stand out").
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [showAllBenefits, setShowAllBenefits] = useState(false);

  function goToField(fieldId: string) {
    const el = document.getElementById(fieldId);
    if (!el) {
      // Inside the folded optional card: open it, then go there once it's shown.
      if (!extrasOpen) {
        setExtrasOpen(true);
        setTimeout(() => goToField(fieldId), 60);
      }
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  }

  function handleAvatarFile(files: FileList | null) {
    const picked = files?.[0];
    if (!picked) return;

    if (!picked.type.startsWith("image/")) {
      setAvatarError(t("employerOnboarding.chooseAnImageFile"));
      return;
    }
    if (picked.size > AVATAR_MAX_BYTES) {
      setAvatarError(t("employerOnboarding.imageIsTooLargeMax3"));
      return;
    }

    setAvatarError(null);
    const reader = new FileReader();
    reader.onload = () => setAvatarUrl(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => setAvatarError(t("employerOnboarding.couldntReadThatImage"));
    reader.readAsDataURL(picked);
  }

  function clearAvatar() {
    setAvatarUrl(null);
    setAvatarError(null);
    if (avatarInputRef.current) avatarInputRef.current.value = "";
  }

  function handleLogoFile(files: FileList | null) {
    const picked = files?.[0];
    if (!picked) return;

    if (!picked.type.startsWith("image/")) {
      setLogoError(t("employerOnboarding.chooseAnImageFile"));
      return;
    }
    if (picked.size > LOGO_MAX_BYTES) {
      setLogoError(t("employerOnboarding.imageIsTooLargeMax3"));
      return;
    }

    setLogoError(null);
    const reader = new FileReader();
    reader.onload = () => setLogoUrl(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => setLogoError(t("employerOnboarding.couldntReadThatImage"));
    reader.readAsDataURL(picked);
  }

  function handleBannerFile(files: FileList | null) {
    const picked = files?.[0];
    if (bannerInputRef.current) bannerInputRef.current.value = "";
    if (!picked) return;
    if (!/^image\/(jpeg|png|webp)$/.test(picked.type)) {
      setBannerError(t("employerOnboarding.chooseAJpgPngOrWebp"));
      return;
    }
    if (picked.size > BANNER_MAX_BYTES) {
      setBannerError(t("employerOnboarding.imageIsTooLargeMax8"));
      return;
    }
    setBannerError(null);
    // Cropped to the 1500x500 WebP the redesign's server made with sharp.
    resizeImageToDataUrl(picked, { width: 1500, height: 500, fit: "cover", quality: 0.8 })
      .then(setBannerUrl)
      .catch(() => setBannerError(t("employerOnboarding.couldntReadThatImage")));
  }

  function clearLogo() {
    setLogoUrl(null);
    setLogoError(null);
    if (logoInputRef.current) logoInputRef.current.value = "";
  }

  const SSM_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
  function handleSsmDocumentFile(files: FileList | null) {
    const picked = files?.[0];
    if (ssmDocumentInputRef.current) ssmDocumentInputRef.current.value = "";
    if (!picked) return;
    if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(picked.type)) {
      setSsmDocumentError(t("employerOnboarding.chooseAPdfJpgPngOr"));
      return;
    }
    if (picked.size > SSM_DOCUMENT_MAX_BYTES) {
      setSsmDocumentError(t("employerOnboarding.fileIsTooLargeMax10"));
      return;
    }
    setSsmDocumentError(null);
    const reader = new FileReader();
    reader.onload = () => setSsmDocumentUrl(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => setSsmDocumentError(t("employerOnboarding.couldntReadThatFile"));
    reader.readAsDataURL(picked);
  }

  function clearSsmDocument() {
    setSsmDocumentUrl(null);
    setSsmDocumentError(null);
    if (ssmDocumentInputRef.current) ssmDocumentInputRef.current.value = "";
  }

  async function handleAiLookup() {
    if (!companyName.trim()) return;
    // Belt-and-suspenders with the button's own `disabled` prop below —
    // refuses to run regardless of how this got called (stale bundle,
    // timing quirk, or any other path around the disabled button):
    // - mid-edit (unlocked, not yet saved): must "Save" first.
    // - nothing to look up: the name matches what was already looked up.
    if (hasConfirmedCompanyName && !companyNameLocked) return;
    if (companyName.trim() === lastLookedUpCompanyName.current) return;
    const targetCompanyName = companyName;
    // A genuinely different company from the last lookup — clear whatever
    // the previous company's "Fill with AI" (or edit-mode profile) left in
    // these fields before firing the new one, so its stale data doesn't sit
    // mixed in with the new company's results. Skipped on the very first
    // lookup ever (ref starts null) so opening this form with an existing
    // draft/profile and clicking "Fill with AI" for that same name doesn't
    // wipe data that was already there.
    const isFreshCompany =
      lastLookedUpCompanyName.current !== null && lastLookedUpCompanyName.current !== targetCompanyName;
    if (isFreshCompany) clearAiFilledFields();
    lastLookedUpCompanyName.current = targetCompanyName;
    setAiAddressSuggestion(null);
    const requestId = ++aiLookupRequestId.current;
    setAiLookupLoading(true);
    setAiLookupError(null);
    setAiLookupStatus(null);
    setAiLookupTokens(null);
    setAiLookupDurationMs(null);
    setAiLookupElapsedMs(0);
    try {
      // Flat delay before firing anything. The requestId checks below are
      // currently dead in practice — the company-name field and this button
      // are both disabled while aiLookupLoading is true, so nothing can
      // trigger a second handleAiLookup call while one is in flight — but
      // kept as a defensive guard in case that invariant ever changes; the
      // elapsed-time counter above keeps ticking through the delay either
      // way, so it still reads as "working."
      await new Promise((resolve) => setTimeout(resolve, 5000));
      if (requestId !== aiLookupRequestId.current) return;
      const data = await lookupCompanyMutation.mutateAsync({ companyName: targetCompanyName });
      // Belt-and-suspenders with the above — see that comment.
      // while this request was in flight — a stale response must never
      // apply, since it would silently attach data for the wrong company.
      if (requestId !== aiLookupRequestId.current) return;
      const result = data.result as {
        companyDescription: string | null;
        industry: string | null;
        addressLine1: string | null;
        city: string | null;
        state: (typeof MALAYSIA_STATES)[number] | null;
        postcode: string | null;
        companySize: (typeof COMPANY_SIZES)[number] | null;
        websiteUrl: string | null;
        companyEmail: string | null;
        companyPhone: string | null;
        companyLinkedin: string | null;
        companyFacebook: string | null;
        companyInstagram: string | null;
        foundedYear: number | null;
        companyType: (typeof COMPANY_TYPES)[number] | null;
        ssmNumber: string | null;
        benefits: string[];
        awards?: Award[];
        leaders?: { name: string; title: string }[];
        facilities?: Facility[];
        dressCode?: DressCode | null;
        logoUrl: string | null;
        recentNews: { title: string; url: string }[];
      };
      const foundAwards = result.awards ?? [];
      const foundLeaders = result.leaders ?? [];
      const foundFacilities = result.facilities ?? [];
      // The AI lookup's free-text industry guess also drives industryCategory
      // when it happens to land on one of the standardized INDUSTRIES values
      // verbatim — same "never write a value the Dropdown can't render" rule
      // as the draft-restore and initialProfile seeding above.
      const matchedIndustry = INDUSTRIES.find((i) => i === result.industry);

      // Counted against this render's own state snapshot, not inside the
      // setState updaters below — React doesn't run functional updaters
      // synchronously here (this is well after the initial await, so none
      // of the eager-update fast paths apply), so a mark() called from
      // inside an updater wouldn't have run yet by the time `filled` is
      // read for the status message a few lines down. A snapshot read can
      // theoretically be one edit stale if the user types into a field in
      // the instant between this line and the updater actually applying,
      // but that's a harmless one-word miscount on a status message, not a
      // correctness issue — the updaters themselves still decide what
      // actually gets written to state.
      //
      // `isFreshCompany` overrides every "already filled" check to "was
      // empty" — this snapshot was captured before this same function's own
      // clearAiFilledFields() call above ran, so it still shows the
      // *previous* company's leftover values, which would otherwise make a
      // fresh company's fill look like it filled nothing.
      let filled = 0;
      if (result.companyDescription && (isFreshCompany || !companyDescription.trim())) filled++;
      if (result.industry && (isFreshCompany || !industry.trim())) filled++;
      if (result.addressLine1 && (isFreshCompany || !addresses[0]?.addressLine1.trim())) filled++;
      if (result.city && (isFreshCompany || !addresses[0]?.city.trim())) filled++;
      if (result.state && (isFreshCompany || !addresses[0]?.state)) filled++;
      if (result.postcode && (isFreshCompany || !addresses[0]?.postcode.trim())) filled++;
      if (result.companySize && (isFreshCompany || !companySize)) filled++;
      if (result.websiteUrl && (isFreshCompany || !websiteUrl.trim())) filled++;
      if (result.companyEmail && (isFreshCompany || !companyEmail.trim())) filled++;
      // Only a number that passes the same check as typing one in — the
      // lookup keeps whatever format it found (sometimes two numbers in one).
      const lookedUpPhone = result.companyPhone && isValidMalaysianPhone(result.companyPhone) ? result.companyPhone : null;
      if (lookedUpPhone && (isFreshCompany || !companyPhone.trim())) filled++;
      if (result.companyLinkedin && (isFreshCompany || !companyLinkedin.trim())) filled++;
      if (result.companyFacebook && (isFreshCompany || !companyFacebook.trim())) filled++;
      if (result.companyInstagram && (isFreshCompany || !companyInstagram.trim())) filled++;
      if (result.foundedYear && (isFreshCompany || !foundedYear.trim())) filled++;
      if (result.companyType && (isFreshCompany || !companyType.trim())) filled++;
      if (result.ssmNumber && (isFreshCompany || !ssmNumber.trim())) filled++;
      if (result.benefits.some((b) => isFreshCompany || !benefits.includes(b))) filled++;
      if (result.logoUrl && (isFreshCompany || !logoUrl)) filled++;
      if (result.recentNews.some((item) => isFreshCompany || !recentNews.some((r) => r.url === item.url)))
        filled++;
      if (foundAwards.length > 0 && (isFreshCompany || awards.length === 0)) filled++;
      if (foundLeaders.length > 0 && (isFreshCompany || leaders.length === 0)) filled++;
      if (foundFacilities.some((f) => isFreshCompany || !facilities.includes(f))) filled++;
      if (result.dressCode && (isFreshCompany || !dressCode)) filled++;

      // Only fills fields the user hasn't already entered by hand — an AI
      // guess should never clobber a manual correction. Uses functional
      // setState so it reads the latest value, not the (possibly stale)
      // value from when the lookup started.
      if (result.companyDescription) {
        setCompanyDescription((prev) => (prev.trim() ? prev : (result.companyDescription as string)));
      }
      if (result.industry) {
        setIndustry((prev) => (prev.trim() ? prev : (result.industry as string)));
      }
      if (matchedIndustry) {
        setIndustryCategory((prev) => (prev ? prev : matchedIndustry));
      }
      // The first address already holds one (typed, picked, or from an
      // earlier lookup), so it's left as is — but if the lookup found a
      // different one, it's offered beside it rather than silently dropped.
      const current = addresses[0];
      const currentFilled =
        !isFreshCompany &&
        !!current &&
        !!(current.addressLine1.trim() || current.city.trim() || current.state || current.postcode.trim());
      if (
        currentFilled &&
        result.addressLine1 &&
        (result.addressLine1.trim().toLowerCase() !== current.addressLine1.trim().toLowerCase() ||
          (!!result.postcode && result.postcode !== current.postcode))
      ) {
        setAiAddressSuggestion({
          addressLine1: result.addressLine1,
          city: result.city,
          state: result.state,
          postcode: result.postcode,
        });
      }
      if (result.addressLine1 || result.city || result.state || result.postcode) {
        setAddresses((prev) =>
          prev.map((a, i) =>
            // Filled as one unit, not field-by-field — mixing the AI's city
            // with a state (or address line) the user already typed for a
            // different place would silently produce a mismatched address
            // (e.g. a Petaling Jaya city paired with a Kelantan state).
            i === 0 && !a.addressLine1.trim() && !a.city.trim() && !a.state && !a.postcode.trim()
              ? {
                  ...a,
                  addressLine1: result.addressLine1 ?? a.addressLine1,
                  city: result.city ?? a.city,
                  state: result.state ?? a.state,
                  postcode: result.postcode ?? a.postcode,
                }
              : a,
          ),
        );
      }
      if (result.companySize) {
        // Like every other field: a size already picked is never overwritten.
        setCompanySize((prev) => prev || (result.companySize as (typeof COMPANY_SIZES)[number]));
      }
      if (result.websiteUrl) {
        setWebsiteUrl((prev) => (prev.trim() ? prev : (result.websiteUrl as string)));
      }
      if (result.companyEmail) {
        setCompanyEmail((prev) => (prev.trim() ? prev : (result.companyEmail as string)));
      }
      if (lookedUpPhone) {
        setCompanyPhone((prev) => (prev.trim() ? prev : lookedUpPhone));
      }
      if (result.companyLinkedin) {
        setCompanyLinkedin((prev) => (prev.trim() ? prev : (result.companyLinkedin as string)));
      }
      if (result.companyFacebook) {
        setCompanyFacebook((prev) => (prev.trim() ? prev : (result.companyFacebook as string)));
      }
      if (result.companyInstagram) {
        setCompanyInstagram((prev) => (prev.trim() ? prev : (result.companyInstagram as string)));
      }
      if (result.foundedYear) {
        setFoundedYear((prev) => (prev.trim() ? prev : String(result.foundedYear)));
      }
      if (result.companyType) {
        // Unlike the other AI-fillable fields, this one is a select with no
        // empty state to check other than the "" placeholder option, so the
        // same guard still applies cleanly here.
        setCompanyType((prev) => (prev.trim() ? prev : (result.companyType as (typeof COMPANY_TYPES)[number])));
      }
      if (result.ssmNumber) {
        setSsmNumber((prev) => (prev.trim() ? prev : (result.ssmNumber as string)));
      }
      if (result.benefits.length > 0) {
        setBenefits((prev) => {
          const additions = result.benefits.filter((b) => !prev.includes(b));
          return additions.length === 0 ? prev : [...prev, ...additions];
        });
      }
      if (result.logoUrl) {
        setLogoUrl((prev) => prev ?? result.logoUrl);
      }
      // Lists are filled only when empty (never merged into what was typed);
      // facilities are added to, like benefits.
      if (foundAwards.length > 0) {
        setAwards((prev) => (prev.length > 0 ? prev : awardsFromSaved(foundAwards)));
      }
      if (foundLeaders.length > 0) {
        setLeaders((prev) => (prev.length > 0 ? prev : foundLeaders.map((l) => ({ ...l, photoUrl: null }))));
      }
      if (foundFacilities.length > 0) {
        setFacilities((prev) => [...prev, ...foundFacilities.filter((f) => !prev.includes(f))]);
      }
      if (result.dressCode) {
        setDressCode((prev) => prev || (result.dressCode as DressCode));
      }
      if (result.recentNews.length > 0) {
        setRecentNews((prev) => {
          const existingUrls = new Set(prev.map((item) => item.url));
          const additions = result.recentNews.filter((item) => !existingUrls.has(item.url));
          return additions.length === 0 ? prev : [...prev, ...additions];
        });
      }

      setAiLookupTokens(typeof data.usage?.total_tokens === "number" ? data.usage.total_tokens : null);
      setAiLookupDurationMs(typeof data.durationMs === "number" ? data.durationMs : null);
      setAiLookupStatus(
        filled > 0
          ? t("employerOnboarding.aiFilled")
          : t("employerOnboarding.aiFoundNothing"),
      );
      // Locks the name field again now that it has a confirmed lookup behind
      // it — including a "couldn't find enough info" result, since the name
      // itself is still settled either way.
      setCompanyNameLocked(true);
      setHasConfirmedCompanyName(true);
      preEditCompanyNameRef.current = null;
    } catch (err) {
      if (requestId !== aiLookupRequestId.current) return;
      setAiLookupError(err instanceof Error ? err.message : t("employerOnboarding.couldntLookThatCompanyUp"));
    } finally {
      if (requestId === aiLookupRequestId.current) setAiLookupLoading(false);
    }
  }

  // Clears every field "Fill with AI" can populate, back to blank/default —
  // shared by the manual "Reset" button (which also clears the company name
  // itself) and by handleAiLookup's own auto-clear when the name changes to
  // a genuinely different company between two lookups (which keeps it).
  function clearAiFilledFields() {
    setCompanyDescription("");
    setIndustry("");
    setIndustryCategory("");
    // The area too — it described the previous company's street.
    setAddresses((prev) =>
      prev.map((a, i) => (i === 0 ? { ...a, addressLine1: "", area: "", city: "", state: "", postcode: "" } : a)),
    );
    setAiAddressSuggestion(null);
    setCompanySize("");
    setWebsiteUrl("");
    setCompanyEmail("");
    setCompanyPhone("");
    setCompanyLinkedin("");
    setCompanyFacebook("");
    setCompanyInstagram("");
    setFoundedYear("");
    setCompanyType("");
    setSsmNumber("");
    setBenefits(["EPF", "SOCSO", "EIS"]);
    setLogoUrl(null);
    setOfficePhotoUrl(null);
    // Uploaded by hand, but they belong to the old company all the same.
    setBannerUrl(null);
    setBannerError(null);
    setSsmDocumentUrl(null);
    setSsmDocumentError(null);
    setRecentNews([]);
    // The workplace belongs to the old company too.
    setGalleryPhotos([]);
    setFacilities([]);
    setDressCode("");
    setAwards([]);
    setLeaders([]);
    setGalleryError(null);
    setLeaderError(null);
    setAiLookupStatus(null);
    setAiLookupError(null);
    setAiLookupTokens(null);
    setAiLookupDurationMs(null);
    setAiLookupElapsedMs(0);
  }

  function applyAiAddress(key: string) {
    const s = aiAddressSuggestion;
    if (!s) return;
    const city = s.city ?? "";
    autoFilledCity.current[key] = city;
    // Cleared so the area is looked up again for the new street.
    autoFilledArea.current[key] = "";
    updateAddress(key, {
      addressLine1: s.addressLine1,
      city,
      ...(s.state ? { state: s.state } : {}),
      postcode: s.postcode ?? "",
      area: "",
    });
    setAiAddressSuggestion(null);
  }

  // Reset wipes everything typed by hand too, with no undo — so it asks first.
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  // Not an undo to a prior state, a full reset so the employer can start
  // over from a clean slate, including re-typing the company name itself.
  function resetAiFields() {
    setCompanyName("");
    lastLookedUpCompanyName.current = null;
    preEditCompanyNameRef.current = null;
    setCompanyNameLocked(false);
    setHasConfirmedCompanyName(false);
    clearAiFilledFields();
    // A true start-over: back to one empty Headquarters address (the AI clear
    // above only empties the first one), and the address autofill forgets
    // what it filled in.
    setAddresses([blankAddress(t("employerOnboarding.headquarters"))]);
    autoFilledCity.current = {};
    autoFilledArea.current = {};
    setAiAddressSuggestion(null);
  }

  function updateNewsItem(index: number, patch: Partial<{ title: string; url: string }>) {
    setRecentNews((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addBenefitValue(value: string) {
    if (!value || benefits.includes(value)) return;
    setBenefits((prev) => [...prev, value]);
  }

  function addBenefit() {
    addBenefitValue(benefitInput.trim());
    setBenefitInput("");
  }

  function removeBenefit(benefit: string) {
    setBenefits((prev) => prev.filter((b) => b !== benefit));
  }

  function handleBenefitKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addBenefit();
    }
  }

  async function handleSubmit(opts: { keepalive?: boolean } = {}): Promise<boolean> {
    setError(null);
    setSavedAt(null);

    // Warn about (rather than silently drop) any "+ Add" card left with only
    // a headline or only a URL typed in — the other kind of incomplete entry
    // (both fields blank) is left out of this check since an unused blank
    // card the user never touched isn't something to warn about.
    const incompleteNews = recentNews.some(
      (item) => (item.title.trim() || item.url.trim()) && !(item.title.trim() && item.url.trim()),
    );
    if (incompleteNews) {
      setError(t("employerOnboarding.finishOrRemoveTheIncompleteNews"));
      return false;
    }
    if (awards.some((a) => a.year.trim() && !a.title.trim())) {
      setError(t("employerOnboarding.giveEachAwardANameOr"));
      return false;
    }
    if (awards.some((a) => !isValidAwardYear(a.year))) {
      setError(t("employerOnboarding.awardYearRange", { year: CURRENT_YEAR }));
      return false;
    }
    if (leaders.some((l) => (l.name.trim() || l.title.trim() || l.photoUrl) && !(l.name.trim() && l.title.trim()))) {
      setError(t("employerOnboarding.eachPersonInLeadershipNeedsBoth"));
      return false;
    }
    if (galleryUploading > 0 || leaderUploading !== null) {
      setError(t("employerOnboarding.aPhotoIsStillUploadingGive"));
      return false;
    }

    setSubmitting(true);
    if (draftSaveTimeout.current) clearTimeout(draftSaveTimeout.current);
    try {
      void opts.keepalive;
      const data = await saveProfileMutation.mutateAsync({
          avatarUrl,
          contactName,
          contactRole,
          contactPosition,
          contactPhone,
          contactEmail,
          companyName,
          ssmNumber,
          ssmDocumentUrl,
          industry,
          industryCategory: industryCategory || null,
          companySize,
          addresses: addresses.map((a) => ({
            label: a.label.trim(),
            addressLine1: a.addressLine1.trim(),
            addressLine2: a.addressLine2.trim() || null,
            area: a.area?.trim() || null,
            city: a.city.trim(),
            state: a.state || null,
            postcode: a.postcode.trim(),
            isJobDefault: a.key === jobDefaultKey,
          })),
          companyDescription: companyDescription.trim() || null,
          logoUrl,
          benefits,
          websiteUrl: websiteUrl.trim() || null,
          companyEmail: companyEmail.trim() || null,
          companyPhone: companyPhone.trim() || null,
          companyLinkedin: companyLinkedin.trim() || null,
          companyFacebook: companyFacebook.trim() || null,
          companyInstagram: companyInstagram.trim() || null,
          foundedYear: foundedYear.trim() ? Number(foundedYear) : null,
          companyType: companyType || null,
          officePhotoUrl,
          bannerUrl,
          recentNews: recentNews.filter((item) => item.title.trim() && item.url.trim()),
          galleryPhotos,
          facilities,
          dressCode: dressCode || null,
          // Rows left completely blank are dropped, not sent as errors.
          awards: awards
            .filter((a) => a.title.trim() || a.year.trim())
            .map((a) => ({ title: a.title.trim(), year: a.year.trim() ? Number(a.year) : null })),
          leaders: leaders
            .filter((l) => l.name.trim() || l.title.trim() || l.photoUrl)
            .map((l) => ({ name: l.name.trim(), title: l.title.trim(), photoUrl: l.photoUrl })),
          createNew,
          // The company that referred this one (a code that isn't right is ignored).
          referralCode: mode === "edit" ? undefined : referralCode.trim() || undefined,
      });
      if (mode !== "edit") forgetReferralCode();
      if (mode === "edit") {
        setSavedAt(Date.now());
        initialContactSnapshot.current = { avatarUrl, contactName, contactRole, contactPosition, contactPhone };
        // A freshly uploaded banner comes back as its stored path — use that
        // from now on, and count it as the saved value.
        const savedBannerUrl: string | null = data.bannerUrl !== undefined ? (data.bannerUrl ?? null) : bannerUrl;
        setBannerUrl(savedBannerUrl);
        // Same deal for a freshly uploaded SSM document.
        const savedSsmDocumentUrl: string | null = data.ssmDocumentUrl !== undefined ? data.ssmDocumentUrl : ssmDocumentUrl;
        setSsmDocumentUrl(savedSsmDocumentUrl);
        initialCompanySnapshot.current = JSON.stringify({
          ...JSON.parse(companySnapshotValue),
          bannerUrl: savedBannerUrl,
          ssmDocumentUrl: savedSsmDocumentUrl,
        });
        void queryClient.invalidateQueries({ queryKey: orpc.employer.key() });
        // The navbar's name and photo too, as the redesign's page refresh did.
        void queryClient.invalidateQueries({ queryKey: orpc.auth.me.key() });
      } else {
        // Same reasoning as the jobseeker form: no router.refresh()/push here
        // — the modal's own button takes them to the dashboard, which loads
        // fresh anyway. Re-rendering this page now that a company exists
        // would otherwise redirect it away before the modal is ever seen.
        // "Add a company": the new company is now the selected one, so
        // nothing cached for the previous company may show (the redesign's
        // dashboard reloads from the server on the next page).
        if (createNew) void queryClient.resetQueries();
        setShowFinishSuccess(true);
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("employerOnboarding.couldntSaveYourCompanyProfile"));
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className={`mx-auto flex w-full max-w-[1440px] flex-col gap-[20px] ${
        // Onboarding is three columns with no dashboard sidebar; at lg the
        // outer two get too narrow for their fields, so it waits for xl.
        mode === "edit" ? "lg:flex-row lg:items-start" : "xl:flex-row xl:items-start"
      }`}
    >
      {showContact && (
      // sidebarSlot wraps together with the card into one flex-[3] item
      // (matching the outer row's shape on the Company Profile page — one
      // flex-[3] card + the flex-[1] checklist further down) rather than
      // becoming a third top-level flex item. A third item would add a
      // second 20px gap to the row, which — since flex-[N] divides
      // *remaining* space after gaps — would shrink the checklist to a
      // slightly different width than it has on Company Profile even at
      // matching flex-grow ratios.
      //
      // Without sidebarSlot (onboarding, Company Profile page), this
      // wrapper collapses via `lg:contents` instead of staying a normal
      // flex item — display:contents removes it from the box model, so the
      // card becomes a direct child of the outer row below, same as the
      // checklist. Without that, the wrapper's height exactly equals the
      // card's (its only child), leaving position:sticky zero room to move
      // within its own containing block — it never visibly sticks, even
      // though the class is applied.
      <div
        className={`flex min-w-0 flex-col gap-[20px] ${
          sidebarSlot
            ? `lg:flex-row lg:items-start ${bothShown ? "lg:flex-[1]" : "lg:flex-1"}`
            : mode === "edit"
              ? "lg:contents"
              : "xl:contents"
        }`}
      >
      <div
        className={`${mode === "edit" ? "animate-fade-in-up" : ""} ${cardClass} min-w-0 ${
          mode === "edit" ? "lg:sticky lg:top-[85px] lg:flex-1" : "xl:sticky xl:top-[22px] xl:flex-[1]"
        }`}
      >
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px] text-left">
          <h1 className="text-xl font-semibold text-[#141B2E]">{t("employerOnboarding.aboutYou")}</h1>
          <p className="mt-[6px] text-sm leading-[20px] text-[#4B5468]">
            {t("employerOnboarding.tellUsWhosRegisteringThisCompany")}
          </p>

          <div className="mt-[16px] grid grid-cols-1 gap-x-[14px] gap-y-[12px] sm:grid-cols-2">
            <div className="col-span-full flex items-center gap-[14px]">
              <input
                ref={avatarInputRef}
                type="file"
                accept={AVATAR_ACCEPT}
                className="hidden"
                onChange={(e) => handleAvatarFile(e.target.files)}
              />
              {/* Wrapped so the "phone verified" tick can sit on the avatar's edge. */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  data-db="onboarding.employer.avatar"
                  aria-label={avatarUrl ? t("employerOnboarding.changeProfilePhoto") : t("employerOnboarding.uploadProfilePhoto")}
                  className="flex h-[64px] w-[64px] shrink-0 items-center justify-center overflow-hidden rounded-full border border-black/[0.1] bg-[#F1F4F8] text-[#9AA3B2] hover:border-brand-teal-dark"
                >
                  {avatarUrl ? (
                    <img src={avatarUrl} referrerPolicy="no-referrer" alt={t("employerOnboarding.profile")} className="h-full w-full object-cover" />
                  ) : (
                    <UserIcon className="h-[26px] w-[26px]" />
                  )}
                </button>
                {phoneVerified && <PhoneVerifiedAvatarBadge />}
              </div>
              <div className="flex flex-col gap-[4px]">
                <div className="flex items-center gap-[10px]">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="rounded-full bg-[#F1F4F8] px-[12px] py-[6px] text-sm text-[#141B2E] hover:bg-black/[0.08]"
                  >
                    {avatarUrl ? t("employerOnboarding.changePhoto") : t("employerOnboarding.uploadPhoto")}
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={clearAvatar}
                      className="text-sm text-[#9AA3B2] hover:text-[#141B2E]"
                    >
                      {t("employerOnboarding.remove")}
                    </button>
                  )}
                </div>
                <p className={`text-xs ${avatarError ? "text-red-500" : "text-[#9AA3B2]"}`}>
                  {avatarError ?? t("employerOnboarding.photoHint")}
                </p>
              </div>
            </div>
            <Field db="onboarding.employer.contactName" required label={t("employerOnboarding.fullName")} htmlFor="contactName" className="col-span-full">
              <input
                id="contactName"
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder={t("employerOnboarding.eGAhmadZaki")}
                className={inputClass}
              />
            </Field>
            <Field db="onboarding.employer.contactRole" required label={t("employerOnboarding.yourRole")} htmlFor="contactRole" className="col-span-full">
              <Dropdown
                id="contactRole"
                label={t("employerOnboarding.yourRole")}
                value={contactRole}
                options={[
                  { value: "" as const, label: t("employerOnboarding.selectYourRole") },
                  ...CONTACT_ROLES.map((r) => ({ value: r, label: t(`employerOnboarding.contactRoles.${r}`) })),
                ]}
                onChange={(value) => setContactRole(value as (typeof CONTACT_ROLES)[number] | "")}
              />
            </Field>
            <Field db="onboarding.employer.contactPosition" required label={t("employerOnboarding.position")} htmlFor="contactPosition" className="col-span-full">
              <Dropdown
                id="contactPosition"
                label={t("employerOnboarding.position")}
                searchable
                searchPlaceholder={t("employerOnboarding.searchPositions")}
                value={contactPositionChoice}
                options={[
                  { value: "" as const, label: t("employerOnboarding.selectYourPosition") },
                  ...POSITIONS.map((p) => ({ value: p as (typeof POSITIONS)[number] | "" | "__other__", label: p })),
                  { value: OTHER_POSITION, label: t("employerOnboarding.other") },
                ]}
                onChange={(value) => setContactPositionChoice(value)}
              />
            </Field>
            {contactPositionChoice === OTHER_POSITION && (
              <Field db="onboarding.employer.contactPosition" required label={t("employerOnboarding.yourPosition")} htmlFor="contactPositionOther" className="col-span-full">
                <input
                  id="contactPositionOther"
                  type="text"
                  value={contactPositionOther}
                  onChange={(e) => setContactPositionOther(e.target.value)}
                  placeholder={t("employerOnboarding.eGSeniorGraphicDesigner")}
                  className={inputClass}
                />
              </Field>
            )}
            {/* Its own box: the number and its verification belong together.
                Framed with the employer gradient, like the cards. */}
            <div className="col-span-full rounded-[14px] bg-gradient-to-br from-brand-teal via-white to-brand-teal p-px">
            <div className="rounded-[13px] bg-brand-teal-page p-[12px]">
              <PhoneInput
                required
                id="contactPhone"
                db="onboarding.employer.contactPhone"
                label={t("employerOnboarding.phoneNumber")}
                accent="teal"
                value={contactPhone}
                onChange={setContactPhone}
                verifiable
                initialStatus={initialPhoneStatus}
                onVerifiedChange={setPhoneVerified}
              />
            </div>
            </div>
            <Field db="onboarding.employer.contactEmail" label={t("employerOnboarding.emailAddress")} htmlFor="contactEmail" className="col-span-full">
              <input
                id="contactEmail"
                type="email"
                value={contactEmail}
                disabled
                readOnly
                className={`${inputClass} cursor-not-allowed bg-[#F8FAFB] text-[#9AA3B2]`}
              />
            </Field>

            {!showCompany && (
              <div className="col-span-full mt-[8px] flex flex-col gap-[8px]">
                {error && <p className="text-xs text-red-500">{error}</p>}
                <button
                  type="button"
                  disabled={!formValid || submitting}
            data-db="onboarding.employer.finish"
                  onClick={() => handleSubmit()}
                  className="flex h-[38px] w-full items-center justify-center rounded-full bg-brand-teal-dark text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {submitting ? t("employerOnboarding.saving") : saveLabel}
                </button>
                {savedAt && !error && <p className="text-xs text-brand-teal-dark">{t("employerOnboarding.saved")}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
      {sidebarSlot && <div className="min-w-0 lg:flex-1">{sidebarSlot}</div>}
      </div>
      )}

      {showCompany && (
      <div className={`flex min-w-0 flex-col gap-[20px] ${mode === "edit" ? "lg:flex-1" : "xl:flex-[2]"}`}>
      {earnedBadges && <CompanyBadgesCard earnedBadges={earnedBadges} />}
      <div className={`${mode === "edit" ? "animate-fade-in-up" : ""} ${cardClass}`} style={mode === "edit" ? { animationDelay: "60ms" } : undefined}>
        <div className="@container relative overflow-hidden rounded-[19px] bg-white p-[16px] sm:p-[22px] text-left">
          {/* A fixed size (not the card's full height) — sized to the card,
              it grew as the card did and spread over the buttons beside it. */}
          <InlineIllustration
            src="/illustrations/company-name-web-search.svg"
            className="pointer-events-none absolute right-[8px] top-1/2 hidden h-[200px] w-[200px] -translate-y-1/2 [&>svg]:h-full [&>svg]:w-full @[34rem]:block"
          />

          <h1 className="relative text-xl font-semibold text-[#141B2E] @[34rem]:max-w-[calc(100%-220px)]">{t("employerOnboarding.companyName")}</h1>
          <p className="relative mt-[6px] text-sm leading-[20px] text-[#4B5468] @[34rem]:max-w-[calc(100%-220px)]">
            {t("employerOnboarding.wellUseThisToSearchPublic")}
          </p>

          <div className="relative mt-[16px] @[34rem]:max-w-[calc(100%-220px)]">
            <Field db="onboarding.employer.companyName" required label={t("employerOnboarding.companyName")} htmlFor="companyName">
              <div className="flex gap-[8px]">
                <input
                  ref={companyNameInputRef}
                  id="companyName"
                  type="text"
                  value={companyName}
                  onChange={(e) => {
                    // Editing the name invalidates any lookup already in
                    // flight for the old name — its response, when it
                    // arrives, must not apply to what's now a different company.
                    aiLookupRequestId.current++;
                    setCompanyName(e.target.value);
                  }}
                  onBlur={() => {
                    // Clicking/tabbing away mid-edit without hitting "Save"
                    // discards the change — reverts to whatever the field
                    // held before this "Edit" click, then re-locks. Gated on
                    // `hasConfirmedCompanyName` specifically (not just "is
                    // there a lookup baseline"), matching exactly what makes
                    // the "Edit" button itself appear — otherwise a resumed
                    // draft that has a name but was never actually confirmed
                    // via a completed lookup (lastLookedUpCompanyName gets
                    // set on restore either way, for isFreshCompany's own
                    // comparison) could lock on blur with no "Edit" button
                    // visible yet to undo it.
                    //
                    // Also skipped while `aiLookupLoading`: clicking "Fill
                    // with AI" mid-rename sets that flag synchronously,
                    // before the lookup itself resolves — which disables this
                    // input (it's `companyNameLocked || aiLookupLoading`) and
                    // the browser force-blurs a focused element the instant
                    // it's disabled, well before `companyNameLocked` itself
                    // ever flips true. Without this, that blur fired the
                    // revert mid-flight — discarding the just-typed name back
                    // to the old one while the lookup underneath kept running
                    // against the (already-captured) new name regardless,
                    // leaving the field showing the old name next to results
                    // that describe the new one.
                    if (!companyNameLocked && !aiLookupLoading && hasConfirmedCompanyName) {
                      if (preEditCompanyNameRef.current !== null) {
                        setCompanyName(preEditCompanyNameRef.current);
                      }
                      preEditCompanyNameRef.current = null;
                      setCompanyNameLocked(true);
                    }
                  }}
                  disabled={companyNameLocked || aiLookupLoading}
                  placeholder={t("employerOnboarding.eGMajuJayaSdnBhd")}
                  className={`${inputClass} min-w-0 flex-1 disabled:bg-[#F8FAFB] disabled:text-[#4B5468]`}
                />
                {hasConfirmedCompanyName &&
                  (companyNameLocked ? (
                    <button
                      type="button"
                      // Clicking this while the (still-focused) input is what
                      // it's about to unlock would otherwise blur it first —
                      // which the input's own onBlur reacts to by reverting
                      // and re-locking — before this onClick even runs.
                      // Suppressing the default mousedown behavior stops that
                      // blur from firing at all, same pattern RichTextEditor's
                      // own toolbar buttons use to protect their
                      // contentEditable's selection from the same kind of
                      // blur-stealing.
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        preEditCompanyNameRef.current = companyName;
                        setCompanyNameLocked(false);
                        // Deferred a tick — the input is still `disabled` in
                        // this same render, so focusing it now would no-op.
                        requestAnimationFrame(() => companyNameInputRef.current?.focus());
                      }}
                      aria-label={t("employerOnboarding.editCompanyName")}
                      className="flex h-[38px] shrink-0 items-center gap-[6px] whitespace-nowrap rounded-[12px] bg-[#F1F4F8] px-[14px] text-sm text-[#4B5468] hover:bg-black/[0.08]"
                    >
                      <PencilIcon className="h-[13px] w-[13px]" />
                      {t("employerOnboarding.edit")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      // Same blur-suppression as "Edit" above — otherwise
                      // clicking "Save" blurs the input first, which reverts
                      // the just-typed name before this onClick ever commits it.
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        // If this edit session didn't actually change
                        // anything (retyped the same name back), there's
                        // nothing new for "Fill with AI" to fetch — treat it
                        // the same as an actual completed lookup for this
                        // name, so the button correctly stays disabled
                        // instead of offering a pointless re-fetch. A
                        // genuine rename leaves `lastLookedUpCompanyName` as
                        // whatever the last real lookup was, which is what
                        // keeps "Fill with AI" enabled afterward.
                        if (preEditCompanyNameRef.current === companyName) {
                          lastLookedUpCompanyName.current = companyName;
                        }
                        preEditCompanyNameRef.current = null;
                        setCompanyNameLocked(true);
                      }}
                      aria-label={t("employerOnboarding.saveCompanyName")}
                      className="flex h-[38px] shrink-0 items-center gap-[6px] whitespace-nowrap rounded-[12px] bg-brand-teal-dark px-[14px] text-sm text-white hover:opacity-90"
                    >
                      <CheckIcon className="h-[13px] w-[13px]" />
                      {t("employerOnboarding.save")}
                    </button>
                  ))}
              </div>
              {/* The actions on their own row, so they never wrap into odd gaps. */}
              <div className="mt-[8px] flex flex-wrap gap-[8px]">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleAiLookup}
                  data-db="onboarding.employer.aiLookup"
                  // Enabled precisely when there's a name to look up that
                  // isn't the one already looked up:
                  // - Disabled while mid-edit (unlocked, not yet saved) once
                  //   there's a confirmed name to protect — "Save" the
                  //   rename first, rather than having two different ways to
                  //   commit an in-progress edit. Not gated on
                  //   `companyNameLocked` alone though: a brand-new
                  //   onboarding's very first entry starts unlocked with
                  //   nothing confirmed yet, and must still run its first
                  //   lookup directly.
                  // - Disabled once locked/idle if the name still matches
                  //   `lastLookedUpCompanyName` — nothing changed since the
                  //   last lookup, so there's nothing new to fetch. A
                  //   genuinely different (or first-ever) name re-enables it.
                  disabled={
                    !companyName.trim() ||
                    aiLookupLoading ||
                    (hasConfirmedCompanyName && !companyNameLocked) ||
                    companyName.trim() === lastLookedUpCompanyName.current
                  }
                  className={`flex h-[38px] shrink-0 items-center gap-[6px] whitespace-nowrap rounded-[12px] bg-[linear-gradient(45deg,var(--color-brand-teal-dark),var(--color-brand-gold))] px-[14px] text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${
                    aiLookupLoading ? "ai-fill-pulse" : ""
                  }`}
                >
                  <SiriOrb className="h-[14px] w-[14px]" active={aiLookupLoading} />
                  {aiLookupLoading ? t("employerOnboarding.lookingUp", { seconds: (aiLookupElapsedMs / 1000).toFixed(1) }) : t("employerOnboarding.fillWithAi")}
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowResetConfirm(true)}
                  disabled={aiLookupLoading}
                  aria-label={t("employerOnboarding.clearAiFilledDetails")}
                  className="h-[38px] shrink-0 whitespace-nowrap rounded-[12px] bg-[#F1F4F8] px-[14px] text-sm text-[#4B5468] hover:bg-black/[0.08] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("employerOnboarding.reset")}
                </button>
              </div>
              {(aiLookupStatus || aiLookupError) && (
                <p className={`mt-[6px] text-xs ${aiLookupError ? "text-red-500" : "text-brand-teal-dark"}`}>
                  {aiLookupError ??
                    `${aiLookupStatus}${
                      aiLookupTokens || aiLookupDurationMs
                        ? ` (${[
                            aiLookupTokens ? t("employerOnboarding.tokens", { tokens: aiLookupTokens }) : null,
                            aiLookupDurationMs ? `${(aiLookupDurationMs / 1000).toFixed(1)}s` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")})`
                        : ""
                    }`}
                </p>
              )}
            </Field>
          </div>
        </div>
      </div>

      <div className={`${mode === "edit" ? "animate-fade-in-up" : ""} ${cardClass}`} style={mode === "edit" ? { animationDelay: "240ms" } : undefined}>
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px] text-left">
          <h1 className="text-xl font-semibold text-[#141B2E]">{t("employerOnboarding.aboutYourCompany")}</h1>
          <p className="mt-[6px] text-sm leading-[20px] text-[#4B5468]">
            {t("employerOnboarding.tellUsABitAboutYour")}
          </p>

          <div className="mt-[16px] grid grid-cols-1 gap-x-[14px] gap-y-[12px] sm:grid-cols-2">
            <fieldset className="contents">
            <Field db="onboarding.employer.industry" required label={t("employerOnboarding.industry")} htmlFor="industry">
              <input
                id="industry"
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder={t("employerOnboarding.eGFBRetailLogistics")}
                className={inputClass}
              />
            </Field>
            <Field db="onboarding.employer.industryCategory" required label={t("employerOnboarding.industryCategory")} htmlFor="industryCategory">
              <Dropdown
                id="industryCategory"
                label={t("employerOnboarding.industryCategory")}
                value={industryCategory}
                options={[
                  { value: "" as const, label: t("employerOnboarding.selectIndustry") },
                  ...INDUSTRIES.map((i) => ({ value: i, label: i })),
                ]}
                onChange={(value) => setIndustryCategory(value as (typeof INDUSTRIES)[number] | "")}
                searchable
                searchPlaceholder={t("employerOnboarding.searchIndustries")}
              />
            </Field>
            <div className="col-span-full flex flex-col gap-[12px]">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#4B5468]">
                  {t("employerOnboarding.companyAddresses", { count: addresses.length })}
                </p>
                <button
                  type="button"
                  onClick={addAddress}
                  className="flex shrink-0 items-center gap-[4px] rounded-full bg-brand-teal-soft py-[6px] pl-[10px] pr-[12px] text-sm text-brand-teal-dark hover:bg-[#CFF4F6]"
                >
                  <PlusIcon className="h-[12px] w-[12px]" />
                  {t("employerOnboarding.addAnotherAddress")}
                </button>
              </div>

              {addresses.map((address, i) => (
                <div
                  key={address.key}
                  className="flex flex-col gap-[10px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]"
                >
                  <div className="flex items-center justify-between gap-[10px]">
                    <input
                      type="text"
                      value={address.label}
                      onChange={(e) => updateAddress(address.key, { label: e.target.value })}
                      placeholder={t("employerOnboarding.eGHeadquartersBranchOffice")}
                      className={`${inputClass} max-w-[260px]`}
                    />
                    {/* With more than one address, pick which one new job
                        postings start with (one address is always it). */}
                    {addresses.length > 1 &&
                      (address.key === jobDefaultKey ? (
                        <span className="ml-auto flex h-[28px] shrink-0 items-center gap-[5px] rounded-full bg-brand-teal-soft px-[10px] text-xs text-brand-teal-dark">
                          <CheckIcon className="h-[10px] w-[10px]" />
                          {t("employerOnboarding.defaultForJobPosts")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setJobDefault(address.key)}
                          className="ml-auto flex h-[28px] shrink-0 items-center rounded-full border border-black/[0.1] px-[10px] text-xs text-[#4B5468] hover:bg-black/[0.03]"
                        >
                          {t("employerOnboarding.setAsDefaultForJobPosts")}
                        </button>
                      ))}
                    {addresses.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeAddress(address.key)}
                        className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full text-[#9AA3B2] hover:bg-black/[0.06] hover:text-red-500"
                        aria-label={t("employerOnboarding.removeItem", { item: address.label || t("employerOnboarding.thisAddress") })}
                      >
                        <XIcon className="h-[12px] w-[12px]" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-x-[14px] gap-y-[10px] sm:grid-cols-2">
                    <Field db="onboarding.employer.addresses" required label={t("employerOnboarding.streetAddress")} htmlFor={address.key} className="col-span-full">
                      <AddressSearchInput
                        id={address.key}
                        value={address.addressLine1}
                        onChange={(addressLine1) => updateAddress(address.key, { addressLine1 })}
                        onPick={(suggestion, typed) => pickAddressSuggestion(address.key, suggestion, typed)}
                        onLeave={() => splitPastedAddress(address.key)}
                        placeholder={t("employerOnboarding.startTypingYourStreetOrBuilding")}
                        className={inputClass}
                      />
                    </Field>
                    <Field db="onboarding.employer.addresses" label={t("employerOnboarding.addressLine2Optional")} htmlFor={`${address.key}-line2`} className="col-span-full">
                      <input
                        id={`${address.key}-line2`}
                        type="text"
                        value={address.addressLine2}
                        onChange={(e) => updateAddress(address.key, { addressLine2: e.target.value })}
                        placeholder={t("employerOnboarding.eGUnit51Level")}
                        className={inputClass}
                      />
                    </Field>
                    {/* Postcode first — it fills in the city and state. */}
                    <Field db="onboarding.employer.addresses" required label={t("employerOnboarding.postcode")} htmlFor={`${address.key}-postcode`}>
                      <input
                        id={`${address.key}-postcode`}
                        type="text"
                        inputMode="numeric"
                        value={address.postcode}
                        onChange={(e) => handlePostcodeChange(address.key, e.target.value)}
                        placeholder={t("employerOnboarding.example", { value: "47300" })}
                        className={inputClass}
                      />
                    </Field>
                    <Field db="onboarding.employer.addresses" required label={t("employerOnboarding.city")} htmlFor={`${address.key}-city`}>
                      <input
                        id={`${address.key}-city`}
                        type="text"
                        value={address.city}
                        onChange={(e) => updateAddress(address.key, { city: e.target.value })}
                        placeholder={t("employerOnboarding.eGPetalingJaya")}
                        className={inputClass}
                      />
                    </Field>
                    {(() => {
                      const lookup = postcodeResults[address.key];
                      if (!lookup || lookup.postcode !== address.postcode) return null;
                      if (lookup.matches.length === 0) {
                        return (
                          <p className="col-span-full -mt-[4px] text-xs text-[#9AA3B2]">
                            {t("employerOnboarding.postcodeNotFound", { postcode: lookup.postcode })}
                          </p>
                        );
                      }
                      // The postcode's town(s), offered when there's a choice
                      // or the city typed differs from it.
                      const otherTowns = lookup.matches.filter((m) => m.city !== address.city);
                      if (lookup.matches.length === 1 && otherTowns.length === 0) return null;
                      return (
                        <div className="col-span-full -mt-[4px] flex flex-wrap items-center gap-[6px]">
                          <span className="text-xs text-[#9AA3B2]">
                            {lookup.matches.length > 1 ? t("employerOnboarding.townsForPostcode", { postcode: lookup.postcode }) : t("employerOnboarding.postcodeIsIn", { postcode: lookup.postcode })}
                          </span>
                          {lookup.matches.map((m) =>
                            m.city === address.city ? (
                              <span
                                key={m.city}
                                className="flex items-center gap-[4px] rounded-full bg-brand-teal-dark px-[10px] py-[3px] text-xs text-white"
                              >
                                <CheckIcon className="h-[9px] w-[9px]" />
                                {m.city}
                              </span>
                            ) : (
                              <button
                                key={m.city}
                                type="button"
                                onClick={() => pickPostcodeTown(address.key, m.city)}
                                className="rounded-full bg-brand-teal-soft px-[10px] py-[3px] text-xs text-brand-teal-dark hover:bg-[#CFF4F6]"
                              >
                                {lookup.matches.length > 1 ? m.city : `Use ${m.city}`}
                              </button>
                            ),
                          )}
                        </div>
                      );
                    })()}
                    <Field db="onboarding.employer.addresses" label={t("employerOnboarding.areaNeighbourhoodOptional")} htmlFor={`${address.key}-area`}>
                      <input
                        id={`${address.key}-area`}
                        type="text"
                        maxLength={80}
                        value={address.area ?? ""}
                        onChange={(e) => updateAddress(address.key, { area: e.target.value })}
                        placeholder={
                          areaLookupKeys[address.key]
                            ? t("employerOnboarding.findingArea")
                            : address.addressLine1.trim() && address.postcode.length === 5
                              ? t("employerOnboarding.areaPlaceholder")
                              : t("employerOnboarding.areaFilled")
                        }
                        className={inputClass}
                      />
                    </Field>
                    <Field db="onboarding.employer.addresses" required label={t("employerOnboarding.state")} htmlFor={`${address.key}-state`}>
                      <Dropdown
                        id={`${address.key}-state`}
                        label={t("employerOnboarding.state")}
                        value={address.state}
                        options={[
                          { value: "" as const, label: t("employerOnboarding.selectState") },
                          ...MALAYSIA_STATES.map((s) => ({ value: s, label: s })),
                        ]}
                        onChange={(value) =>
                          updateAddress(address.key, { state: value as (typeof MALAYSIA_STATES)[number] | "" })
                        }
                      />
                    </Field>
                    <Field db="onboarding.employer.addresses" label={t("employerOnboarding.country")} htmlFor={`${address.key}-country`}>
                      <input
                        id={`${address.key}-country`}
                        type="text"
                        value="Malaysia"
                        disabled
                        readOnly
                        className={`${inputClass} cursor-not-allowed bg-[#F8FAFB] text-[#9AA3B2]`}
                      />
                    </Field>
                  </div>
                  {isCompleteAddress(address) && (
                    <iframe
                      title={t("employerOnboarding.mapFor", { item: address.label || t("employerOnboarding.thisAddress") })}
                      src={`https://www.google.com/maps?q=${encodeURIComponent(
                        `${address.addressLine1}, ${address.addressLine2 ? `${address.addressLine2}, ` : ""}${address.area?.trim() ? `${address.area.trim()}, ` : ""}${address.city}, ${address.state} ${address.postcode}, Malaysia`,
                      )}&output=embed`}
                      loading="lazy"
                      className="h-[180px] w-full rounded-[12px] border border-black/[0.08]"
                    />
                  )}
                  {i === 0 && aiAddressSuggestion && (
                    <div className="flex flex-col gap-[8px] rounded-[12px] border border-brand-teal-dark/30 bg-brand-teal-page p-[12px] sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="flex items-center gap-[6px] text-xs text-brand-teal-dark">
                          <SiriOrb className="h-[12px] w-[12px]" />
                          {t("employerOnboarding.aiFoundDifferentAddress")}
                        </p>
                        <p className="mt-[2px] text-sm text-[#141B2E]">
                          {[
                            aiAddressSuggestion.addressLine1,
                            [aiAddressSuggestion.postcode, aiAddressSuggestion.city].filter(Boolean).join(" "),
                            aiAddressSuggestion.state !== aiAddressSuggestion.city ? aiAddressSuggestion.state : null,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-[6px]">
                        <button
                          type="button"
                          onClick={() => applyAiAddress(address.key)}
                          className="h-[30px] rounded-full bg-brand-teal-dark px-[12px] text-xs text-white hover:opacity-90"
                        >
                          {t("employerOnboarding.useThisAddress")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAiAddressSuggestion(null)}
                          className="h-[30px] rounded-full px-[10px] text-xs text-[#4B5468] hover:bg-black/[0.04]"
                        >
                          {t("employerOnboarding.keepMine")}
                        </button>
                      </div>
                    </div>
                  )}
                  {i === 0 && (
                    <p className="text-xs text-[#9AA3B2]">
                      {t("employerOnboarding.thisIsTheAddressFillWith")}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <Field db="onboarding.employer.companySize" required label={t("employerOnboarding.companySize")} htmlFor="companySize" className="col-span-full">
              <div
                id="companySize"
                role="radiogroup"
                aria-label={t("employerOnboarding.companySize")}
                className="grid h-[38px] grid-cols-5 gap-[4px] rounded-full border border-black/[0.1] p-[3px]"
              >
                {COMPANY_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    role="radio"
                    onClick={() => setCompanySize(size)}
                    aria-checked={companySize === size}
                    className="flex h-[30px] items-center justify-center whitespace-nowrap rounded-full text-xs sm:text-sm text-[#4B5468] transition-colors hover:bg-black/[0.03] aria-checked:bg-brand-teal-dark aria-checked:text-white aria-checked:hover:bg-brand-teal-dark"
                  >
                    {size}
                  </button>
                ))}
              </div>
            </Field>

            <Field db="onboarding.employer.benefits" label={t("employerOnboarding.defaultBenefits")} htmlFor="benefitInput" className="col-span-full">
              {/* Same layout as Facilities and Post a job: chips, then a text box with an Add button, then dashed "+" suggestions. */}
              {benefits.length > 0 && (
                <div className="mb-[10px] flex flex-wrap gap-[6px]">
                  {benefits.map((benefit) => (
                    <span
                      key={benefit}
                      className="flex items-center gap-[6px] rounded-full bg-brand-teal-dark py-[6px] pl-[12px] pr-[8px] text-xs text-white"
                    >
                      {benefit}
                      <button
                        type="button"
                        onClick={() => removeBenefit(benefit)}
                        aria-label={t("employerOnboarding.removeItem", { item: benefit })}
                        className="flex h-[16px] w-[16px] items-center justify-center rounded-full text-white/70 hover:bg-white/20 hover:text-white"
                      >
                        <XIcon className="h-[9px] w-[9px]" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex gap-[8px]">
                <input
                  id="benefitInput"
                  type="text"
                  value={benefitInput}
                  onChange={(e) => setBenefitInput(e.target.value)}
                  onKeyDown={handleBenefitKeyDown}
                  onBlur={addBenefit}
                  placeholder={t("employerOnboarding.addAnotherBenefit")}
                  className={`${inputClass} flex-1`}
                />
                <button
                  type="button"
                  // mousedown, so it runs before the box's blur adds the same text a second time.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    addBenefit();
                  }}
                  disabled={!benefitInput.trim()}
                  className="h-[38px] shrink-0 whitespace-nowrap rounded-[12px] bg-brand-teal-soft px-[14px] text-sm text-brand-teal-dark hover:bg-[#CFF4F6] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("employerOnboarding.add")}
                </button>
              </div>
              {SUGGESTED_BENEFITS.some((b) => !benefits.includes(b)) && (
                <div className="mt-[10px] flex flex-wrap gap-[6px]">
                  {/* The most common few first; the full list is one tap away. */}
                  {SUGGESTED_BENEFITS.filter((b) => !benefits.includes(b))
                    .slice(0, showAllBenefits ? undefined : BENEFITS_SHOWN_FIRST)
                    .map((benefit) => (
                    <button
                      key={benefit}
                      type="button"
                      onClick={() => addBenefitValue(benefit)}
                      className="flex items-center gap-[4px] rounded-full border border-dashed border-black/[0.15] py-[6px] pl-[12px] pr-[10px] text-sm text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark"
                    >
                      <PlusIcon className="h-[8px] w-[8px]" />
                      {benefit}
                    </button>
                  ))}
                  {!showAllBenefits && SUGGESTED_BENEFITS.filter((b) => !benefits.includes(b)).length > BENEFITS_SHOWN_FIRST && (
                    <button
                      type="button"
                      onClick={() => setShowAllBenefits(true)}
                      className="flex items-center rounded-full px-[10px] py-[6px] text-sm text-brand-teal-dark hover:underline"
                    >
                      {t("employerOnboarding.showAllCount", { count: SUGGESTED_BENEFITS.filter((b) => !benefits.includes(b)).length })}
                    </button>
                  )}
                </div>
              )}
            </Field>
            </fieldset>
          </div>
        </div>
      </div>

      <div className={`${mode === "edit" ? "animate-fade-in-up" : ""} ${cardClass}`} style={mode === "edit" ? { animationDelay: "180ms" } : undefined}>
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px] text-left">
          <h1 className="text-xl font-semibold text-[#141B2E]">{t("employerOnboarding.businessVerification")}</h1>
          <p className="mt-[6px] text-sm leading-[20px] text-[#4B5468]">
            {t("employerOnboarding.uploadYourSsmCertificateSoWe")}
          </p>

          <div className="mt-[16px] grid grid-cols-1 gap-x-[14px] gap-y-[12px] sm:grid-cols-2">
            <fieldset className="contents">
            <Field db="onboarding.employer.ssmNumber" required label={t("employerOnboarding.ssmRegistrationNumber")} htmlFor="ssmNumber">
              <input
                id="ssmNumber"
                type="text"
                value={ssmNumber}
                onChange={(e) => setSsmNumber(e.target.value)}
                placeholder={t("employerOnboarding.example", { value: "202301012345" })}
                className={inputClass}
              />
            </Field>

            <div className="col-span-full flex flex-col gap-[6px]">
              <p data-db="onboarding.employer.ssmDocument" className="text-xs text-[#4B5468]">{t("employerOnboarding.ssmCertificateBusinessRegistrationDocument")}</p>
              <input
                ref={ssmDocumentInputRef}
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleSsmDocumentFile(e.target.files)}
              />
              {ssmDocumentUrl ? (
                <div className="flex items-center justify-between gap-[10px] rounded-[12px] border border-[#EAEDF2] bg-[#F8FAFB] px-[14px] py-[10px]">
                  {/* A just-picked file is a data: URL, which browsers won't
                      open in a new tab — and during onboarding the stored
                      file only opens once the company exists — so both show
                      a note instead of a link until then. */}
                  {ssmDocumentUrl.startsWith("data:") || mode !== "edit" ? (
                    <span className="truncate text-sm text-[#141B2E]">
                      {t("employerOnboarding.ssmDocumentAttached")}{" "}
                      <span className="text-[#9AA3B2]">
                        · {mode === "edit" ? t("employerOnboarding.uploadsWhenYouSave") : t("employerOnboarding.sentForReviewWhenYouFinish")}
                      </span>
                    </span>
                  ) : (
                    <a
                      href={ssmDocumentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-sm text-brand-teal-dark hover:underline"
                    >
                      {ssmDocumentUrl.endsWith(".pdf") ? t("employerOnboarding.ssmDocumentPdf") : t("employerOnboarding.ssmDocument")}
                    </a>
                  )}
                  <div className="flex shrink-0 items-center gap-[6px]">
                    <button
                      type="button"
                      onClick={() => ssmDocumentInputRef.current?.click()}
                      className="rounded-full bg-white px-[12px] py-[6px] text-sm text-[#141B2E] shadow-[0_1px_3px_rgba(0,0,0,0.1)] hover:bg-black/[0.03]"
                    >
                      {t("employerOnboarding.replace")}
                    </button>
                    <button
                      type="button"
                      onClick={clearSsmDocument}
                      className="rounded-full px-[12px] py-[6px] text-sm text-[#9AA3B2] hover:text-[#141B2E]"
                    >
                      {t("employerOnboarding.remove")}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => ssmDocumentInputRef.current?.click()}
                  className="flex h-[44px] w-full items-center justify-center rounded-[12px] border border-dashed border-black/[0.15] text-sm text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark"
                >
                  {t("employerOnboarding.uploadDocument")}
                </button>
              )}
              <p className={`text-xs ${ssmDocumentError ? "text-red-500" : "text-[#9AA3B2]"}`}>
                {ssmDocumentError ?? t("employerOnboarding.ssmDocumentHint")}
              </p>

              {ssmVerificationStatus === "verified" ? (
                <span className="mt-[2px] inline-flex w-fit items-center gap-[6px] rounded-full bg-brand-teal-soft px-[10px] py-[4px] text-xs text-brand-teal-dark">
                  <VerifiedBadgeIcon className="h-[12px] w-[12px]" />
                  {t("employerOnboarding.verified")}
                </span>
              ) : ssmVerificationStatus === "pending" ? (
                <span className="mt-[2px] inline-flex w-fit items-center rounded-full bg-brand-gold-soft px-[10px] py-[4px] text-xs text-brand-gold-dark">
                  {t("employerOnboarding.pendingReview")}
                </span>
              ) : ssmVerificationStatus === "rejected" ? (
                <div className="mt-[2px] flex flex-col gap-[4px]">
                  <span className="inline-flex w-fit items-center rounded-full bg-[#FDE8E8] px-[10px] py-[4px] text-xs text-[#C0362C]">
                    {t("employerOnboarding.rejectedReUploadToTryAgain")}
                  </span>
                  {ssmRejectionReason && <p className="text-xs leading-[16px] text-[#4B5468]">{ssmRejectionReason}</p>}
                </div>
              ) : null}
            </div>
            </fieldset>
          </div>
        </div>
      </div>

      {/* The nice-to-haves. During onboarding they fold away under one
          optional card, so a new employer only meets what's required; on
          Company Profile they're always open. */}
      {mode !== "edit" && (
        <div className={cardClass}>
          <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px] text-left">
            <button
              type="button"
              onClick={() => setExtrasOpen((open) => !open)}
              aria-expanded={extrasOpen}
              className="flex w-full items-start justify-between gap-[12px] text-left"
            >
              <span className="min-w-0">
                <span className="block text-xl font-semibold text-[#141B2E]">
                  {t("employerOnboarding.standOut")} <span className="text-sm font-normal text-[#9AA3B2]">{t("employerOnboarding.optional")}</span>
                </span>
                <span className="mt-[6px] block text-sm leading-[20px] text-[#4B5468]">
                  {t("employerOnboarding.logoDescriptionPhotosFacilitiesAwardsAnd")}
                </span>
                {boostChecklist.length - boostChecklistRemaining > 0 && (
                  <span className="mt-[6px] block text-xs text-brand-teal-dark">
                    {t("employerOnboarding.alreadyFilled", { done: boostChecklist.length - boostChecklistRemaining, total: boostChecklist.length })}
                  </span>
                )}
              </span>
              <span className="mt-[4px] flex shrink-0 items-center gap-[6px] text-sm text-brand-teal-dark">
                {extrasOpen ? t("employerOnboarding.hide") : t("employerOnboarding.show")}
                <ChevronDownIcon className={`h-[9px] w-[9px] transition-transform ${extrasOpen ? "rotate-180" : ""}`} />
              </span>
            </button>
          </div>
        </div>
      )}
      {(mode === "edit" || extrasOpen) && (
      <>
      <div className={`${mode === "edit" ? "animate-fade-in-up" : ""} ${cardClass}`} style={mode === "edit" ? { animationDelay: "120ms" } : undefined}>
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px] text-left">
          <h1 className="text-xl font-semibold text-[#141B2E]">{t("employerOnboarding.companyProfile")}</h1>
          <p className="mt-[6px] text-sm leading-[20px] text-[#4B5468]">
            {t("employerOnboarding.yourLogoAndAShortDescription")}
          </p>

          <div className="mt-[16px] grid grid-cols-1 gap-x-[14px] gap-y-[12px] sm:grid-cols-2">
            <fieldset className="contents">
            {/* Cover banner — shown as cropped (3:1) on the Find companies
                card and the company page; the gradient is what visitors see
                until one is uploaded. */}
            <div className="col-span-full flex flex-col gap-[6px]">
              <p data-db="onboarding.employer.banner" className="text-xs text-[#4B5468]">{t("employerOnboarding.coverBannerOptional")}</p>
              <input
                ref={bannerInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleBannerFile(e.target.files)}
              />
              <div className="relative aspect-[3/1] w-full overflow-hidden rounded-[14px] border border-[#EAEDF2]">
                <CompanyBanner url={bannerUrl} />
                <div className="absolute bottom-[10px] right-[10px] flex items-center gap-[6px]">
                  <button
                    type="button"
                    onClick={() => bannerInputRef.current?.click()}
                    className="rounded-full bg-white/95 px-[12px] py-[6px] text-sm text-[#141B2E] shadow-[0_1px_3px_rgba(0,0,0,0.15)] hover:bg-white"
                  >
                    {bannerUrl ? t("employerOnboarding.changeBanner") : t("employerOnboarding.uploadBanner")}
                  </button>
                  {bannerUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setBannerUrl(null);
                        setBannerError(null);
                      }}
                      className="rounded-full bg-white/95 px-[12px] py-[6px] text-sm text-[#9AA3B2] shadow-[0_1px_3px_rgba(0,0,0,0.15)] hover:text-[#141B2E]"
                    >
                      {t("employerOnboarding.remove")}
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-[#9AA3B2]">
                {t("employerOnboarding.wideImageAtLeast1500500")}
              </p>
              {bannerError && <p className="text-xs text-red-500">{bannerError}</p>}
            </div>

            <div className="col-span-full flex items-center gap-[14px]">
              <input
                ref={logoInputRef}
                type="file"
                accept={LOGO_ACCEPT}
                className="hidden"
                onChange={(e) => handleLogoFile(e.target.files)}
              />
              <button
                id="logoUploadButton"
                  data-db="onboarding.employer.logo"
                type="button"
                onClick={() => logoInputRef.current?.click()}
                aria-label={logoUrl ? t("employerOnboarding.changeCompanyLogo") : t("employerOnboarding.uploadCompanyLogo")}
                className="flex h-[64px] w-[64px] shrink-0 items-center justify-center overflow-hidden rounded-[14px] border border-black/[0.1] bg-[#F1F4F8] text-[#9AA3B2] hover:border-brand-teal-dark"
              >
                {logoUrl ? (
                  <img src={logoUrl} alt={t("employerOnboarding.companyLogo")} className="h-full w-full object-cover" />
                ) : (
                  <UserIcon className="h-[26px] w-[26px]" />
                )}
              </button>
              <div className="flex flex-col gap-[4px]">
                <div className="flex items-center gap-[10px]">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="rounded-full bg-[#F1F4F8] px-[12px] py-[6px] text-sm text-[#141B2E] hover:bg-black/[0.08]"
                  >
                    {logoUrl ? t("employerOnboarding.changeLogo") : t("employerOnboarding.uploadLogo")}
                  </button>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={clearLogo}
                      className="text-sm text-[#9AA3B2] hover:text-[#141B2E]"
                    >
                      {t("employerOnboarding.remove")}
                    </button>
                  )}
                </div>
                <p className={`text-xs ${logoError ? "text-red-500" : "text-[#9AA3B2]"}`}>
                  {logoError ?? t("employerOnboarding.photoHint")}
                </p>
              </div>
            </div>
            <Field db="onboarding.employer.companyDescription" label={t("employerOnboarding.companyDescriptionOptional")} htmlFor="companyDescription" className="col-span-full">
              <RichTextEditor
                id="companyDescription"
                value={companyDescription}
                onChange={setCompanyDescription}
                placeholder={t("employerOnboarding.whatYourCompanyDoesAndWhat")}
              />
            </Field>

            <Field db="onboarding.employer.websiteUrl" label={t("employerOnboarding.websiteOptional")} htmlFor="websiteUrl">
              <input
                id="websiteUrl"
                type="url"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://..."
                className={inputClass}
              />
            </Field>
            <Field db="onboarding.employer.companyEmail" label={t("employerOnboarding.companyEmailOptional")} htmlFor="companyEmail">
              <input
                id="companyEmail"
                type="email"
                value={companyEmail}
                onChange={(e) => setCompanyEmail(e.target.value)}
                placeholder={t("employerOnboarding.eGInfoCompanyCom")}
                className={inputClass}
              />
              {!isValidOptionalEmail(companyEmail) && (
                <p className="mt-[4px] text-xs text-red-500">{t("employerOnboarding.enterAValidEmailAddress")}</p>
              )}
            </Field>
            <Field db="onboarding.employer.companyPhone" label={t("employerOnboarding.companyPhoneOptional")} htmlFor="companyPhone">
              <input
                id="companyPhone"
                type="tel"
                value={companyPhone}
                onChange={(e) => setCompanyPhone(e.target.value)}
                placeholder={t("employerOnboarding.example", { value: "03-1234 5678" })}
                className={inputClass}
              />
              {!isValidOptionalPhone(companyPhone) && (
                <p className="mt-[4px] text-xs text-red-500">{t("employerOnboarding.enterAValidMalaysianPhoneNumber")}</p>
              )}
            </Field>
            <Field db="onboarding.employer.companyLinkedin" label={t("employerOnboarding.linkedinOptional")} htmlFor="companyLinkedin">
              <input
                id="companyLinkedin"
                type="url"
                value={companyLinkedin}
                onChange={(e) => setCompanyLinkedin(e.target.value)}
                placeholder="https://linkedin.com/company/..."
                className={inputClass}
              />
            </Field>
            <Field db="onboarding.employer.companyFacebook" label={t("employerOnboarding.facebookOptional")} htmlFor="companyFacebook">
              <input
                id="companyFacebook"
                type="url"
                value={companyFacebook}
                onChange={(e) => setCompanyFacebook(e.target.value)}
                placeholder="https://facebook.com/..."
                className={inputClass}
              />
            </Field>
            <Field db="onboarding.employer.companyInstagram" label={t("employerOnboarding.instagramOptional")} htmlFor="companyInstagram">
              <input
                id="companyInstagram"
                type="url"
                value={companyInstagram}
                onChange={(e) => setCompanyInstagram(e.target.value)}
                placeholder="https://instagram.com/..."
                className={inputClass}
              />
            </Field>
            <Field db="onboarding.employer.foundedYear" label={t("employerOnboarding.foundedYearOptional")} htmlFor="foundedYear">
              <input
                id="foundedYear"
                type="number"
                min={1800}
                max={CURRENT_YEAR}
                step={1}
                value={foundedYear}
                onChange={(e) => setFoundedYear(e.target.value)}
                placeholder={t("employerOnboarding.example", { value: "2018" })}
                className={inputClass}
              />
              {!isValidFoundedYear(foundedYear) && (
                <p className="mt-[4px] text-xs text-red-500">
                  {t("employerOnboarding.foundedYearRange", { year: CURRENT_YEAR })}
                </p>
              )}
            </Field>
            <Field db="onboarding.employer.companyType" label={t("employerOnboarding.companyTypeOptional")} htmlFor="companyType" className="col-span-full">
              <Dropdown
                id="companyType"
                label={t("employerOnboarding.companyType")}
                value={companyType}
                options={[{ value: "" as const, label: t("employerOnboarding.notSet") }, ...COMPANY_TYPES.map((type) => ({ value: type, label: t(`employerOnboarding.companyTypes.${type}`) }))]}
                onChange={(value) => setCompanyType(value as (typeof COMPANY_TYPES)[number] | "")}
              />
            </Field>

            {officePhotoUrl && (
              <div className="col-span-full flex flex-col gap-[6px]">
                <p data-db="onboarding.employer.officePhoto" className="text-xs text-[#4B5468]">{t("employerOnboarding.officePhotoFromAiLookup")}</p>
                <div className="relative w-full max-w-[320px] overflow-hidden rounded-[14px] border border-[#EAEDF2]">
                  <img src={officePhotoUrl} alt={t("employerOnboarding.office")} className="h-[160px] w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setOfficePhotoUrl(null)}
                    aria-label={t("employerOnboarding.removeOfficePhoto")}
                    className="absolute right-[8px] top-[8px] flex h-[24px] w-[24px] items-center justify-center rounded-full bg-white/90 text-[#9AA3B2] hover:text-[#141B2E]"
                  >
                    <XIcon className="h-[11px] w-[11px]" />
                  </button>
                </div>
              </div>
            )}

            <div className="col-span-full flex flex-col gap-[10px]">
              <div className="flex items-center justify-between">
                <div>
                  <p data-db="onboarding.employer.recentNews" className="text-xs text-[#4B5468]">{t("employerOnboarding.recentNewsOptional")}</p>
                  <p className="text-xs text-[#9AA3B2]">
                    {t("employerOnboarding.filledByFillWithAiWhen")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRecentNews((prev) => [...prev, { title: "", url: "" }])}
                  className="flex shrink-0 items-center gap-[4px] rounded-full bg-brand-teal-soft py-[6px] pl-[10px] pr-[12px] text-sm text-brand-teal-dark hover:bg-[#CFF4F6]"
                >
                  <PlusIcon className="h-[10px] w-[10px]" />
                  {t("employerOnboarding.add")}
                </button>
              </div>
              {recentNews.map((item, index) => (
                <div
                  key={index}
                  className="flex flex-col gap-[10px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[12px]"
                >
                  <div className="flex items-start justify-between gap-[8px]">
                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) => updateNewsItem(index, { title: e.target.value })}
                      placeholder={t("employerOnboarding.headline")}
                      className={inputClass}
                    />
                    <button
                      type="button"
                      onClick={() => setRecentNews((prev) => prev.filter((_, i) => i !== index))}
                      aria-label={t("employerOnboarding.removeEntry")}
                      className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full text-[#9AA3B2] hover:bg-black/[0.08] hover:text-[#141B2E]"
                    >
                      <XIcon className="h-[10px] w-[10px]" />
                    </button>
                  </div>
                  <input
                    type="url"
                    value={item.url}
                    onChange={(e) => updateNewsItem(index, { url: e.target.value })}
                    placeholder={t("employerOnboarding.sourceUrlHttps")}
                    className={inputClass}
                  />
                </div>
              ))}
            </div>
            </fieldset>
          </div>
        </div>
      </div>

      {/* Your workplace — what it's like to work here. */}
      <div className={`${mode === "edit" ? "animate-fade-in-up" : ""} ${cardClass}`} style={mode === "edit" ? { animationDelay: "150ms" } : undefined}>
        <div className="rounded-[19px] bg-white p-[16px] text-left sm:p-[22px]">
          <h1 className="text-xl font-semibold text-[#141B2E]">{t("employerOnboarding.yourWorkplace")}</h1>
          <p className="mt-[6px] text-sm leading-[20px] text-[#4B5468]">
            {t("employerOnboarding.helpCandidatesPictureWorkingHereFill")}
          </p>

          <div className="mt-[16px] flex flex-col gap-[18px]">
            {/* Office & team photos */}
            <div>
              <div className="flex items-baseline justify-between gap-[8px]">
                <p data-db="onboarding.employer.galleryPhotos" className="text-xs text-[#4B5468]">{t("employerOnboarding.officeTeamPhotosOptional")}</p>
                <p className="text-xs text-[#9AA3B2]">
                  {galleryPhotos.length}/{MAX_GALLERY_PHOTOS}
                </p>
              </div>
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => void addGalleryFiles(e.target.files)}
              />
              <div
                className="mt-[8px] grid grid-cols-3 gap-[8px] sm:grid-cols-4"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void addGalleryFiles(e.dataTransfer.files);
                }}
              >
                {galleryPhotos.map((url, i) => (
                  <div key={url} className="group relative aspect-square overflow-hidden rounded-[14px] border border-[#EAEDF2] bg-[#F1F4F8]">
                    <img src={url} alt={t("employerOnboarding.workplacePhotoN", { n: i + 1 })} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setGalleryPhotos((prev) => prev.filter((p) => p !== url))}
                      aria-label={t("employerOnboarding.removePhotoN", { n: i + 1 })}
                      className="absolute right-[6px] top-[6px] flex h-[24px] w-[24px] items-center justify-center rounded-full bg-white/90 text-[#4B5468] shadow-[0_1px_3px_rgba(0,0,0,0.15)] hover:text-red-500"
                    >
                      <XIcon className="h-[9px] w-[9px]" />
                    </button>
                  </div>
                ))}
                {Array.from({ length: galleryUploading }, (_, i) => (
                  <div key={`uploading-${i}`} className="ai-fill-shimmer aspect-square rounded-[14px]" aria-label={t("employerOnboarding.uploadingPhoto")} />
                ))}
                {galleryPhotos.length + galleryUploading < MAX_GALLERY_PHOTOS && (
                  <button
                    id="galleryAddButton"
                  data-db="onboarding.employer.galleryPhotos"
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="flex aspect-square flex-col items-center justify-center gap-[6px] rounded-[14px] border border-dashed border-black/[0.15] text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark"
                  >
                    <PlusIcon className="h-[14px] w-[14px]" />
                    <span className="px-[6px] text-center text-xs">{t("employerOnboarding.addPhotos")}</span>
                  </button>
                )}
              </div>
              <p className={`mt-[6px] text-xs ${galleryError ? "text-red-500" : "text-[#9AA3B2]"}`}>
                {galleryError ??
                  t("employerOnboarding.galleryHint", { max: MAX_GALLERY_PHOTOS })}
              </p>
            </div>

            {/* Facilities */}
            <div id="facilities" tabIndex={-1} className="outline-none">
              <p data-db="onboarding.employer.facilities" className="text-xs text-[#4B5468]">{t("employerOnboarding.facilitiesOptional")}</p>
              {/* Same as Post a job's Benefits: the chosen ones as removable teal chips, a text box with an Add button, then dashed "+" suggestions. */}
              {facilities.length > 0 && (
                <div className="mt-[8px] flex flex-wrap gap-[6px]" role="group" aria-label={t("employerOnboarding.facilities")}>
                  {facilities.map((facility) => (
                    <span
                      key={facility}
                      className="flex items-center gap-[6px] rounded-full bg-brand-teal-dark py-[6px] pl-[12px] pr-[8px] text-xs text-white"
                    >
                      {facility}
                      <button
                        type="button"
                        onClick={() => toggleFacility(facility)}
                        aria-label={t("employerOnboarding.removeItem", { item: facility })}
                        className="flex h-[16px] w-[16px] items-center justify-center rounded-full text-white/70 hover:bg-white/20 hover:text-white"
                      >
                        <XIcon className="h-[9px] w-[9px]" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-[10px] flex gap-[8px]">
                <input
                  id="customFacility"
                  type="text"
                  value={customFacility}
                  maxLength={FACILITY_MAX}
                  disabled={customFacilityCount >= MAX_CUSTOM_FACILITIES}
                  onChange={(e) => {
                    setCustomFacility(e.target.value);
                    setCustomFacilityError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomFacility();
                    }
                  }}
                  placeholder={t("employerOnboarding.addAnotherFacility")}
                  aria-label={t("employerOnboarding.addYourOwnFacility")}
                  className={`${inputClass} flex-1`}
                />
                <button
                  type="button"
                  onClick={addCustomFacility}
                  disabled={!customFacility.trim() || customFacilityCount >= MAX_CUSTOM_FACILITIES}
                  className="h-[38px] shrink-0 whitespace-nowrap rounded-[12px] bg-brand-teal-soft px-[14px] text-sm text-brand-teal-dark hover:bg-[#CFF4F6] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("employerOnboarding.add")}
                </button>
              </div>
              {customFacilityError ? (
                <p className="mt-[6px] text-xs text-red-500">{customFacilityError}</p>
              ) : customFacilityCount > 0 ? (
                <p className="mt-[6px] text-xs text-[#9AA3B2]">
                  {t(customFacilityCount >= MAX_CUSTOM_FACILITIES ? "employerOnboarding.customFacilitiesFull" : "employerOnboarding.customFacilitiesCount", { count: customFacilityCount, max: MAX_CUSTOM_FACILITIES })}
                </p>
              ) : null}
              {FACILITIES.some((f) => !facilities.includes(f)) && (
                <div className="mt-[10px] flex flex-wrap gap-[6px]" role="group" aria-label={t("employerOnboarding.addAFacility")}>
                  {FACILITIES.filter((f) => !facilities.includes(f)).map((facility) => (
                    <button
                      key={facility}
                      type="button"
                      onClick={() => toggleFacility(facility)}
                      className="flex items-center gap-[4px] rounded-full border border-dashed border-black/[0.15] py-[6px] pl-[12px] pr-[10px] text-sm text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark"
                    >
                      <PlusIcon className="h-[8px] w-[8px]" />
                      {facility}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Dress code — one choice: the chosen one as a removable chip, the others as dashed suggestions. */}
            <div>
              <p data-db="onboarding.employer.dressCode" className="text-xs text-[#4B5468]">{t("employerOnboarding.dressCodeOptional")}</p>
              {dressCode && (
                <div className="mt-[8px] flex flex-wrap gap-[6px]">
                  <span className="flex items-center gap-[6px] rounded-full bg-brand-teal-dark py-[6px] pl-[12px] pr-[8px] text-xs text-white">
                    {t(`employerOnboarding.dressCodes.${dressCode}`)}
                    <button
                      type="button"
                      onClick={() => setDressCode("")}
                      aria-label={t("employerOnboarding.removeItem", { item: t(`employerOnboarding.dressCodes.${dressCode}`) })}
                      className="flex h-[16px] w-[16px] items-center justify-center rounded-full text-white/70 hover:bg-white/20 hover:text-white"
                    >
                      <XIcon className="h-[9px] w-[9px]" />
                    </button>
                  </span>
                </div>
              )}
              <div className="mt-[10px] flex flex-wrap gap-[6px]" role="group" aria-label={t("employerOnboarding.dressCode")}>
                {DRESS_CODES.filter((code) => code !== dressCode).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setDressCode(code)}
                    className="flex items-center gap-[4px] rounded-full border border-dashed border-black/[0.15] py-[6px] pl-[12px] pr-[10px] text-sm text-[#4B5468] hover:border-brand-teal-dark hover:text-brand-teal-dark"
                  >
                    <PlusIcon className="h-[8px] w-[8px]" />
                    {t(`employerOnboarding.dressCodes.${code}`)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Awards & leadership — trust signals. */}
      <div className={`${mode === "edit" ? "animate-fade-in-up" : ""} ${cardClass}`} style={mode === "edit" ? { animationDelay: "165ms" } : undefined}>
        <div className="rounded-[19px] bg-white p-[16px] text-left sm:p-[22px]">
          <h1 className="text-xl font-semibold text-[#141B2E]">{t("employerOnboarding.awardsLeadership")}</h1>
          <p className="mt-[6px] text-sm leading-[20px] text-[#4B5468]">
            {t("employerOnboarding.recognitionAndThePeopleBehindThe")}
          </p>

          <div className="mt-[16px] flex flex-col gap-[18px]">
            {/* Awards & certifications */}
            <div>
              <div className="flex items-center justify-between gap-[8px]">
                <p data-db="onboarding.employer.awards" className="text-xs text-[#4B5468]">{t("employerOnboarding.awardsCertificationsOptional")}</p>
                {awards.length < MAX_AWARDS && (
                  <button
                    type="button"
                    onClick={() => setAwards((prev) => [...prev, { title: "", year: "" }])}
                    className="flex shrink-0 items-center gap-[4px] rounded-full bg-brand-teal-soft py-[6px] pl-[10px] pr-[12px] text-sm text-brand-teal-dark hover:bg-[#CFF4F6]"
                  >
                    <PlusIcon className="h-[10px] w-[10px]" />
                    {t("employerOnboarding.addAward")}
                  </button>
                )}
              </div>
              {awards.length === 0 ? (
                <p className="mt-[6px] text-xs text-[#9AA3B2]">
                  {t("employerOnboarding.eGGreatPlaceToWork")}
                </p>
              ) : (
                <div className="mt-[8px] flex flex-col gap-[8px]">
                  {awards.map((award, index) => (
                    <div key={index} className="flex items-center gap-[8px]">
                      {/* Sized by their wrappers — the shared input style is full width. */}
                      <div className="min-w-0 flex-1">
                        <input
                          type="text"
                          value={award.title}
                          maxLength={AWARD_TITLE_MAX}
                          onChange={(e) => updateAward(index, { title: e.target.value })}
                          placeholder={t("employerOnboarding.awardOrCertification")}
                          aria-label={`Award ${index + 1}`}
                          className={inputClass}
                        />
                      </div>
                      <div className="w-[84px] shrink-0">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={award.year}
                          onChange={(e) => updateAward(index, { year: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                          placeholder={t("employerOnboarding.year")}
                          aria-label={t("employerOnboarding.awardYearN", { n: index + 1 })}
                          className={`${inputClass} ${isValidAwardYear(award.year) ? "" : "border-red-400"}`}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setAwards((prev) => prev.filter((_, i) => i !== index))}
                        aria-label={t("employerOnboarding.removeAwardN", { n: index + 1 })}
                        className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full text-[#9AA3B2] hover:bg-black/[0.06] hover:text-red-500"
                      >
                        <XIcon className="h-[11px] w-[11px]" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Leadership */}
            <div id="leadership" tabIndex={-1} className="outline-none">
              <div className="flex items-center justify-between gap-[8px]">
                <p data-db="onboarding.employer.leaders" className="text-xs text-[#4B5468]">{t("employerOnboarding.leadershipOptional")}</p>
                {leaders.length < MAX_LEADERS && (
                  <button
                    type="button"
                    onClick={() => setLeaders((prev) => [...prev, { name: "", title: "", photoUrl: null }])}
                    className="flex shrink-0 items-center gap-[4px] rounded-full bg-brand-teal-soft py-[6px] pl-[10px] pr-[12px] text-sm text-brand-teal-dark hover:bg-[#CFF4F6]"
                  >
                    <PlusIcon className="h-[10px] w-[10px]" />
                    {t("employerOnboarding.addPerson")}
                  </button>
                )}
              </div>
              <input
                ref={leaderPhotoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => void uploadLeaderPhoto(e.target.files?.[0])}
              />
              {leaders.length === 0 ? (
                <p className="mt-[6px] text-xs text-[#9AA3B2]">{t("employerOnboarding.leadershipHint", { max: MAX_LEADERS })}</p>
              ) : (
                <div className="mt-[8px] flex flex-col gap-[8px]">
                  {leaders.map((leader, index) => (
                    <div key={index} className="flex items-center gap-[10px] rounded-[14px] border border-[#EAEDF2] bg-[#F8FAFB] p-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          leaderPhotoTarget.current = index;
                          leaderPhotoInputRef.current?.click();
                        }}
                        aria-label={t(leader.photoUrl ? "employerOnboarding.changePhotoFor" : "employerOnboarding.addPhotoFor", { item: leader.name || t("employerOnboarding.thisPerson") })}
                        className="relative flex h-[52px] w-[52px] shrink-0 items-center justify-center overflow-hidden rounded-full border border-black/[0.1] bg-white text-[#9AA3B2] hover:border-brand-teal-dark"
                      >
                        {leader.photoUrl ? (
                          <img src={leader.photoUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <UserIcon className="h-[20px] w-[20px]" />
                        )}
                        {leaderUploading === index && <span className="ai-fill-shimmer absolute inset-0" />}
                      </button>
                      <div className="grid min-w-0 flex-1 grid-cols-1 gap-[6px] sm:grid-cols-2">
                        <input
                          type="text"
                          value={leader.name}
                          maxLength={LEADER_FIELD_MAX}
                          onChange={(e) => updateLeader(index, { name: e.target.value })}
                          placeholder={t("employerOnboarding.name")}
                          aria-label={t("employerOnboarding.personNameN", { n: index + 1 })}
                          className={inputClass}
                        />
                        <input
                          type="text"
                          value={leader.title}
                          maxLength={LEADER_FIELD_MAX}
                          onChange={(e) => updateLeader(index, { title: e.target.value })}
                          placeholder={t("employerOnboarding.roleEGFounderCeo")}
                          aria-label={t("employerOnboarding.personRoleN", { n: index + 1 })}
                          className={inputClass}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setLeaders((prev) => prev.filter((_, i) => i !== index))}
                        aria-label={t("employerOnboarding.removeItem", { item: leader.name || t("employerOnboarding.thisPerson") })}
                        className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full text-[#9AA3B2] hover:bg-black/[0.06] hover:text-red-500"
                      >
                        <XIcon className="h-[11px] w-[11px]" />
                      </button>
                    </div>
                  ))}
                  <p className={`text-xs ${leaderError ? "text-red-500" : "text-[#9AA3B2]"}`}>
                    {leaderError ?? t("employerOnboarding.leaderPhotoHint")}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      </>
      )}
      {/* Finish, with what's still missing right next to it — on a phone the
          checklist card is far below, so a greyed-out button alone would
          give no reason. */}
      <div className={`${mode === "edit" ? "animate-fade-in-up" : ""} ${cardClass}`}>
        <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px] text-left">
          {/* v1's sign-up referral code; filled in by a /ref/<code> link. */}
          {mode !== "edit" && (
            <Field db="onboarding.employer.referralCode" label={t("referrals.employer.onboardingLabel")} htmlFor="referralCode" className="mb-[16px]">
              <input
                id="referralCode"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                maxLength={60}
                autoComplete="off"
                placeholder={t("referrals.employer.onboardingPlaceholder")}
                className={inputClass}
              />
              {referralCode.trim().length >= 3 && referralCheck.data && !referralCheck.data.valid && (
                <p className="mt-[4px] text-xs text-red-500">{t("referrals.employer.onboardingInvalid")}</p>
              )}
            </Field>
          )}
          {!requiredChecklistComplete ? (
            <div className="mb-[12px]">
              <p className="text-sm text-[#141B2E]">{mode === "edit" ? t("employerOnboarding.stillNeededToSave") : t("employerOnboarding.stillNeededToFinish")}</p>
              <div className="mt-[8px] flex flex-wrap gap-[6px]">
                {requiredFieldChecklist
                  .filter((item) => !item.done)
                  .map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => goToField(item.fieldId)}
                      className="rounded-full border border-[#E8C9C4] bg-[#FBF3F2] px-[10px] py-[4px] text-xs text-[#A66A61] hover:underline"
                    >
                      {item.label}
                    </button>
                  ))}
              </div>
            </div>
          ) : (
            !formValid && <p className="mb-[12px] text-xs text-[#A66A61]">{t("employerOnboarding.checkTheFieldsMarkedInRed")}</p>
          )}
          {error && <p className="mb-[8px] text-xs text-red-500">{error}</p>}
          <button
            type="button"
            disabled={!formValid || submitting}
            data-db="onboarding.employer.finish"
            onClick={() => handleSubmit()}
            className="flex h-[38px] w-full items-center justify-center rounded-full bg-brand-teal-dark text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? t("employerOnboarding.saving") : saveLabel}
          </button>
          {savedAt && !error && <p className="mt-[8px] text-xs text-brand-teal-dark">{t("employerOnboarding.saved")}</p>}
        </div>
      </div>
      </div>
      )}

      <div
        className={`flex flex-col gap-[16px] ${
          mode === "edit" ? "lg:sticky lg:top-[85px] lg:w-[300px] lg:shrink-0" : "xl:sticky xl:top-[22px] xl:flex-[1]"
        }`}
      >
          <div
            className={
              requiredChecklistComplete
                ? cardClass
                : "rounded-[20px] bg-gradient-to-br from-[#A66A61] via-white to-[#A66A61] p-px shadow-[0_1px_2px_rgba(0,0,0,0.04),0_16px_40px_-24px_rgba(20,27,46,0.2)]"
            }
          >
          <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <p className="flex items-center gap-[8px] text-left text-lg font-semibold text-[#141B2E]">
              {t("employerOnboarding.required")}
              {requiredChecklistComplete && <ChecklistDoneBadge />}
            </p>
            <ul className="mt-[16px] flex flex-col gap-[4px]">
              {requiredFieldChecklist.map(({ label, done, fieldId }) => (
                <li key={label}>
                  <button
                    type="button"
                    disabled={done}
                    onClick={() => goToField(fieldId)}
                    className={`flex w-full items-center gap-[8px] text-left text-sm ${
                      done ? "cursor-default text-[#1F7A3F]" : "text-[#A66A61] hover:underline"
                    }`}
                  >
                    <span
                      className={`flex h-[14px] w-[14px] shrink-0 items-center justify-center rounded-full border ${
                        done ? "border-[#1F7A3F] bg-[#1F7A3F]" : "border-[#C99089]"
                      }`}
                    >
                      {done && <CheckIcon className="h-[8px] w-[8px] text-white" />}
                    </span>
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          </div>

          {showCompany && (
          <div className={cardClass}>
          <div className="rounded-[19px] bg-white p-[16px] sm:p-[22px]">
            <p className="flex items-center gap-[8px] text-left text-lg font-semibold text-[#141B2E]">
              {t("employerOnboarding.optional2")}
              {boostChecklistRemaining === 0 && <ChecklistDoneBadge />}
            </p>
            <ul className="mt-[16px] flex flex-col gap-[4px]">
              {boostChecklist.map(({ label, done, fieldId }) => (
                <li key={label}>
                  <button
                    type="button"
                    disabled={done}
                    onClick={() => goToField(fieldId)}
                    className={`flex w-full items-center gap-[8px] text-left text-sm ${
                      done
                        ? "cursor-default text-[#1F7A3F]"
                        : "text-[#4B5468] hover:text-brand-teal-dark hover:underline"
                    }`}
                  >
                    <span
                      className={`flex h-[14px] w-[14px] shrink-0 items-center justify-center rounded-full border ${
                        done ? "border-[#1F7A3F] bg-[#1F7A3F]" : "border-black/[0.15]"
                      }`}
                    >
                      {done && <CheckIcon className="h-[8px] w-[8px] text-white" />}
                    </span>
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          </div>
          )}
        </div>

      {showResetConfirm && (
        <Modal ariaLabel={t("employerOnboarding.resetCompanyDetails")} onClose={() => setShowResetConfirm(false)}>
          <h2 className="text-lg font-semibold text-[#141B2E]">{t("employerOnboarding.resetCompanyDetails")}</h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">
            {t("employerOnboarding.thisClearsTheCompanyNameAnd")}
          </p>
          <div className="mt-[18px] flex flex-col gap-[8px]">
            <button
              type="button"
              onClick={() => {
                setShowResetConfirm(false);
                resetAiFields();
              }}
              className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-red-500 hover:bg-red-50"
            >
              {t("employerOnboarding.resetEverything")}
            </button>
            <button
              type="button"
              onClick={() => setShowResetConfirm(false)}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("employerOnboarding.keepMyDetails")}
            </button>
          </div>
        </Modal>
      )}

      {showLeaveConfirm && (
        <Modal
          ariaLabel={t("employerOnboarding.leaveWithoutSaving")}
          onClose={() => {
            setShowLeaveConfirm(false);
            setPendingProceed(null);
          }}
        >
          <h2 className="text-lg font-semibold text-[#141B2E]">{t("employerOnboarding.leaveWithoutSaving")}</h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">
            {t("employerOnboarding.youveMadeChangesThatHaventBeen")}
          </p>
          <div className="mt-[18px] flex flex-col gap-[8px]">
            <button
              type="button"
              disabled={submitting || !formValid}
              onClick={saveAndLeave}
              className="flex h-[38px] items-center justify-center rounded-full bg-brand-teal-dark text-sm text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? t("employerOnboarding.saving") : t("employerOnboarding.saveChanges")}
            </button>
            <button
              type="button"
              onClick={discardAndLeave}
              className="flex h-[38px] items-center justify-center rounded-full border border-black/[0.1] text-sm text-red-500 hover:bg-red-50"
            >
              {t("employerOnboarding.discardChanges")}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowLeaveConfirm(false);
                setPendingProceed(null);
              }}
              className="flex h-[38px] items-center justify-center text-sm text-[#9AA3B2] hover:text-[#141B2E]"
            >
              {t("employerOnboarding.keepEditing")}
            </button>
          </div>
        </Modal>
      )}

      {showFinishSuccess && (
        <Modal
          ariaLabel={t("employerOnboarding.companyProfileComplete")}
          onClose={() => {
            setShowFinishSuccess(false);
            navigate({ to: "/employer/dashboard" });
          }}
        >
          <h2 className="text-lg font-semibold text-[#141B2E]">{t("employerOnboarding.youReAllSet")}</h2>
          <p className="mt-[10px] text-sm leading-[20px] text-[#4B5468]">
            {createNew
              ? t("employerOnboarding.newCompanyThanks")
              : t("employerOnboarding.onboardingThanks")}
          </p>
          <div className="mt-[20px] flex flex-col gap-[8px]">
            <button
              type="button"
              onClick={() => {
                setShowFinishSuccess(false);
                navigate({ to: "/employer/dashboard" });
              }}
              className="flex h-[38px] items-center justify-center rounded-full bg-brand-teal-dark text-sm text-white transition-opacity hover:opacity-90"
            >
              {t("employerOnboarding.takeMeToMyDashboard")}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
