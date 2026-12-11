import { salesInquiry } from "@jobgiga-app/db/schema/sales-inquiry";
import { ORPCError } from "@orpc/server";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure, publicProcedure } from "../index";
import { DISPOSABLE_EMAIL_MESSAGE, isDisposableEmail } from "../lib/disposable-email";
import { assertIpRateLimit, RATE_LIMIT_MESSAGE } from "../lib/rate-limit";
import { toIso } from "../shared/application-status";
import { EMPLOYEE_BANDS, LEAD_STATUSES, type LeadStatus, type LeadType, PARTNERSHIP_TYPES } from "../shared/leads";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's salesInquiry router (packages/api/src/routers/salesInquiry.ts): the
// public HRGiga forms, and the leads on Superadmin → Leads.

const EMAIL_MAX_PER_HOUR = 3;
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional();
const email = z.string().trim().email().max(254);

const demoFields = {
	firstName: text(100),
	lastName: text(100),
	email,
	companyName: text(200),
	employeeCountBand: z.enum(EMPLOYEE_BANDS),
	phoneCountryCode: text(10),
	phone: text(30),
	jobTitle: optionalText(200),
	hrManagementMethod: optionalText(100),
	hrManagementOther: optionalText(200),
	modulesInterested: z.array(z.string().trim().min(1).max(50)).max(10).optional(),
	message: optionalText(2000),
};
const partnershipFields = {
	fullName: text(200),
	jobTitle: text(200),
	email,
	companyName: text(200),
	phoneCountryCode: text(10),
	phone: text(30),
	companyWebsite: optionalText(500),
	partnershipTypes: z.array(z.enum(PARTNERSHIP_TYPES)).min(1),
	partnershipOtherNote: optionalText(500),
	message: optionalText(2000),
};
type DemoInput = z.infer<z.ZodObject<typeof demoFields>>;
type PartnershipInput = z.infer<z.ZodObject<typeof partnershipFields>>;

const demoValues = (input: DemoInput) => ({
	inquiryType: "demo_request" as const,
	firstName: input.firstName,
	lastName: input.lastName,
	fullName: `${input.firstName} ${input.lastName}`,
	email: input.email.toLowerCase(),
	phone: input.phone,
	phoneCountryCode: input.phoneCountryCode,
	companyName: input.companyName,
	employeeCountBand: input.employeeCountBand,
	jobTitle: input.jobTitle || null,
	hrManagementMethod: input.hrManagementMethod || null,
	hrManagementOther: input.hrManagementOther || null,
	modulesInterested: input.modulesInterested?.length ? JSON.stringify(input.modulesInterested) : null,
	message: input.message || null,
});
const partnershipValues = (input: PartnershipInput) => ({
	inquiryType: "partnership" as const,
	fullName: input.fullName,
	jobTitle: input.jobTitle,
	email: input.email.toLowerCase(),
	phone: input.phone,
	phoneCountryCode: input.phoneCountryCode,
	companyName: input.companyName,
	companyWebsite: input.companyWebsite || null,
	partnershipTypes: JSON.stringify(input.partnershipTypes),
	partnershipOtherNote: input.partnershipTypes.includes("others") ? input.partnershipOtherNote || null : null,
	message: input.message || null,
});

/** v1's limits on the public forms: per IP, per email, and no throwaway addresses. */
async function assertPublicLead(db: AnyDb, headers: Headers, type: LeadType, rawEmail: string) {
	assertIpRateLimit(type, headers);
	const address = rawEmail.toLowerCase();
	if (isDisposableEmail(address)) throw new ORPCError("BAD_REQUEST", { message: DISPOSABLE_EMAIL_MESSAGE });
	const [row] = await db
		.select({ n: sql<number>`count(*)` })
		.from(salesInquiry)
		.where(
			and(
				eq(salesInquiry.email, address),
				eq(salesInquiry.inquiryType, type),
				gte(salesInquiry.createdAt, sql`datetime('now', '-1 hour')`),
			),
		);
	if (Number(row?.n ?? 0) >= EMAIL_MAX_PER_HOUR) throw new ORPCError("TOO_MANY_REQUESTS", { message: RATE_LIMIT_MESSAGE });
}

