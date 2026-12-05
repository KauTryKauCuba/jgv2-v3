import { member, organization, organizationAddress, organizationBadge, user } from "@jobgiga-app/db/schema/auth";
import { application, job } from "@jobgiga-app/db/schema/jobs";
import { and, asc, count, desc, eq, inArray, ne, or } from "drizzle-orm";
import { toIso, toPipelineStatus, toV1ApplicationStatus } from "../../shared/application-status";
import { toMalaysianMobileE164 } from "../../shared/phone";
import { liveJobWhere } from "../jobs/public-postings";
import { inChunks, loadEmployerResponsiveness } from "../jobs/queries";
import { fileUrl } from "../uploads";

// The redesign's public company data (lib/company-directory.ts and the
// landing pages' getEmployersWithPostings / getLatestActivePostings /
// getLatestShortlistAndInterviewActivity), on v1's organization tables.
// Only public-facing company details are ever read here — never the
// registering contact's name, phone or email, which belong to their
// account, not the company page.

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

/** "City, State" of each company's first saved address (its onboarding one). */
async function headlineLocations(db: AnyDb, organizationIds: string[]) {
	const rows = (await inChunks(organizationIds, (chunk) =>
		db
			.select({ organizationId: organizationAddress.organizationId, city: organizationAddress.city, state: organizationAddress.state })
			.from(organizationAddress)
			.where(inArray(organizationAddress.organizationId, chunk))
			.orderBy(asc(organizationAddress.sortOrder), asc(organizationAddress.createdAt)),
	)) as { organizationId: string; city: string | null; state: string | null }[];
	const out = new Map<string, string>();
	for (const r of rows) {
		if (out.has(r.organizationId)) continue;
		const text = [r.city, r.state].filter(Boolean).join(", ");
		if (text) out.set(r.organizationId, text);
	}
	return out;
}

/** Live (published) job counts per company. */
async function liveJobCounts(db: AnyDb, organizationIds?: string[]) {
	const rows = (await db
		.select({ organizationId: job.organizationId, n: count() })
		.from(job)
		.where(organizationIds ? liveJobWhere(inArray(job.organizationId, organizationIds)) : liveJobWhere())
		.groupBy(job.organizationId)) as { organizationId: string; n: number }[];
	return new Map(rows.map((r) => [r.organizationId, r.n]));
}

async function badgeKeysByCompany(db: AnyDb, organizationIds: string[]) {
	const rows = (await inChunks(organizationIds, (chunk) =>
		db
			.select({ organizationId: organizationBadge.organizationId, badgeKey: organizationBadge.badgeKey })
			.from(organizationBadge)
			.where(inArray(organizationBadge.organizationId, chunk)),
	)) as { organizationId: string; badgeKey: string }[];
	const out = new Map<string, string[]>();
	for (const r of rows) out.set(r.organizationId, [...(out.get(r.organizationId) ?? []), r.badgeKey]);
	return out;
}

const isVerified = (status: string | null) => status === "verified";

/** Every company, hiring ones first (most open roles), then A–Z. */
export async function listCompanyDirectory(db: AnyDb, origin: string, onlyIds?: string[]) {
	if (onlyIds && onlyIds.length === 0) return [];
	const rows = (await db
		.select({
			id: organization.id,
			companyName: organization.displayName,
			logoKey: organization.companyLogo,
			bannerKey: organization.bannerKey,
			industry: organization.industryCategory,
			industryText: organization.industry,
			companySize: organization.companySize,
			ssmStatus: organization.ssmVerificationStatus,
		})
		.from(organization)
		// Suspended by a platform admin (v1's organization.status): not listed.
		.where(ne(organization.status, "suspended"))) as AnyDb[];
	// Just these companies (a jobseeker's saved ones) — filtered here, not in
	// SQL, so a long list never hits D1's bound-parameter limit.
	const wanted = onlyIds ? new Set(onlyIds) : null;
	const companies = wanted ? rows.filter((c) => wanted.has(c.id as string)) : rows;
	const ids = companies.map((c) => c.id as string);
	const [locations, openRoles, badges] = await Promise.all([
		headlineLocations(db, ids),
		liveJobCounts(db),
		badgeKeysByCompany(db, ids),
	]);
	return companies
		.map((c) => ({
			id: c.id as string,
			companyName: c.companyName as string,
			logoUrl: fileUrl(origin, c.logoKey) ?? null,
			bannerUrl: fileUrl(origin, c.bannerKey) ?? null,
			industry: ((c.industry as string | null) || (c.industryText as string | null) || "") as string,
			companySize: (c.companySize as string | null) ?? "",
			location: locations.get(c.id) ?? null,
			openRoles: openRoles.get(c.id) ?? 0,
			badgeKeys: badges.get(c.id) ?? [],
			ssmVerified: isVerified(c.ssmStatus),
		}))
		.sort((a, b) => b.openRoles - a.openRoles || a.companyName.localeCompare(b.companyName));
}

