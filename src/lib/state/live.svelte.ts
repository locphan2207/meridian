import { COVERED, DB } from '$lib/data/mock/db';
import { provider, type Snapshot } from '$lib/data/provider';
import { configured } from '$lib/data/transport';
import type { Quote } from '$lib/data/types';
import { marketCap, monthDay, shareVolume, yieldPct } from '$lib/domain/format';
import { company, nextEarnings, type CompanyRecord } from './company.svelte';
import { feed } from './feed.svelte';

/**
 * The live price overlay.
 *
 * The data README predicted this swap would turn the synchronous accessors into
 * promises. For a *streaming* feed it doesn't: prints are pushed, not
 * requested, so the natural shape is a reactive store that call sites read
 * synchronously — the same shape `$derived` already expects. `DB` stays as the
 * seed for the twenty-odd fields no quote feed supplies, and this overlays the
 * four it does.
 *
 * That keeps `Skeleton.svelte` and `ErrorPanel.svelte` still unused, which is
 * the honest outcome: nothing here blocks a render. A symbol whose live price
 * hasn't arrived shows its simulated one rather than a spinner, and the
 * disclosure chip carries the distinction.
 */

export type FeedStatus =
	/** No key configured — everything is simulated, as before. */
	| 'off'
	| 'connecting'
	/** Websocket open; prints arriving live. */
	| 'streaming'
	/** No stream available; refreshing on an interval instead. */
	| 'polling'
	| 'error';

export interface LivePrice {
	px: number;
	pct: number;
	open: number;
	high: number;
	low: number;
	prevClose: number;
	at: number;
}

/** Snapshot refresh cadence when there's no stream. 13 symbols ≈ 26 calls/min. */
const POLL_MS = 30_000;

/**
 * Ceiling on a single `prime` — one wave, so it never sleeps between batches
 * and a search result set can't spend the minute's REST budget on its own.
 */
const PRIME_MAX = 4;

/** How long a primed price stands before search will fetch it again. */
const PRIME_TTL_MS = 60_000;

const toLivePrice = (s: Snapshot): LivePrice => ({
	px: s.px,
	pct: s.prevClose ? ((s.px - s.prevClose) / s.prevClose) * 100 : 0,
	open: s.open,
	high: s.high,
	low: s.low,
	prevClose: s.prevClose,
	at: s.at
});

class LiveFeed {
	status = $state<FeedStatus>('off');
	quotes = $state<Record<string, LivePrice>>({});
	/** Most recent print across all symbols — what "live" is asserted from. */
	lastTickAt = $state<number | undefined>(undefined);
	error = $state<string | undefined>(undefined);

	#stopStream: (() => void) | null = null;
	#poll: ReturnType<typeof setInterval> | null = null;
	#symbols: string[] = [];
	#running = false;
	/** When each off-subscription symbol was last fetched by `prime`. */
	#primedAt = new Map<string, number>();

