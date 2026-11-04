/**
 * Pure helpers for the temporary Senate eFD probe (`/api/ingest/senate-probe`).
 * Removed with it.
 */

import { describeBody } from './refusal';

/** The value of `csrfmiddlewaretoken` in a Django form, whichever order its attributes come in. */
export function parseCsrfToken(html: string): string | undefined {
	for (const tag of html.match(/<input\b[^>]*>/gi) ?? []) {
		if (!/name\s*=\s*["']csrfmiddlewaretoken["']/i.test(tag)) continue;
		const value = tag.match(/value\s*=\s*["']([^"']+)["']/i)?.[1];
		if (value) return value;
	}
	return undefined;
}

/** `name=value` pairs from `Set-Cookie` lines, later ones replacing earlier ones of the same name. */
export function mergeCookies(jar: Map<string, string>, setCookies: string[]): void {
	for (const line of setCookies) {
		const pair = line.split(';')[0];
		const eq = pair.indexOf('=');
		if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
	}
}

export const cookieHeader = (jar: Map<string, string>): string =>
	[...jar].map(([k, v]) => `${k}=${v}`).join('; ');

/** `MM/DD/YYYY` in UTC — the form the eFD search takes. */
export function efdDate(d: Date): string {
	const p = (n: number) => String(n).padStart(2, '0');
	return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())}/${d.getUTCFullYear()}`;
}

/** First 300 characters with whitespace collapsed. */
export const snippetOf = (body: string): string => body.replace(/\s+/g, ' ').trim().slice(0, 300);

/** Whether the body is Akamai's block page. */
export const isAkamai = (contentType: string | null, body: string): boolean =>
	describeBody(contentType, body).startsWith('CDN block page');

/** Remove anything that could carry a secret before a string leaves the process. */
export function scrub(text: string, secrets: (string | undefined)[]): string {
	let out = text;
	for (const s of secrets) if (s) out = out.split(s).join('[redacted]');
	return out;
}