export type DirectoryCompany = Awaited<ReturnType<typeof listCompanyDirectory>>[number];

/** Rich text (the Company Profile's description) → plain paragraphs. */
function toParagraphs(text: string | null): string[] {
	if (!text) return [];
	return text
		.replace(/<\/(p|li|div|h[1-6])>/gi, "\n")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.split(/\n+/)
		.map((line) => line.trim())
		.filter(Boolean);
}

const stringList = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && !!v.trim()) : []);

/** One company's public page: its details plus its open jobs. By id (or v1's slug). */
export async function getPublicCompany(db: AnyDb, origin: string, idOrSlug: string) {
	const [c] = (await db
		.select()
		.from(organization)
		.where(or(eq(organization.id, idOrSlug), eq(organization.slug, idOrSlug)))
		.limit(1)) as AnyDb[];
	if (!c || c.status === "suspended") return null;
	const id = c.id as string;

	const [addresses, jobs, badges, responsiveness, owner] = await Promise.all([
		db
			.select()
			.from(organizationAddress)
			.where(eq(organizationAddress.organizationId, id))
			.orderBy(asc(organizationAddress.sortOrder), asc(organizationAddress.createdAt)) as Promise<AnyDb[]>,
		db.select().from(job).where(liveJobWhere(eq(job.organizationId, id))).orderBy(desc(job.createdAt)) as Promise<AnyDb[]>,
		badgeKeysByCompany(db, [id]),
		loadEmployerResponsiveness(db, [id]),
		// Whether the company's owner verified their phone — only the yes/no, never the number.
		c.createdByUserId
			? (db
					.select({ memberPhone: member.phoneNumber, phone: user.phoneNumber, verified: user.phoneVerified })
					.from(member)
					.innerJoin(user, eq(user.id, member.userId))
					.where(and(eq(member.organizationId, id), eq(member.userId, c.createdByUserId)))
					.limit(1) as Promise<AnyDb[]>)
			: Promise.resolve([] as AnyDb[]),
	]);
	const ownerRow = owner[0];
	const e164 = ownerRow ? toMalaysianMobileE164((ownerRow.memberPhone as string | null) ?? "") : null;
	const contactVerified = !!e164 && !!ownerRow?.verified && ownerRow.phone === e164;
	const first = addresses[0];
	const responsive = responsiveness.get(id) ?? null;

	return {
		id,
		companyName: c.displayName as string,
		logoUrl: fileUrl(origin, c.companyLogo) ?? null,
		bannerUrl: fileUrl(origin, c.bannerKey) ?? null,
		industry: ((c.industryCategory as string | null) || (c.industry as string | null) || "") as string,
		// The company's own words for its industry, shown when it differs.
		industryDetail: (c.industry as string | null) ?? null,
		companySize: (c.companySize as string | null) ?? "",
		companyType: (c.companyType as string | null) ?? null,
		foundedYear: (c.foundedYear as number | null) ?? null,
		joinedAt: toIso(c.createdAt).slice(0, 7),
		location: first ? [first.city, first.state].filter(Boolean).join(", ") : "",
		ssmVerified: isVerified(c.ssmVerificationStatus),
		contactVerified,
		description: toParagraphs(c.description),
		benefits: stringList(c.benefits),
		facilities: stringList(c.facilities),
		dressCode: (c.dressCode as string | null) || null,
		awards: (Array.isArray(c.awards) ? c.awards : []) as { title: string; year: number | null }[],
		leaders: ((Array.isArray(c.leaders) ? c.leaders : []) as { name: string; title: string; photoKey: string | null }[]).map((l) => ({
			name: l.name,
			title: l.title,
			photoUrl: fileUrl(origin, l.photoKey) ?? null,
		})),
		addresses: addresses.map((a) => ({
			id: a.id as string,
			label: (a.label as string | null) ?? "",
			addressLine1: a.addressLine1 as string,
			addressLine2: (a.addressLine2 as string | null) ?? undefined,
			area: (a.area as string | null) ?? undefined,
			postcode: (a.postcode as string | null) ?? "",
			city: (a.city as string | null) ?? "",
			state: (a.state as string | null) ?? "",
		})),
		// The company's general contact details (not the registering contact's).
		email: (c.email as string | null) || null,
		phone: (c.phoneNumber as string | null) || null,
		websiteUrl: (c.website as string | null) || null,
		linkedinUrl: (c.linkedinUrl as string | null) || null,
		facebookUrl: (c.facebookUrl as string | null) || null,
		instagramUrl: (c.instagramUrl as string | null) || null,
		badgeKeys: badges.get(id) ?? [],
		responsiveness: responsive
			? { medianHours: responsive.medianHours, responseRate: responsive.responseRate, sampleSize: responsive.sampleSize }
			: null,
		jobs: jobs.map((j) => ({
			id: j.id as string,
			slug: (j.slug as string | null) ?? (j.id as string),
			title: j.title as string,
			location: (j.location as string | null) ?? "",
			employmentType: j.employmentType as string,
			workArrangement: j.work_arrangement === "on-site" ? "onsite" : ((j.work_arrangement as string | null) ?? "onsite"),
			salaryMin: (j.salaryMin as number | null) ?? null,
			salaryMax: (j.salaryMax as number | null) ?? null,
			salaryPeriod: ((j.salaryPeriod as string | null) ?? "month") as "hour" | "day" | "month" | "year",
			showSalary: Boolean(j.showSalary),
		})),
	};
}

