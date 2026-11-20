/**
 * What a refusal's body says about who refused.
 *
 * A `403` from `api.nasdaq.com` is one of two different things. Akamai, in
 * front of it, answers a blocked address with a small HTML page — "Access
 * Denied" and a reference number that identifies the block in Akamai's logs.
 * Nasdaq's application answers in its own JSON envelope, with an `rCode` and a
 * message. The first is "this server's address is refused"; the second is
 * "this request is wrong". The status alone cannot tell them apart, and the
 * fix for each is different, so the error says which it was.
 *
 * Pure, so the classification is tested against the bodies themselves.
 */

/** Enough of a body to classify it. A block page is a few hundred bytes. */
export const BODY_SAMPLE = 4096;

/**
 * A short description of a refusal's body: `CDN block page (Access Denied,
 * reference #18.…)`, `JSON (rCode 403: …)`, or the content type and size of
 * anything else.
 */
export function describeBody(contentType: string | null, body: string): string {
	const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
	// Akamai's page writes its punctuation as numeric entities —
	// `Reference&#32;&#35;18&#46;…` — so they are decoded before matching.
	const text = body
		.slice(0, BODY_SAMPLE)
		.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));

	if (/access denied/i.test(text) && /<html|<h1|errors\.edgesuite\.net|reference\s*#/i.test(text)) {
		const ref = text.match(/reference\s*#\s*([\w.]+)/i)?.[1];
		return `CDN block page (Access Denied${ref ? `, reference #${ref}` : ''})`;
	}

	// Cloudflare's WAF page: "Sorry, you have been blocked" under the title
	// "Attention Required! | Cloudflare", and a Ray ID that names the block.
	// Cboe's feed answered with it on 20 November 2026 (`domain/cboeAnswer.ts`).
	if (/cloudflare/i.test(text) && /you have been blocked|attention required/i.test(text)) {
		const ray = text.match(/ray id:?\s*(?:<[^>]*>\s*)*([0-9a-f]{8,})/i)?.[1];
		return `CDN block page (Cloudflare, you have been blocked${ray ? `, Ray ID ${ray}` : ''})`;
	}

	// An object store's own error — S3's `<Error><Code>AccessDenied</Code>…`,
	// which is what it answers for a key that does not exist.
	const xml = text.match(/<Error>\s*<Code>([^<]+)<\/Code>(?:\s*<Message>([^<]*)<\/Message>)?/i);
	if (xml) return `XML (${xml[1]}${xml[2] ? `: ${xml[2]}` : ''})`;

	if (type.includes('json') || /^\s*[{[]/.test(text)) {
		try {
			const parsed = JSON.parse(body) as {
				status?: { rCode?: number; bCodeMessage?: { errorMessage?: string }[] | null };
				message?: string | null;
			};
			const words =
				parsed?.status?.bCodeMessage?.find((m) => m?.errorMessage)?.errorMessage ??
				parsed?.message ??
				undefined;
			const code = parsed?.status?.rCode;
			const detail = [code !== undefined ? `rCode ${code}` : '', words ?? ''].filter(Boolean).join(': ');
			return detail ? `JSON (${detail})` : 'JSON';
		} catch {
			// Fell through: looked like JSON and was not.
		}
	}

	return `${type || 'untyped'} body, ${body.length} bytes`;
}
