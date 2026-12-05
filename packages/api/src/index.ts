import { ORPCError, os } from "@orpc/server";
import type { Context } from "./context";
import { startAudit } from "./lib/audit/middleware";

// Every procedure goes through v1's audit trail: the actions listed in
// lib/audit/actions.ts are written to audit_logs (success or failure);
// handlers can add before/after values with context.audit.set(...).
export const o = os
	.$context<Context>()
	.use(async ({ context, path, next }, input) => {
		const tracker = startAudit({ context: context as never, path, input });
		try {
			const result = await next({ context: { audit: tracker.audit } });
			await tracker.finish(result.output);
			return result;
		} catch (error) {
			await tracker.finish(undefined, error);
			throw error;
		}
	});

// Anyone can call these.
export const publicProcedure = o;

// Signed-in users only, as in v1 — rejects with UNAUTHORIZED when
// createContext's session lookup came back empty. Narrows `session` so
// handlers don't need their own null check.
export const protectedProcedure = o.use(({ context, next }) => {
	if (!context.session) {
		throw new ORPCError("UNAUTHORIZED", { message: "Sign in required." });
	}
	return next({ context: { ...context, session: context.session } });
});

// v1's adminProcedure: platform admins only (user.role = "admin", set by
// Better-Auth's admin plugin — see packages/db/src/seeder/grant-admin-local.ts).
// The redesign's superadmin panel runs on these.
export const adminProcedure = protectedProcedure.use(({ context, next }) => {
	const role = (context.session.user as { role?: string | null }).role;
	if (role !== "admin") {
		throw new ORPCError("FORBIDDEN", { message: "Admin access required" });
	}
	return next();
});
