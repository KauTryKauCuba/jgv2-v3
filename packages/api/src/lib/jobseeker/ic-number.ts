// v1's IC number helpers (packages/api/src/utils/ic-number.ts), the same
// format so a v1 row decrypts in v3: "enc:v1:" + base64(iv ‖ AES-GCM
// ciphertext), the key = SHA-256("<secret>:ic-number-v1"). The secret is
// IC_ENCRYPTION_KEY, falling back to BETTER_AUTH_SECRET (v1's rule), passed
// in from the context — v3 reads settings in one place (portability rule)
// instead of importing cloudflare:workers. Web Crypto works on Bun and
// Cloudflare alike.

const IC_ENCRYPTED_PREFIX = "enc:v1:";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** Malaysian NRIC: 12 digits, dashes optional (YYMMDD-PB-####). */
const IC_NUMBER_PATTERN = /^\d{6}-?\d{2}-?\d{4}$/;

export type IcSecrets = string[];

/** The secrets to try, preferred first (IC_ENCRYPTION_KEY, then BETTER_AUTH_SECRET). */
export function icSecrets(icKey: string | null | undefined, authSecret: string | null | undefined): IcSecrets {
	const out: string[] = [];
	if (icKey?.trim()) out.push(icKey.trim());
	if (authSecret?.trim() && authSecret.trim() !== icKey?.trim()) out.push(authSecret.trim());
	return out;
}

async function importKey(secret: string): Promise<CryptoKey> {
	const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${secret}:ic-number-v1`));
	return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (const b of bytes) binary += String.fromCharCode(b);
	return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
	const binary = atob(base64);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
	return out;
}

export function normalizeIcNumber(icNumber: string): string {
	return icNumber.trim().replace(/\s+/g, "");
}

export function isValidIcNumber(icNumber: string): boolean {
	return IC_NUMBER_PATTERN.test(normalizeIcNumber(icNumber));
}

/** Only the last 4 digits: ******-**-1234 (v1's maskIcNumber). */
export function maskIcNumber(icNumber: string): string {
	const normalized = normalizeIcNumber(icNumber);
	const digits = normalized.replace(/\D/g, "");
	if (digits.length <= 4) return digits;
	const lastFour = digits.slice(-4);
	if (digits.length >= 12) return `******-**-${lastFour}`;
	return "*".repeat(digits.length - 4) + lastFour;
}

/** Always stored as YYMMDD-PB-#### so masks and admin views look the same. */
function withDashes(icNumber: string): string {
	const d = normalizeIcNumber(icNumber).replace(/\D/g, "");
	return d.length === 12 ? `${d.slice(0, 6)}-${d.slice(6, 8)}-${d.slice(8)}` : normalizeIcNumber(icNumber);
}

export async function encryptIcNumber(plaintext: string, secrets: IcSecrets): Promise<string> {
	const secret = secrets[0];
	if (!secret) throw new Error("IC encryption key is not configured");
	const key = await importKey(secret);
	const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
	const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(withDashes(plaintext)));
	const combined = new Uint8Array(iv.length + cipher.byteLength);
	combined.set(iv, 0);
	combined.set(new Uint8Array(cipher), iv.length);
	return `${IC_ENCRYPTED_PREFIX}${toBase64(combined)}`;
}

/**
 * The stored IC as plaintext (admins only). Legacy plaintext rows come back
 * as-is; an undecryptable one gives null rather than throwing (v1's
 * resolveIcNumberPlaintext).
 */
export async function decryptIcNumber(stored: string | null | undefined, secrets: IcSecrets): Promise<string | null> {
	const value = stored?.trim();
	if (!value) return null;
	if (!value.startsWith(IC_ENCRYPTED_PREFIX)) return value;
	let combined: Uint8Array;
	try {
		combined = fromBase64(value.slice(IC_ENCRYPTED_PREFIX.length));
	} catch {
		return null;
	}
	if (combined.byteLength < IV_BYTES + TAG_BYTES) return null;
	for (const secret of secrets) {
		try {
			const key = await importKey(secret);
			const plain = await crypto.subtle.decrypt(
				{ name: "AES-GCM", iv: combined.slice(0, IV_BYTES) },
				key,
				combined.slice(IV_BYTES),
			);
			return new TextDecoder().decode(plain);
		} catch {
			// try the next secret
		}
	}
	console.warn("[ic-number] couldn't decrypt an IC number — key mismatch or a corrupt value");
	return null;
}

/** For the jobseeker's own view: masked, or a generic mask if it can't be read. */
export async function maskedIcFromStorage(stored: string | null | undefined, secrets: IcSecrets): Promise<string | null> {
	if (!stored?.trim()) return null;
	const plain = await decryptIcNumber(stored, secrets);
	return plain ? maskIcNumber(plain) : "******-**-****";
}