	async start(symbols: string[] = COVERED): Promise<void> {
		if (this.#running) return;
		if (!configured) {
			this.status = 'off';
			return;
		}

		this.#running = true;
		this.#symbols = symbols;
		this.status = 'connecting';

		// The stale banner's Retry button is specified by the design but had
		// nothing to call. Point it at a real refresh.
		feed.onRetry(() => void this.#refresh());

		await this.#refresh();

		// Streaming is the goal; polling is what we settle for. `stream` is
		// optional on the interface and returns a no-op when the transport
		// can't carry a socket, so the status callback is what actually
		// decides — not the presence of the method.
		if (provider.stream) {
			this.#stopStream = provider.stream(
				symbols,
				(trades) => {
					for (const t of trades) this.#applyTrade(t.symbol, t.px, t.at);
					this.lastTickAt = Date.now();
				},
				(s) => {
					if (s === 'open') {
						this.status = 'streaming';
						this.#stopPolling();
					} else {
						// Closed or errored: keep prices moving on the REST
						// endpoint rather than freezing at the last print.
						// 'error' is left alone — a failing REST refresh is the
						// more serious signal and shouldn't be painted over by
						// the socket dropping.
						if (this.status !== 'off' && this.status !== 'error') this.status = 'polling';
						this.#startPolling();
					}
				}
			);
		} else {
			this.status = 'polling';
			this.#startPolling();
		}
	}

	stop(): void {
		this.#running = false;
		this.#stopStream?.();
		this.#stopStream = null;
		this.#stopPolling();
		this.status = 'off';
	}

	/** The live reading for a symbol, or undefined if none has arrived. */
	get(symbol: string): LivePrice | undefined {
		return this.quotes[symbol];
	}

	/**
	 * One-shot quotes for symbols the subscription doesn't cover — what search
	 * does when a lookup turns up a name the feed isn't following.
	 *
	 * Priced once and then left alone: these aren't on the socket, so they don't
	 * tick, and re-fetching them on a timer would spend the rate limit on rows
	 * nobody is looking at any more. The TTL is what makes reopening search a
	 * minute later fetch again rather than show a stale number.
	 *
	 * Deliberately quiet about failure. `status` and the stale banner describe
	 * the *terminal's* feed; a search row that couldn't be priced is not that,
	 * and shouldn't dim the whole app to say so.
	 */
	async prime(symbols: string[]): Promise<void> {
		if (!configured) return;

		const now = Date.now();
		const wanted = symbols
			.filter((s) => !this.#symbols.includes(s))
			.filter((s) => now - (this.#primedAt.get(s) ?? 0) > PRIME_TTL_MS)
			.slice(0, PRIME_MAX);

		if (!wanted.length) return;

		// Stamped before the request rather than after: two keystrokes land
		// inside one round trip, and both would otherwise put it on the wire.
		for (const s of wanted) this.#primedAt.set(s, now);

		try {
			for (const s of await provider.snapshot(wanted)) {
				this.quotes[s.symbol] = toLivePrice(s);
			}
		} catch {
			// Released so the next keystroke can retry; the row meanwhile shows
			// no price at all, which is the honest reading of "we don't know".
			for (const s of wanted) this.#primedAt.delete(s);
		}
	}

	async #refresh(): Promise<void> {
		try {
			const snaps = await provider.snapshot(this.#symbols);

			// `snapshot` settles per symbol so one bad ticker can't sink a wave,
			// which means a wholly-failed request — a rejected key, an outage —
			// resolves to an empty array rather than throwing. Without this the
			// status would sit on 'connecting' forever and the stale banner
			// would never fire.
			if (!snaps.length && this.#symbols.length) {
				throw new Error('no symbols returned (check the API key and its entitlements)');
			}

			for (const s of snaps) this.quotes[s.symbol] = toLivePrice(s);
			this.error = undefined;
			// Data landed, so whatever went wrong before is over — including an
			// 'error' that would otherwise stay stuck.
			if (this.status === 'connecting' || this.status === 'error') this.status = 'polling';
			// A refresh that returned data clears the degraded state the whole
			// terminal dims itself for.
			if (feed.stale) feed.status = 'live';
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
			this.status = 'error';
			// Values stay on screen at 45% with an "as of" stamp — the design's
			// stale state, now driven by an actual failed request.
			feed.markStale();
		}
	}

	/**
	 * A print carries a price and nothing else, so the day move is recomputed
	 * against the previous close held from the snapshot, and the session's
	 * high/low are extended locally rather than waiting for the next refresh.
	 */
	#applyTrade(symbol: string, px: number, at: number): void {
		const prev = this.quotes[symbol];
		if (!prev) return;

		this.quotes[symbol] = {
			...prev,
			px,
			pct: prev.prevClose ? ((px - prev.prevClose) / prev.prevClose) * 100 : prev.pct,
			high: Math.max(prev.high, px),
			low: prev.low ? Math.min(prev.low, px) : px,
			at
		};
	}

	#startPolling(): void {
		if (this.#poll || !this.#running) return;
		this.#poll = setInterval(() => this.#refresh(), POLL_MS);
	}

	#stopPolling(): void {
		if (!this.#poll) return;
		clearInterval(this.#poll);
		this.#poll = null;
	}
}

export const live = new LiveFeed();

/**
 * Folds a fetched company record over a simulated one.
 *
 * Pure, and field by field rather than wholesale: the vendor's metric map is
 * sparse, so a symbol can arrive with a real P/E and no dividend yield. Each
 * field falls back to the simulated value independently, and a field the
 * provider didn't answer for keeps the number that was already on screen.
 *
 * What stays simulated here is not an oversight. `ptLo/ptAvg/ptHi` need
 * `/stock/price-target`, `fg`/`bull` need `/stock/social-sentiment`, and
 * `pcr`/`iv0`/`ivr` need an options chain — premium, premium, and not carried
 * by this vendor at all. See the tier note in `data/finnhub.ts`.
 */
export function withCompany(base: Quote, record: CompanyRecord): Quote {
	const { profile, fundamentals: f, ratings: r } = record;
	if (!profile && !f && !r && !record.earnings) return base;

	const earn = nextEarnings(record);
	// The vendor reports both in millions; `marketCap` and `shareVolume` take
	// that unit, which is the whole reason they exist rather than a generic
	// compact formatter.
	const cap = f?.marketCap ?? profile?.marketCap;

	return {
		...base,
		name: profile?.name ?? base.name,
		sector: profile?.industry || base.sector,
		mcap: cap ? marketCap(cap) : base.mcap,
		pe: f?.peTTM ?? base.pe,
		fpe: f?.peForward ?? base.fpe,
		eps: f?.epsTTM ?? base.eps,
		div: f?.dividendYield === undefined ? base.div : yieldPct(f.dividendYield),
		beta: f?.beta ?? base.beta,
		lo: f?.week52Low ?? base.lo,
		hi: f?.week52High ?? base.hi,
		avgVol: f?.avgVolume ? shareVolume(f.avgVolume) : base.avgVol,
		earn: earn ? monthDay(earn.date) : base.earn,
		// Five buckets collapse to three because that is what the ratings bar
		// draws. The strong//plain split is kept on the record for anything that
		// wants it later.
		buy: r ? r.strongBuy + r.buy : base.buy,
		hold: r ? r.hold : base.hold,
		sell: r ? r.sell + r.strongSell : base.sell
	};
}

/**
 * A symbol's `Quote` with any live price and fetched company record folded in —
 * the accessor display code should use in place of a direct `DB` read.
 *
 * Price comes from the socket or the snapshot poll; the company record comes
 * from `company.svelte.ts` and only exists for symbols something has asked for.
 * Everything neither supplies is the simulated record, unchanged, which is why
 * the disclosure stays.
 */
export function quoteOf(symbol: string): Quote | undefined {
	const base = DB[symbol];
	if (!base) return undefined;

	const l = live.get(symbol);
	const priced = l ? { ...base, px: l.px, pct: l.pct } : base;

	return withCompany(priced, company.get(symbol));
}

/** `quoteOf` across a list, dropping uncovered names. Order is preserved. */
export function quotesOf(symbols: string[]): Quote[] {
	return symbols.map(quoteOf).filter((q): q is Quote => q !== undefined);
}
