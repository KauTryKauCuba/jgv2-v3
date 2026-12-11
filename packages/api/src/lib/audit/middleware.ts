import { member } from "@jobgiga-app/db/schema/auth";
import { auditLogs } from "@jobgiga-app/db/schema/audit";
import { and, eq } from "drizzle-orm";
import { AUDITED_ACTIONS } from "./actions";

// biome-ignore lint: db is driver-specific (D1 vs bun-sqlite), loosely typed here.
type AnyDb = any;

// v1's emitAudit, as one oRPC middleware on every procedure (packages/api
// index.ts) instead of a call in each handler: for the actions in
// actions.ts it writes one audit_logs row per call — who (denormalised, as
// v1), the company and their role in it, the action, the record, the
// before/after values, IP and browser, and success or failure (with the
// error). A handler adds what only it knows through `context.audit`:
//   context.audit.set({ oldValues, newValues, resourceId, organizationId })
// Never throws: a failed audit write must not fail the action.

export type AuditNote = {
	resourceType?: string;
	resourceId?: string | null;
	organizationId?: string | null;
	oldValues?: unknown;
	newValues?: unknown;
};

export type AuditContext = { set: (note: AuditNote) => void };

const MAX_JSON = 8000;
const SECRET_KEY = /pass(word)?|secret|token|otp|apikey/i;

/** Inputs as JSON: files as name/size/type, IC numbers masked, long text cut, secrets dropped. */
export function sanitizeForAudit(value: unknown, depth = 0): unknown {
	if (value === null || value === undefined) return value ?? null;
	if (typeof File !== "undefined" && value instanceof File) return { file: value.name, size: value.size, type: value.type };
	if (typeof value === "string") {
		if (value.startsWith("data:")) return `[data URL, ${value.length} chars]`;
		return value.length > 500 ? `${value.slice(0, 500)}…` : value;
	}
	if (typeof value !== "object") return value;
	if (depth > 4) return "[…]";
	if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitizeForAudit(v, depth + 1));
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
		if (SECRET_KEY.test(k)) continue;
		if (/^ic(Number)?$/i.test(k) && typeof v === "string") {
			const digits = v.replace(/\D/g, "");
			out[k] = digits.length > 4 ? `******-**-${digits.slice(-4)}` : "****";
			continue;
		}
		out[k] = sanitizeForAudit(v, depth + 1);
	}
	return out;
}

function toJson(value: unknown): string | null {
	if (value === undefined || value === null) return null;
	try {
		const text = JSON.stringify(sanitizeForAudit(value));
		return text.length > MAX_JSON ? `${text.slice(0, MAX_JSON)}…` : text;
	} catch {
		return null;
	}
}

export function clientIp(headers: Headers | undefined): string | null {
	if (!headers) return null;
	return (
		headers.get("cf-connecting-ip") ||
		headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
		headers.get("x-real-ip") ||
		null
	);
}

type AuditArgs = {
	context: {
		db?: unknown;
		headers?: Headers;
		session?: { user: { id: string; email?: string | null; role?: string | null } } | null;
		activeOrganizationId?: string | null;
		waitUntil?: (p: Promise<unknown>) => void;
	};
	path: readonly string[];
	input: unknown;
};

/**
 * Starts tracking one call: `audit` goes into the handler's context, and
 * `finish` writes the row (audited actions only) once the call has ended.
 */
export function startAudit({ context, path, input }: AuditArgs) {
	const note: AuditNote = {};
	const audit: AuditContext = { set: (n) => Object.assign(note, n) };
	const action = path.join(".");
	const spec = AUDITED_ACTIONS[action];

	async function finish(output: unknown, error?: unknown) {
		const user = context.session?.user;
		const db = context.db as AnyDb;
		// Only signed-in callers are recorded (an anonymous call never reaches these actions).
		if (!spec || !user || !db) return;
		const status = error === undefined ? "success" : "failure";
		const errorMessage =
			error === undefined ? null : error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
		const write = (async () => {
			const inputRecord = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
			const outputRecord = (output && typeof output === "object" ? output : {}) as Record<string, unknown>;
			const resourceId =
				note.resourceId ??
				(spec.id ? (inputRecord[spec.id] as string | undefined) : undefined) ??
				(typeof outputRecord.id === "string" ? outputRecord.id : undefined) ??
				null;
			const organizationId = note.organizationId ?? context.activeOrganizationId ?? null;
			let orgMemberRole: string | null = null;
			if (organizationId) {
				const [m] = (await db
					.select({ level: member.accessLevel })
					.from(member)
					.where(and(eq(member.organizationId, organizationId), eq(member.userId, user.id)))
					.limit(1)) as { level: string | null }[];
				orgMemberRole = m?.level ?? null;
			}
			await db.insert(auditLogs).values({
				id: crypto.randomUUID(),
				userId: user.id,
				userEmail: user.email ?? null,
				userRole: user.role ?? "user",
				organizationId: orgMemberRole ? organizationId : (note.organizationId ?? null),
				orgMemberRole,
				action,
				resourceType: note.resourceType ?? spec.type,
				resourceId: resourceId ? String(resourceId).slice(0, 200) : null,
				oldValues: toJson(note.oldValues),
				newValues: toJson(note.newValues ?? (Object.keys(inputRecord).length ? inputRecord : null)),
				ipAddress: clientIp(context.headers),
				userAgent: context.headers?.get("user-agent")?.slice(0, 300) ?? null,
				status,
				errorMessage,
			});
		})().catch((err) => console.error("[audit] couldn't write", action, err));
		// Cloudflare keeps the Worker alive for it; on Bun it simply runs on.
		if (context.waitUntil) context.waitUntil(write);
		else await write;
	}

	return { audit, finish };
}