export type PublicCompany = NonNullable<Awaited<ReturnType<typeof getPublicCompany>>>;

/**
 * The redesign's getEmployersWithPostings: every company that has posted a
 * job, most live postings first, then most postings overall.
 */
export async function employersWithPostings(db: AnyDb, origin: string, limit: number) {
	const totals = (await db
		.select({ organizationId: job.organizationId, n: count() })
		.from(job)
		.groupBy(job.organizationId)) as { organizationId: string; n: number }[];
	if (totals.length === 0) return [];
	const live = await liveJobCounts(db);
	const top = totals
		.map((t) => ({ id: t.organizationId, total: t.n, active: live.get(t.organizationId) ?? 0 }))
		.sort((a, b) => b.active - a.active || b.total - a.total)
		.slice(0, limit);
	const ids = top.map((t) => t.id);
	const [orgs, locations] = await Promise.all([
		db
			.select({
				id: organization.id,
				name: organization.displayName,
				logo: organization.companyLogo,
				industry: organization.industryCategory,
				industryText: organization.industry,
			})
			.from(organization)
			.where(and(inArray(organization.id, ids), ne(organization.status, "suspended"))) as Promise<AnyDb[]>,
		headlineLocations(db, ids),
	]);
	const byId = new Map(orgs.map((o) => [o.id as string, o]));
	return top
		.filter((t) => byId.has(t.id))
		.map((t) => {
			const o = byId.get(t.id)!;
			return {
				id: t.id,
				companyName: o.name as string,
				industry: ((o.industry as string | null) || (o.industryText as string | null) || "") as string,
				location: locations.get(t.id) ?? "",
				logoUrl: fileUrl(origin, o.logo) ?? null,
				activeCount: t.active,
				totalCount: t.total,
			};
		});
}

/** The redesign's getLatestActivePostings: one row per live posting, newest first. */
export async function latestActivePostings(db: AnyDb, origin: string, limit: number) {
	const rows = (await db
		.select({ id: job.id, title: job.title, createdAt: job.createdAt, companyName: organization.displayName, logo: organization.companyLogo })
		.from(job)
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.where(liveJobWhere())
		.orderBy(desc(job.createdAt))
		.limit(limit)) as AnyDb[];
	return rows.map((r) => ({
		id: r.id as string,
		title: r.title as string,
		companyName: r.companyName as string,
		companyLogoUrl: fileUrl(origin, r.logo) ?? null,
		createdAt: toIso(r.createdAt),
	}));
}

/**
 * The redesign's getLatestShortlistAndInterviewActivity: the latest
 * shortlist / interview moves across every company. No candidate identity —
 * it's proof employers are moving people along, not a peek at anyone.
 */
export async function latestShortlistAndInterviewActivity(db: AnyDb, origin: string, limit: number) {
	const rows = (await db
		.select({
			id: application.id,
			status: application.status,
			updatedAt: application.updatedAt,
			jobTitle: job.title,
			companyName: organization.displayName,
			logo: organization.companyLogo,
		})
		.from(application)
		.innerJoin(job, eq(job.id, application.jobId))
		.innerJoin(organization, eq(organization.id, job.organizationId))
		.where(inArray(application.status, [toV1ApplicationStatus("shortlisted"), toV1ApplicationStatus("interview")]))
		.orderBy(desc(application.updatedAt))
		.limit(limit)) as AnyDb[];
	return rows.map((r) => ({
		id: r.id as string,
		status: toPipelineStatus(r.status) === "interview" ? ("interview" as const) : ("shortlisted" as const),
		jobTitle: r.jobTitle as string,
		companyName: r.companyName as string,
		companyLogoUrl: fileUrl(origin, r.logo) ?? null,
		updatedAt: toIso(r.updatedAt),
	}));
}
