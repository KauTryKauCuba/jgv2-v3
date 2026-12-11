// v1's utils/firebase.ts: push notifications to the mobile app through
// Firebase Cloud Messaging, signed with a service account — plain fetch and
// Web Crypto, so it runs the same on Workers and Bun.

type ServiceAccount = { client_email: string; private_key: string; token_uri: string; project_id: string };

export type PushResult = { token: string; success: boolean; gone: boolean };

const base64Url = (input: string) => btoa(input).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

export class PushNotSetUpError extends Error {
	constructor() {
		super("Push notifications aren't set up yet (FIREBASE_SERVICE_ACCOUNT_JSON).");
	}
}

function parseServiceAccount(raw: string | null | undefined): ServiceAccount {
	if (!raw) throw new PushNotSetUpError();
	try {
		return JSON.parse(raw) as ServiceAccount;
	} catch {
		throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON isn't valid JSON.");
	}
}

async function getAccessToken(sa: ServiceAccount): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
	const payload = base64Url(
		JSON.stringify({
			iss: sa.client_email,
			sub: sa.client_email,
			aud: sa.token_uri,
			iat: now,
			exp: now + 3600,
			scope: "https://www.googleapis.com/auth/firebase.messaging",
		}),
	);
	const pem = sa.private_key
		.replace(/\\n/g, "\n")
		.replace("-----BEGIN PRIVATE KEY-----", "")
		.replace("-----END PRIVATE KEY-----", "")
		.replace(/\s/g, "");
	const key = await crypto.subtle.importKey(
		"pkcs8",
		Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
		{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${payload}`));
	const jwt = `${header}.${payload}.${base64Url(String.fromCharCode(...new Uint8Array(signature)))}`;
	const res = await fetch(sa.token_uri, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
	});
	const data = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
	if (!data.access_token) throw new Error(`Firebase sign-in failed: ${data.error ?? res.status}`);
	return data.access_token;
}

/** One message to each device, 50 at a time. `gone` = Firebase says that device no longer exists. */
export async function sendPushNotification(
	serviceAccountJson: string | null | undefined,
	tokens: string[],
	message: { title: string; body: string; data?: Record<string, string> },
): Promise<PushResult[]> {
	const sa = parseServiceAccount(serviceAccountJson);
	if (tokens.length === 0) return [];
	const accessToken = await getAccessToken(sa);
	const results: PushResult[] = [];
	for (let i = 0; i < tokens.length; i += 50) {
		results.push(
			...(await Promise.all(
				tokens.slice(i, i + 50).map(async (token): Promise<PushResult> => {
					try {
						const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
							method: "POST",
							headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
							body: JSON.stringify({
								message: { token, notification: { title: message.title, body: message.body }, ...(message.data ? { data: message.data } : {}) },
							}),
						});
						await res.body?.cancel();
						return { token, success: res.ok, gone: res.status === 404 };
					} catch {
						return { token, success: false, gone: false };
					}
				}),
			)),
		);
	}
	return results;
}
