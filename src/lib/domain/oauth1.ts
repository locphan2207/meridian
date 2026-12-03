/**
 * OAuth 1.0a request signing (RFC 5849, HMAC-SHA1), for posting to X as the
 * account (`scripts/post/run.mjs`).
 *
 * X's write endpoints take user-context auth, and OAuth 1.0a is the form that
 * needs no browser and no refresh: four long-lived values from the developer
 * portal — the app's key and secret, and the account's access token and
 * secret — sign every request. No SDK, for the reason the accounts and
 * billing layers call Google and Stripe by hand: the whole of it is the
 * function below, and its test is X's own worked example.
 *
 * Only the query string's parameters are signed with the `oauth_` ones. A
 * JSON body and a multipart body are not form parameters and are not signed
 * (RFC 5849 §3.4.1.3), which is every request the poster makes.
 *
 * HMAC-SHA1 is Web Crypto's (`crypto.subtle`), present in Node and in every
 * browser, so the module stays platform-free.
 */

export interface OAuthCredentials {
	consumerKey: string;
	consumerSecret: string;
	token: string;
	tokenSecret: string;
}

/** RFC 3986 percent-encoding, as OAuth requires: everything but unreserved characters. */
export function percentEncode(s: string): string {
	return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** The signature base string: method, base URL and the sorted, encoded parameters. */
export function signatureBase(method: string, url: string, params: readonly (readonly [string, string])[]): string {
	const u = new URL(url);
	const base = `${u.protocol}//${u.host.toLowerCase()}${u.pathname}`;
	const all: [string, string][] = [...params.map(([k, v]) => [k, v] as [string, string]), ...[...u.searchParams]];
	const pairs = all
		.map(([k, v]) => [percentEncode(k), percentEncode(v)] as const)
		.sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
		.map(([k, v]) => `${k}=${v}`)
		.join('&');
	return [method.toUpperCase(), percentEncode(base), percentEncode(pairs)].join('&');
}

async function hmacSha1(key: string, text: string): Promise<string> {
	const enc = new TextEncoder();
	const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
	const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
	let bin = '';
	for (const b of sig) bin += String.fromCharCode(b);
	return btoa(bin);
}

export interface SignOptions {
	/** Form parameters that are signed beside the query's; none for JSON or multipart. */
	form?: readonly (readonly [string, string])[];
	/** Fixed for a test; otherwise random. */
	nonce?: string;
	/** Seconds; fixed for a test, otherwise now. */
	timestamp?: number;
}

/** The `Authorization` header for one request. */
export async function authorization(method: string, url: string, creds: OAuthCredentials, options: SignOptions = {}): Promise<string> {
	const nonce = options.nonce ?? randomNonce();
	const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
	const oauth: [string, string][] = [
		['oauth_consumer_key', creds.consumerKey],
		['oauth_nonce', nonce],
		['oauth_signature_method', 'HMAC-SHA1'],
		['oauth_timestamp', String(timestamp)],
		['oauth_token', creds.token],
		['oauth_version', '1.0']
	];
	const base = signatureBase(method, url, [...oauth, ...(options.form ?? [])]);
	const signature = await hmacSha1(`${percentEncode(creds.consumerSecret)}&${percentEncode(creds.tokenSecret)}`, base);
	return (
		'OAuth ' +
		[...oauth, ['oauth_signature', signature]]
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([k, v]) => `${percentEncode(k)}="${percentEncode(v)}"`)
			.join(', ')
	);
}

function randomNonce(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
