/**
 * Posting as Meridian's X account with OAuth 2.0 (`scripts/post/`).
 *
 * X turned OAuth 1.0a off for apps created from 1 December 2026, and retires it
 * for every app on 31 January 2027, so the poster acts as the account with an
 * OAuth 2.0 user token: the Authorization Code flow with PKCE, once, then a
 * refresh token for every run.
 *
 * 1. **Once, approved from a phone** (`.github/workflows/x-authorize.yml`,
 *    "Approve X", running `scripts/post/x-approve.mjs`): the runner makes the
 *    verifier and the state and sends the authorize link to the owner's
 *    Discord; the owner, signed in to X as the account that posts, taps
 *    Approve; X redirects to the site's `/api/x/callback` with a code, which
 *    must be traded for tokens within thirty seconds. The site holds no keys:
 *    it keeps the code two minutes for the runner, which polls every second,
 *    trades it, and seals the refresh token straight into `x-token.json` with
 *    an `approvalSeed` — no secret to save (owner, 4 December 2026: "why are
 *    you asking me to run?"). The terminal route is kept:
 *    `scripts/post/x-authorize.mjs` catches the redirect on
 *    `REDIRECT_URI` where the browser is, and prints a refresh token to save
 *    as the repository secret `X_REFRESH_TOKEN`.
 * 2. **Every run that posts** (`scripts/post/x-token.mjs`): the refresh token
 *    is traded for a two-hour access token and, as X does, a new refresh
 *    token. The old one is spent, so the new one is kept for the next run —
 *    sealed with AES-GCM under a key derived from the client secret, on the
 *    `social-state` branch beside `posted.json` (`x-token.json`), committed
 *    before anything is posted.
 *
 * A secret, when there is one, is the seed: the stored token carries a
 * fingerprint of the secret it descends from, so saving a new
 * `X_REFRESH_TOKEN` (after a second authorization) is noticed and wins over
 * the stored chain without anyone deleting a file (`chooseRefresh`). A chain
 * the Approve X workflow started carries an `approvalSeed`, which no
 * fingerprint equals, so it is spent while no secret is set — and a secret
 * left from the terminal route would win over it, which is why that secret
 * is deleted when the workflow takes over.
 *
 * Web Crypto only, and no imports, so the module runs in Vitest, in Node
 * directly (the two scripts import this file with Node's own type
 * stripping, nothing installed) and anywhere else.
 */

export const AUTHORIZE_URL = 'https://x.com/i/oauth2/authorize';
export const TOKEN_URL = 'https://api.x.com/2/oauth2/token';
/** The terminal route's callback (`x-authorize.mjs`), as set in the app's user-authentication settings. */
export const REDIRECT_URI = 'http://127.0.0.1:8789/callback';
/** The site's callback for the Approve X workflow, under `MERIDIAN_BASE`; also set in the app's settings. */
export const SITE_CALLBACK_PATH = '/api/x/callback';

export function siteCallback(base: string): string {
	return `${base.replace(/\/+$/, '')}${SITE_CALLBACK_PATH}`;
}

/** Post, attach an image, and keep the grant: `tweet.write` needs the two reads beside it. */
export const SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access'] as const;

const enc = new TextEncoder();

export function base64url(bytes: Uint8Array): string {
	let s = '';
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64(bytes: Uint8Array): string {
	let s = '';
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s);
}

