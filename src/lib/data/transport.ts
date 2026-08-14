/**
 * Where feed requests are addressed.
 *
 * This file used to be about a problem that no longer exists. Meridian was a
 * static SPA with no server, so it could not hold a secret, so the vendor key
 * had to be shipped to the browser — and the module's job was to choose between
 * doing that (`direct`) and proxying through a route that was never written
 * (`proxy`).
 *
 * Both halves of that are gone. There is a server now (`adapter-node`, with
 * `src/routes/api/`), and more to the point **there is no key to hide**: every
 * upstream behind those routes — Cboe, Nasdaq, CNN, Stocktwits — is free and
 * unauthenticated. The app's data path needs no configuration at all, which is
 * why `configured` below is a constant rather than a check.
 *
 * What survives is Finnhub, reduced to one job. Its websocket is the only live
 * tick stream available here, and a request handler cannot replace a socket. So
 * a key remains *optional*: with one, prices stream; without one, they poll on
 * a timer. Neither state is simulated, which is the difference from before —
 * the absence of a key used to mean the absence of real data.
 */

const KEY: string = import.meta.env.VITE_FINNHUB_KEY ?? '';

const FINNHUB_REST = 'https://finnhub.io/api/v1';
const FINNHUB_WS = 'wss://ws.finnhub.io';

/*
 * `configured` stood here: a constant `true` that call sites read as a kill
 * switch, left in place so its removal could happen one module at a time. Both
 * readers are gone now, and they read better for it — `lookup.available` asks
 * whether the provider implements `lookup`, which is the real question and the
 * only one that was ever being answered.
 */

/**
 * Whether live prints are available — that is, whether a Finnhub key is set.
 *
 * This is what gates `stream` on the provider. Without it the feed polls, and
 * the status chip says so rather than implying the data is stale.
 */
export const streamingConfigured: boolean = KEY.length > 0;

/** Finnhub's REST base. Used only by the legacy adapter kept for its socket. */
export function restUrl(path: string, params: Record<string, string>): string {
	const url = new URL(`${FINNHUB_REST}${path}`);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	url.searchParams.set('token', KEY);
	return url.toString();
}

/**
 * The trade stream's URL, or `null` when there is no key to open one with.
 *
 * A `null` here is not a failure state. It means the price feed polls instead
 * of streaming, which the status chip reports as `DELAYED` — accurate, and a
 * different claim from the `SIMULATED` this app used to make.
 */
export function streamUrl(): string | null {
	if (!KEY) return null;
	return `${FINNHUB_WS}?token=${encodeURIComponent(KEY)}`;
}
