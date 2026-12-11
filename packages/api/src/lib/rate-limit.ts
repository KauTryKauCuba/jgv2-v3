import { ORPCError } from "@orpc/server";
import { clientIp } from "./audit/middleware";

// v1's per-IP limit on its public forms: a fixed window kept in memory, so
// it's per server instance — a speed bump, not a wall. (v1's forms back it
// with a per-email limit read from the database, as v3's do.)

const buckets = new Map<string, { count: number; resetAt: number }>();

export const RATE_LIMIT_MESSAGE = "You've sent too many requests. Please wait a while and try again.";

export function assertIpRateLimit(action: string, headers: Headers | undefined, max = 5, windowMs = 15 * 60 * 1000) {
	const ip = clientIp(headers);
	if (!ip) return; // Unknown (local dev).
	const now = Date.now();
	if (buckets.size >= 2000) for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
	const key = `${action}:${ip}`;
	const bucket = buckets.get(key);
	if (!bucket || bucket.resetAt <= now) {
		buckets.set(key, { count: 1, resetAt: now + windowMs });
		return;
	}
	bucket.count += 1;
	if (bucket.count > max) throw new ORPCError("TOO_MANY_REQUESTS", { message: RATE_LIMIT_MESSAGE });
}