function unbase64(s: string): Uint8Array<ArrayBuffer> {
	return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

/** `n` random bytes, base64url: a PKCE verifier (32 bytes is 43 characters, the least RFC 7636 allows) or a state. */
export function randomToken(n = 32): string {
	return base64url(crypto.getRandomValues(new Uint8Array(n)));
}

/** The S256 challenge for a verifier (RFC 7636 §4.2). */
export async function challengeOf(verifier: string): Promise<string> {
	return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
}

export function authorizeUrl(o: { clientId: string; state: string; challenge: string; redirectUri?: string }): string {
	const q = new URLSearchParams({
		response_type: 'code',
		client_id: o.clientId,
		redirect_uri: o.redirectUri ?? REDIRECT_URI,
		scope: SCOPES.join(' '),
		state: o.state,
		code_challenge: o.challenge,
		code_challenge_method: 'S256'
	});
	return `${AUTHORIZE_URL}?${q}`;
}

/** A confidential client's credentials on the token endpoint (RFC 6749 §2.3.1). */
export function basicAuth(clientId: string, clientSecret: string): string {
	return `Basic ${btoa(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`)}`;
}

export function codeForm(o: { code: string; verifier: string; clientId: string; redirectUri?: string }): URLSearchParams {
	return new URLSearchParams({
		grant_type: 'authorization_code',
		code: o.code,
		code_verifier: o.verifier,
		redirect_uri: o.redirectUri ?? REDIRECT_URI,
		client_id: o.clientId
	});
}

export function refreshForm(refreshToken: string, clientId: string): URLSearchParams {
	return new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId });
}

export interface Tokens {
	access: string;
	/** Absent if X sent none; the one just spent is then kept. */
	refresh?: string;
	expiresIn?: number;
	scope?: string;
}

/** The token endpoint's answer, or an error in X's own words. */
export function readToken(status: number, body: unknown): Tokens {
	const b = (body ?? {}) as Record<string, unknown>;
	if (status < 200 || status >= 300 || typeof b.access_token !== 'string' || !b.access_token) {
		const words = [b.error, b.error_description].filter((w) => typeof w === 'string' && w).join(': ') || 'no access token';
		const e = new Error(`X's token endpoint answered ${status}: ${words}`) as Error & { status: number };
		e.status = status;
		throw e;
	}
	return {
		access: b.access_token,
		refresh: typeof b.refresh_token === 'string' && b.refresh_token ? b.refresh_token : undefined,
		expiresIn: typeof b.expires_in === 'number' ? b.expires_in : undefined,
		scope: typeof b.scope === 'string' ? b.scope : undefined
	};
}

/* ---- The kept refresh token ----------------------------------------------------- */

/** `x-token.json` on `social-state`. */
export interface StoredToken {
	v: 1;
	/** `fingerprint` of the `X_REFRESH_TOKEN` this chain started from, or an `approvalSeed`. */
	seed: string;
	savedAt: string;
	iv: string;
	data: string;
}

/**
 * The seed of a chain the Approve X workflow started: no secret, so nothing to
 * fingerprint; never 64 hex characters, so no secret's fingerprint equals it.
 */
export function approvalSeed(now: Date): string {
	return `approved ${now.toISOString()}`;
}

/** SHA-256, hex: names a secret without holding it. */
export async function fingerprint(secret: string): Promise<string> {
	const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(secret)));
	return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function keyFor(clientSecret: string): Promise<CryptoKey> {
	const material = await crypto.subtle.importKey('raw', enc.encode(clientSecret), 'HKDF', false, ['deriveKey']);
	return crypto.subtle.deriveKey(
		{ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('meridian x-token'), info: enc.encode('refresh token v1') },
		material,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
}

export async function seal(refresh: string, seed: string, clientSecret: string, now: Date): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(clientSecret), enc.encode(refresh)));
	const stored: StoredToken = { v: 1, seed, savedAt: now.toISOString(), iv: base64(iv), data: base64(data) };
	return `${JSON.stringify(stored, null, '\t')}\n`;
}

/** The token inside, or undefined when it cannot be opened (another client secret, a damaged file). */
export async function unseal(stored: StoredToken, clientSecret: string): Promise<string | undefined> {
	try {
		const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unbase64(stored.iv) }, await keyFor(clientSecret), unbase64(stored.data));
		return new TextDecoder().decode(plain);
	} catch {
		return undefined;
	}
}

export function parseStored(text: string | undefined): StoredToken | undefined {
	if (!text) return undefined;
	try {
		const s = JSON.parse(text) as Partial<StoredToken>;
		return s.v === 1 && typeof s.seed === 'string' && typeof s.iv === 'string' && typeof s.data === 'string' && typeof s.savedAt === 'string'
			? (s as StoredToken)
			: undefined;
	} catch {
		return undefined;
	}
}

export type Choice = { token: string; seed: string; from: 'state' | 'secret' } | { error: string };

/**
 * Which refresh token to spend: the stored chain while it descends from the
 * secret as it is now; the secret itself when there is no chain, it cannot be
 * opened, or the secret has been replaced since (a new authorization).
 */
export async function chooseRefresh(o: { stored?: StoredToken; secret?: string; clientSecret: string }): Promise<Choice> {
	const seed = o.secret ? await fingerprint(o.secret) : undefined;
	if (o.stored && (seed === undefined || o.stored.seed === seed)) {
		const token = await unseal(o.stored, o.clientSecret);
		if (token) return { token, seed: o.stored.seed, from: 'state' };
	}
	if (o.secret && seed) return { token: o.secret, seed, from: 'secret' };
	return { error: 'no refresh token: run Actions → Approve X and tap Approve on the link it sends to Discord' };
}