function listOf(json: string | null): string[] {
	try {
		const value = JSON.parse(json ?? "[]");
		return Array.isArray(value) ? value.map(String) : [];
	} catch {
		return [];
	}
}

export const salesInquiryRouter = {
	requestDemo: publicProcedure
		.input(z.object({ ...demoFields, sourcePage: optionalText(200), locale: optionalText(20) }))
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			await assertPublicLead(db, context.headers, "demo_request", input.email);
			await db.insert(salesInquiry).values({
				id: crypto.randomUUID(),
				...demoValues(input),
				// The demo form has no consent boxes; sending it is the consent (v1).
				consentContact: true,
				consentPrivacy: true,
				sourcePage: input.sourcePage || null,
				locale: input.locale || null,
			});
			return { success: true };
		}),

	submitPartnership: publicProcedure
		.input(
			z.object({
				...partnershipFields,
				consentContact: z.literal(true),
				consentPrivacy: z.literal(true),
				sourcePage: optionalText(200),
				locale: optionalText(20),
			}),
		)
		.handler(async ({ input, context }) => {
			const db = context.db as AnyDb;
			if (input.partnershipTypes.includes("others") && !input.partnershipOtherNote) {
				throw new ORPCError("BAD_REQUEST", { message: "Please say what kind of partnership." });
			}
			await assertPublicLead(db, context.headers, "partnership", input.email);
			await db.insert(salesInquiry).values({
				id: crypto.randomUUID(),
				...partnershipValues(input),
				consentContact: true,
				consentPrivacy: true,
				sourcePage: input.sourcePage || null,
				locale: input.locale || null,
			});
			return { success: true };
		}),

	list: adminProcedure.handler(async ({ context }) => {
		const rows = (await (context.db as AnyDb)
			.select()
			.from(salesInquiry)
			.orderBy(desc(salesInquiry.createdAt))
			.limit(5000)) as (typeof salesInquiry.$inferSelect)[];
		return rows.map((r) => ({
			...r,
			inquiryType: r.inquiryType as string,
			status: r.status as LeadStatus,
			fullName: r.fullName ?? [r.firstName, r.lastName].filter(Boolean).join(" "),
			modulesInterested: listOf(r.modulesInterested),
			partnershipTypes: listOf(r.partnershipTypes),
			createdAt: toIso(r.createdAt),
			updatedAt: toIso(r.updatedAt),
		}));
	}),

	/** How many haven't been looked at (the sidebar's count). */
	countNew: adminProcedure.handler(async ({ context }) => {
		const [row] = await (context.db as AnyDb)
			.select({ n: sql<number>`count(*)` })
			.from(salesInquiry)
			.where(eq(salesInquiry.status, "new"));
		return { count: Number(row?.n ?? 0) };
	}),

	/** A lead typed in by an admin (a call, an event). No consent is recorded: they didn't send a form. */
	create: adminProcedure
		.input(
			z.discriminatedUnion("inquiryType", [
				z.object({ inquiryType: z.literal("demo_request"), ...demoFields, internalNotes: optionalText(2000) }),
				z.object({ inquiryType: z.literal("partnership"), ...partnershipFields, internalNotes: optionalText(2000) }),
			]),
		)
		.handler(async ({ input, context }) => {
			const id = crypto.randomUUID();
			await (context.db as AnyDb).insert(salesInquiry).values({
				id,
				...(input.inquiryType === "demo_request" ? demoValues(input) : partnershipValues(input)),
				internalNotes: input.internalNotes || null,
				consentContact: false,
				consentPrivacy: false,
				sourcePage: "/superadmin/leads",
			});
			return { id };
		}),

	updateStatus: adminProcedure
		.input(z.object({ id: z.string().min(1), status: z.enum(LEAD_STATUSES), internalNotes: optionalText(2000) }))
		.handler(async ({ input, context }) => {
			const updated = await (context.db as AnyDb)
				.update(salesInquiry)
				.set({ status: input.status, ...(input.internalNotes !== undefined ? { internalNotes: input.internalNotes || null } : {}) })
				.where(eq(salesInquiry.id, input.id))
				.returning({ id: salesInquiry.id });
			if (updated.length === 0) throw new ORPCError("NOT_FOUND", { message: "Lead not found." });
			return { success: true };
		}),
};
