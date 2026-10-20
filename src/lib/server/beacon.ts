/**
 * Cloudflare Web Analytics, as a `<script>` in the page shell — or nothing.
 *
 * ## Why a snippet and not Cloudflare's "automatic setup"
 *
 * Automatic setup injects the beacon at Cloudflare's edge, which only happens
 * to traffic Cloudflare proxies. Ours is not proxied and cannot be: the record
 * is "DNS only" so Caddy's Let's Encrypt challenge reaches the VM, `release.sh`
 * verifies that the domain resolves to the VM itself, and the sign-in throttle
 * keys on the address Caddy forwards. So the page loads the beacon itself.
 *
 * ## Why it is read from the server's environment
 *
 * The token names one Cloudflare account's site. Committed into `app.html`, every
 * `git clone` running `npm run dev` would report its localhost visits into that
 * account. Read at runtime it is present on the one deployment that sets
 * `CF_BEACON_TOKEN`, and a fresh clone loads no third-party script at all.
 *
 * It is the only third-party script the shell carries. The beacon sets no
 * cookie and reads no storage; it reports page views and Web Vitals, and
 * follows the SPA's client-side navigations on its own.
 *
 * ## Reject, don't default
 *
 * A token is 32 hex characters. Anything else is a typo in the deployment, and
 * the answer is a warning and no beacon rather than a script tag Cloudflare
 * would silently discard — which would look installed and count nothing. The
 * check is also what makes splicing the value into HTML safe.
 */

const TOKEN = /^[0-9a-f]{32}$/i;

/** The marker in `src/app.html` that the tag replaces. */
export const BEACON_MARKER = '%meridian.beacon%';

/**
 * The `<script>` for this token, or `''` when there is none or it is malformed,
 * in which case `warn` is told why. `hooks.server.ts` calls this once, on the
 * first page it serves, so a bad token is one log line rather than one a page.
 */
export function beaconTag(raw: string | undefined, warn: (message: string) => void): string {
	const token = raw?.trim() ?? '';
	if (!token) return '';

	if (!TOKEN.test(token)) {
		warn(
			`CF_BEACON_TOKEN=${JSON.stringify(token)} is not a 32-character hex token; loading no analytics beacon.`
		);
		return '';
	}

	return `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${token}"}'></script>`;
}
