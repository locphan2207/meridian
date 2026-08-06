/**
 * Where feed requests are addressed, and where the API key lives.
 *
 * Meridian is a static SPA (`ssr = false`, `adapter-static`), so there is no
 * server to hold a secret. `direct` mode therefore ships the key to the browser
 * — acceptable for a keyless-signup free tier, never for anything metered to a
 * card. `proxy` mode is the escape hatch: point every request at a route on
 * your own origin and let that route attach the key server-side.
 *
 * The switch lives here so no call site knows which mode is active. Moving to a
 * proxy is a `.env` change plus writing the route — no adapter code changes.
 */

type Mode = 'direct' | 'proxy';

const KEY: string = import.meta.env.VITE_FINNHUB_KEY ?? '';

export const MODE: Mode = import.meta.env.VITE_FEED_MODE === 'proxy' ? 'proxy' : 'direct';

/** Base for the proxy route, when one exists. */
const PROXY_BASE = '/api/feed';

const FINNHUB_REST = 'https://finnhub.io/api/v1';
const FINNHUB_WS = 'wss://ws.finnhub.io';

/**
 * `direct` needs a key to do anything. `proxy` never sees one — the route
 * holds it — so it is considered configured as soon as it is selected.
 */
export const configured: boolean = MODE === 'proxy' || KEY.length > 0;

export function restUrl(path: string, params: Record<string, string>): string {
	if (MODE === 'proxy') {
		const url = new URL(`${PROXY_BASE}${path}`, window.location.origin);
		for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
		return url.toString();
	}

	const url = new URL(`${FINNHUB_REST}${path}`);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	url.searchParams.set('token', KEY);
	return url.toString();
}

/**
 * The trade stream's URL, or `null` when streaming isn't available.
 *
 * A proxied websocket needs a relay on your origin, which is a real server
 * process rather than a request handler — more than the proxy route above. So
 * `proxy` mode returns null and the feed degrades to REST polling, which is
 * correct rather than broken: prices still move, just on an interval.
 */
export function streamUrl(): string | null {
	if (MODE === 'proxy') return null;
	if (!KEY) return null;
	return `${FINNHUB_WS}?token=${encodeURIComponent(KEY)}`;
}
