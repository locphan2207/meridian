import { untrack as peek } from 'svelte';

import type { ApiSnapshot } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import { emptyView, withCompany, withSnapshot, type SymbolView } from '$lib/data/view';
import { tickDirection } from '$lib/domain/format';
import { company } from './company.svelte';
import { feed } from './feed.svelte';

/**
 * The price feed.
 *
 * Prints are pushed rather than requested, so the natural shape is a reactive
 * store read synchronously — the same shape `$derived` already expects. Nothing
 * here blocks a render.
 *
 * ## What changed, and why the coverage gate is gone
 *
 * This module used to overlay a live price onto a *simulated* record, and
 * `quoteOf` returned `undefined` for any symbol missing from that hand-written
 * dataset. Thirteen names had one. That single `undefined` was what made the
 * map's tiles unclickable, the screener's rows inert, and search's results
 * unopenable — the gate was never a product decision, it was the shape of a
 * fixture leaking into the UI.
 *
 * There is no fixture now. Every symbol is fetched the same way, so any listed
 * ticker is a symbol the terminal can open, and the tracked set is whatever the
 * app currently cares about rather than a constant.
 *
 * ## Absent is a value
 *
 * A symbol that has been asked for but has not answered is `pending`. A symbol
 * that answered with nothing for a field simply has no value there, and the UI
 * renders a dash. What no longer happens anywhere is the third case: a number
 * that came from a hash of the ticker string, indistinguishable on screen from
 * a real one.
 *
 * That also means `Skeleton.svelte` finally has something to do — the design
 * specified it, and until the data was real there was never a moment where
 * anything was genuinely loading.
 *
 * ## The methods here are commands, and must read like it
 *
 * `start`, `stop`, `track`, `untrack`, `prime` and `refresh` are all called from
 * inside an `$effect` — the shell starts the feed in one, the terminal page adds
 * its open symbol in another. That makes one rule load-bearing: **a command must
 * not make its caller depend on the feed's own internals.**
 *
 * Getting this wrong is not a subtle inefficiency, it is an infinite loop, and
 * this module shipped one. `#tracked` was `$state`, and `refresh()` opened by
 * reading it and then reading and writing `status`:
 *
 * ```
 * if (!this.#tracked.length) {
 *   if (this.status === 'connecting') this.status = 'polling';   // read, then write
 * ```
 *
 * The shell's `$effect(() => { live.start(); return () => live.stop(); })` runs
 * that synchronously, so the effect subscribed to `status` and then wrote it —
 * self-invalidating on the very first paint. Svelte re-ran the effect, whose
 * teardown called `stop()` (writing `status` again), whose body called `start()`
 * again, until `effect_update_depth_exceeded` fired and Svelte abandoned the
 * flush. Every route did this on load; the layout's "deliberately reads nothing
 * reactive" comment described the intent, not the behaviour.
 *
 * So: state that exists to be *rendered* stays `$state` and is read normally,
 * while state read to decide **what this class should do next** is either a
 * plain field (`#tracked`, `#running`, `#poll`) or read through `peek` — the
 * `untrack` import, aliased because this class has its own `untrack` method and
 * a bare call inside it would read as recursion.
 *
 * ## The poll stops while the tab is hidden
 *
 * Our own origin answers each poll from the server's price store now, which
 * sweeps whether anyone looks or not, but each poll still costs a request to
 * our origin and the reads around the price (the `1D` range, the volume, the
 * implied vol) on their own caches — a rail of eight names left open behind
 * other tabs was about thirty-five thousand requests a day for a screen
 * nobody was reading. Background-tab throttling,
 * where a browser applies it, slows a timer to about once a minute — a third
 * of the cost, still spent on nobody.
 *
 * So `visibilitychange` takes the interval down and puts it back, the same as
 * `tape.svelte.ts` does for the map. Coming back refreshes at once only if a
 * full period has passed since the last request; a glance at another tab costs
 * nothing. The stale banner is unaffected by design: it is raised by a refresh
 * that *failed*, never by time passing, so a paused feed cannot claim to be a
 * broken one.
 */

export type FeedStatus =
	| 'idle'
	| 'connecting'
	/** Stream open; prints arriving live. Needs a provider with `stream` — none has one today. */
	| 'streaming'
	/** No stream available; refreshing on an interval instead. */
	| 'polling'
	| 'error';

/**
 * One price change, as the screen needs to draw it.
 *
 * `seq` is a counter rather than a timestamp because its only job is to be
 * *different from the last one*. Two upticks in a row carry the same `dir`, and
 * a consumer keyed on `dir` alone would see no change and not replay the flash;
 * keyed on `seq` it rebuilds the element and the CSS animation restarts. A
 * timestamp would work too, until two prints landed inside the same
 * millisecond.
 */
export interface Tick {
	dir: 'up' | 'down';
	seq: number;
}

/**
 * Snapshot cadence when there is no stream.
 *
 * Faster than the 30s this used to run at, because the constraint that set that
 * number is gone: the old feed spent a metered 60-calls-a-minute budget from
 * the browser, while this is one request to our own origin that answers from a
 * server-side cache. The upstreams are shielded by that cache, not by this
 * interval.
 */
const POLL_MS = 20_000;

/** Ceiling on one `prime` wave, so a search result set can't fan out unbounded. */
const PRIME_MAX = 8;

/** How long a primed price stands before search will fetch it again. */
const PRIME_TTL_MS = 60_000;

class LiveFeed {
	status = $state<FeedStatus>('idle');
	snapshots = $state<Record<string, ApiSnapshot>>({});
	/**
	 * Symbols a request has come back for, whatever it came back with.
	 *
	 * `snapshots[sym] === undefined` cannot tell "still asking" from "asked, and
	 * this ticker has no price" — and those want opposite treatments: a skeleton
	 * for the first, an em dash for the second. Every watchlist row was showing
	 * the dash for both, so a cold rail told the reader that eight names had no
	 * price a moment before all eight prices arrived.
	 *
	 * `$state` rather than a plain field because this one *is* rendered — it
	 * decides skeleton-or-dash. That is the line the module docblock draws: state
	 * read to decide what the class does next stays plain, state the screen
	 * reflects is reactive. Nothing here reads it for control flow.
	 */
	answered = $state<Record<string, true>>({});
	/**
	 * The last price change per symbol — the tick flash's single source.
	 *
	 * Computed here, once, rather than in each component that draws a price. The
	 * rail, the quote header and the screener all show the same name at the same
	 * moment, so a per-component comparison would let them disagree about
	 * whether it just moved: three copies of "what was it before?", each
	 * initialised whenever that component happened to mount. Same reason
	 * `SignalsTab` renders the `Read` the page already built instead of calling
	 * `checks()` again.
	 *
	 * `$state` for the same reason `answered` is: this one is rendered. Nothing
	 * in this class reads it for control flow, and the writes below go through
	 * `peek` regardless — see the module docblock on why a read-then-write of
	 * reactive state inside a command is an infinite loop rather than an
	 * inefficiency.
	 *
	 * Nothing clears an entry. There is nothing to clear: the flash's whole
	 * lifetime belongs to a CSS animation that ends by itself (see
	 * `.tick-flash` in `global.css`), so this holds a description of the last
	 * change and not a piece of live UI state that has to be taken back. That is
	 * what keeps the feature out of `$effect`, which this repo reserves for
	 * synchronising an outside system and for kicking off fetches — a timer that
	 * exists only to undo a flag is neither.
	 */
	ticks = $state<Record<string, Tick>>({});
	/** Most recent print across all symbols — what "live" is asserted from. */
	lastTickAt = $state<number | undefined>(undefined);
	error = $state<string | undefined>(undefined);

	/**
	 * When the next automatic refresh is due, as epoch milliseconds — or nothing
	 * when no poll is armed.
	 *
	 * `$state` because it is rendered: the status cluster counts down to it. That
	 * is the same line the module docblock draws — rendered state is reactive,
	 * state this class reads to decide what to do next is not — and **nothing
	 * here reads it for control flow**. `#poll` remains the only answer to "is a
	 * poll running", so a stray write to this field can make the chip wrong but
	 * can never change what the feed does, and no effect that writes it can
	 * subscribe itself to it.
	 *
	 * A deadline rather than a remaining count, because the consumer has to
	 * survive a background tab: browsers throttle timers there, so a number that
	 * counts itself down loses ticks and returns reading something that was never
	 * true, while a subtraction from `Date.now()` is right no matter how many
	 * ticks were dropped.
	 *
	 * Absent whenever there is no poll to wait for — no stream (nothing is
	 * scheduled, prints arrive when they arrive), and none while idle, still
	 * connecting or hidden. A countdown of `0s` in those states would be a
	 * promise of a refresh that isn't coming. It deliberately stays set while
	 * `status` is `'error'`: a failing refresh does not stop the interval, and
	 * the next attempt is precisely what a reader watching a stale banner wants
	 * timed.
	 */
	nextPollAt = $state<number | undefined>(undefined);

	/**
	 * Symbols on the poll.
	 *
	 * Deliberately **not** `$state`. It was, justified by a comment saying it
	 * had to be reactive so that `tracked` could be read from a `$derived` — but
	 * nothing ever read it, and every actual read of it is `track`/`refresh`
	 * asking itself what to fetch next. Making that reactive did nothing for the
	 * UI and made `track()` invalidate the effect that called it, since it reads
	 * the set to compute additions and then writes it back.
	 *
	 * Nothing renders the tracked set. What renders is `snapshots`, which is
	 * `$state` and is what the rail and the quote header actually read. If a
	 * panel ever needs to *show* which symbols are on the poll, promote this
	 * back to `$state` and route the internal reads through `peek`.
	 */
	#tracked: string[] = [];

	/**
	 * Symbols a component has on the poll for as long as it is mounted, by
	 * owner — see `hold`. Plain for the same reason `#tracked` is.
	 *
	 * Kept apart from `#base`, which is everything `track()` asked for, so that
	 * letting go of a hold can only drop what no one else wants: `untrack`
	 * removes a symbol whoever added it, and the right rail releasing SPY must
	 * not take SPY off the poll while SPY is the open symbol or on the list.
	 */
	#held = new Map<string, string[]>();
	/** What `track()` asked for. `#tracked` is this joined with every hold. */
	#base: string[] = [];

	#stopStream: (() => void) | null = null;
	#poll: ReturnType<typeof setInterval> | null = null;
	#running = false;
	#primedAt = new Map<string, number>();
	/** When the last refresh went on the wire, so a return from hiding can tell whether one is due. */
	#refreshedAt = 0;

	async start(symbols: string[] = []): Promise<void> {
		if (this.#running) return;

		this.#running = true;
		// Merged into, not replaced. Child effects run before the shell's, so the
		// terminal page's `track([symbol])` for a name opened straight from its
		// URL lands before this — and replacing the set dropped it. A symbol not
		// on the watchlist then never joined the poll, and its header waited on
		// a price no request would ever bring.
		this.#base = [...new Set([...this.#base, ...symbols.map((s) => s.toUpperCase())])];
		this.#tracked = this.#union();
		this.status = 'connecting';
		document.addEventListener('visibilitychange', this.#onVisibility);

		// The stale banner's Retry button is specified by the design but had
		// nothing to call. Point it at a real refresh.
		feed.onRetry(() => void this.refresh());

		await this.refresh();
		this.#openStream();
	}

	stop(): void {
		this.#running = false;
		document.removeEventListener('visibilitychange', this.#onVisibility);
		this.#stopStream?.();
		this.#stopStream = null;
		this.#stopPolling();
		this.status = 'idle';
	}

	/**
	 * Takes the poll down while the tab is hidden and puts it back on return.
	 * See the module docblock. A stream, when one exists, is left alone: it
	 * sends no requests by being open, and there is no interval behind it to
	 * pause.
	 */
	#onVisibility = (): void => {
		if (document.hidden) return this.#stopPolling();
		if (peek(() => this.status) === 'streaming') return;

		// Before arming, so `refresh` finds no poll to re-arm and the interval
		// is set exactly once.
		if (Date.now() - this.#refreshedAt >= POLL_MS) void this.refresh();
		this.#startPolling();
	};

	/**
	 * Adds symbols to the poll, for the life of the app — the watchlist and the
	 * open symbol. A component's own symbols go through `hold` instead.
	 */
	track(symbols: string[]): void {
		const additions = symbols
			.map((s) => s.toUpperCase())
			.filter((s) => s && !this.#base.includes(s));

		if (!additions.length) return;

		this.#base = [...this.#base, ...additions];
		this.#settle();
	}

	untrack(symbols: string[]): void {
		const drop = new Set(symbols.map((s) => s.toUpperCase()));
		const next = this.#base.filter((s) => !drop.has(s));
		if (next.length === this.#base.length) return;

		this.#base = next;
		this.#settle();
	}

	/**
	 * Puts `owner`'s symbols on the poll, replacing whatever it held before.
	 *
	 * For a component whose symbols belong to it rather than to the app — the
	 * right rail's index funds and the open name's sector fund — and which has
	 * to take them off again when it unmounts. `untrack` cannot do that safely:
	 * it removes a symbol whoever added it, so a rail untracking SPY on its way
	 * out would also stop pricing SPY as the open symbol or a watchlist row.
	 * `release` drops only what nothing else asked for.
	 *
	 * Calling it again with a different set is the update: the rail's sector
	 * fund changes with the open symbol, and the fund it no longer needs leaves
	 * the poll unless something else holds it.
	 */
	hold(owner: string, symbols: string[]): void {
		this.#held.set(owner, [...new Set(symbols.map((s) => s.toUpperCase()).filter(Boolean))]);
		this.#settle();
	}

	/** Lets go of everything `owner` held. See `hold`. */
	release(owner: string): void {
		if (!this.#held.delete(owner)) return;
		this.#settle();
	}

	#union(): string[] {
		return [...new Set([...this.#base, ...[...this.#held.values()].flat()])];
	}

	/**
	 * Recomputes the poll after any of the three edits above.
	 *
	 * The tracked set is dynamic now — the watchlist, the open symbol, the
	 * rail's funds. Re-opening the stream on every change would tear down a
	 * socket for one added ticker, so it is only rebuilt when it is running and
	 * the set actually changed, and a refresh goes out only when it grew.
	 */
	#settle(): void {
		const before = this.#tracked;
		const next = this.#union();
		const grew = next.some((s) => !before.includes(s));
		const shrank = before.some((s) => !next.includes(s));
		if (!grew && !shrank) return;

		this.#tracked = next;
		if (!this.#running) return;

		if (grew) void this.refresh();
		this.#reopenStream();
	}

	/** The snapshot for a symbol, or nothing if none has arrived. */
	get(symbol: string): ApiSnapshot | undefined {
		return this.snapshots[symbol.toUpperCase()];
	}

	/**
	 * The symbol's last price change, or nothing if it has not had one.
	 *
	 * Nothing for a symbol whose first snapshot has just landed, which is what
	 * stops a cold rail flashing all eight rows green the moment the first wave
	 * settles. A component draws it as a background and never as a digit.
	 */
	tick(symbol: string): Tick | undefined {
		const sym = symbol?.toUpperCase();
		return sym ? this.ticks[sym] : undefined;
	}

	/**
	 * No price yet, and no request has come back to say there isn't one.
	 *
	 * The caller draws a skeleton for this and an em dash otherwise. Note it goes
	 * false once a request settles even if that request produced nothing: a
	 * ticker the feed has no price for is a settled answer, and a placeholder
	 * that shimmers forever is worse than a dash, because it never stops
	 * promising something is coming.
	 */
	pending(symbol: string): boolean {
		const sym = symbol?.toUpperCase();
		if (!sym) return false;
		return this.snapshots[sym] === undefined && this.answered[sym] !== true;
	}

	/**
	 * One-shot quotes for symbols the poll doesn't cover — what search does when
	 * a lookup turns up a name the feed isn't following.
	 *
	 * Priced once and left alone: these aren't tracked, so re-fetching them on a
	 * timer would spend requests on rows nobody is looking at any more. The TTL
	 * is what makes reopening search a minute later fetch again rather than show
	 * a stale number.
	 *
	 * Deliberately quiet about failure. `status` and the stale banner describe
	 * the *terminal's* feed; a search row that couldn't be priced is not that,
	 * and shouldn't dim the whole app to say so.
	 */
	async prime(symbols: string[]): Promise<void> {
		const now = Date.now();
		const wanted = symbols
			.map((s) => s.toUpperCase())
			.filter((s) => !this.#tracked.includes(s))
			.filter((s) => now - (this.#primedAt.get(s) ?? 0) > PRIME_TTL_MS)
			.slice(0, PRIME_MAX);

		if (!wanted.length) return;

		// Stamped before the request rather than after: two keystrokes land
		// inside one round trip, and both would otherwise put it on the wire.
		for (const s of wanted) this.#primedAt.set(s, now);

		try {
			for (const snap of await provider.snapshot(wanted)) {
				this.#record(snap as ApiSnapshot);
			}
		} catch {
			// Released so the next keystroke can retry. The row meanwhile shows no
			// price at all, which is the honest reading of "we don't know".
			for (const s of wanted) this.#primedAt.delete(s);
		} finally {
			// Answered either way: the question came back. A name the upstream
			// priced and a name it didn't are both settled, and a search row that
			// shimmers indefinitely is the failure mode this flag exists to stop.
			for (const s of wanted) this.answered[s] = true;
		}
	}

	/** Public because the stale banner's Retry calls it. */
	async refresh(): Promise<void> {
		// Every refresh restarts the wait for the next one, whoever asked for it.
		// Retry firing a request and then the interval firing a second one two
		// seconds later is a wasted round trip, and it would also leave the
		// countdown describing a poll that had already been overtaken. Guarded on
		// `#poll` — the plain field, never `nextPollAt` — so a refresh with no
		// poll behind it (a stream is open, or `track` extended the set before
		// polling started) doesn't invent a schedule.
		if (this.#poll) this.#armPoll();
		this.#refreshedAt = Date.now();

		if (!this.#tracked.length) {
			// Nothing to ask about is not a failure. Without this an empty
			// watchlist on first paint would raise the stale banner.
			//
			// `peek` because this runs synchronously inside the shell's start
			// effect: reading `status` normally here subscribed that effect to
			// the value the next line writes. See the module docblock.
			if (peek(() => this.status) === 'connecting') this.status = 'polling';
			return;
		}

		// Captured before the await: `track()` can extend the set mid-flight, and
		// marking those as answered would claim a reply to a question this request
		// never carried.
		const asked = this.#tracked;

		try {
			const snaps = (await provider.snapshot(asked)) as ApiSnapshot[];

			// `snapshots` settles per symbol so one bad ticker can't sink a wave,
			// which means a wholly-failed request resolves to an empty array
			// rather than throwing. Without this the status would sit on
			// 'connecting' forever and the stale banner would never fire.
			if (!snaps.length) throw new Error('the feed returned no prices');

			for (const snap of snaps) this.#record(snap);
			this.error = undefined;
			const status = peek(() => this.status);
			if (status === 'connecting' || status === 'error') this.status = 'polling';
			// A refresh that returned data clears the degraded state the whole
			// terminal dims itself for.
			if (feed.stale) feed.status = 'live';
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
			this.status = 'error';
			// Values stay on screen at 45% with an "as of" stamp — the design's
			// stale state, driven by an actual failed request.
			feed.markStale();
		} finally {
			// See `prime`: a failed wave is still an answer as far as the skeleton
			// is concerned. Rows fall back to a dash under the stale banner, which
			// is the state that says "the feed is down" — a shimmer would say
			// "any moment now" while nothing is coming.
			for (const s of asked) this.answered[s] = true;
		}
	}

	/**
	 * Opens the trade stream if there is one.
	 *
	 * `stream` is absent from every provider today, and its absence is the
	 * normal case rather than a fault: without it prices poll, which is a
	 * slower feed and not a simulated one. That distinction is the whole reason
	 * the status chip says `DELAYED` instead of what it used to say.
	 */
	#openStream(): void {
		if (!provider.stream) {
			this.status = 'polling';
			this.#startPolling();
			return;
		}

		this.#stopStream = provider.stream(
			this.#tracked,
			(trades) => {
				for (const t of trades) this.#applyTrade(t.symbol, t.px, t.at);
				this.lastTickAt = Date.now();
			},
			(s) => {
				if (s === 'open') {
					this.status = 'streaming';
					this.#stopPolling();
					return;
				}
				// Closed or errored: keep prices moving on the REST endpoint
				// rather than freezing at the last print. 'error' is left alone —
				// a failing refresh is the more serious signal and shouldn't be
				// painted over by the socket dropping.
				const status = peek(() => this.status);
				if (status !== 'idle' && status !== 'error') this.status = 'polling';
				this.#startPolling();
			}
		);
	}

	#reopenStream(): void {
		if (!provider.stream) return;
		this.#stopStream?.();
		this.#stopStream = null;
		this.#openStream();
	}

	/**
	 * A print carries a price and nothing else, so the day move is recomputed
	 * against the previous close held from the snapshot, and the session's
	 * high/low are extended locally rather than waiting for the next refresh.
	 */
	#applyTrade(symbol: string, px: number, at: number): void {
		const prev = peek(() => this.snapshots[symbol]);
		if (!prev) return;

		this.#record({
			...prev,
			px,
			pct: prev.prevClose ? ((px - prev.prevClose) / prev.prevClose) * 100 : prev.pct,
			high: prev.high === undefined ? undefined : Math.max(prev.high, px),
			low: prev.low === undefined ? undefined : Math.min(prev.low, px),
			at
		});
	}

	/**
	 * The one place a snapshot lands, and therefore the one place a tick is
	 * noticed.
	 *
	 * Three callers used to assign `snapshots[sym]` directly — the poll, the
	 * one-shot `prime`, and a streamed print. Routing all three through here is
	 * what makes "did the price change, and which way" a single computation:
	 * whichever path a new price arrives on, it is compared against the price it
	 * replaces and nothing else. Comparing against `prevClose` instead would
	 * describe the day's move, which is a different statement and is already on
	 * screen beside the price in its own colour.
	 *
	 * `peek` on both reads for the reason the module docblock gives at length:
	 * these are reads that decide what this class does next, and `refresh` is
	 * called from inside an `$effect`. Reading reactive state and then writing
	 * it there is the self-invalidating loop this module has already shipped
	 * once.
	 */
	#record(snap: ApiSnapshot): void {
		const dir = tickDirection(peek(() => this.snapshots[snap.symbol])?.px, snap.px);

		this.snapshots[snap.symbol] = snap;
		if (!dir) return;

		this.ticks[snap.symbol] = { dir, seq: (peek(() => this.ticks[snap.symbol])?.seq ?? 0) + 1 };
	}

	/**
	 * Hidden is checked here, not only in the visibility handler, because this
	 * is also reached from `start()` and from a stream dropping — and a tab
	 * opened in the background must not begin polling just because it loaded.
	 */
	#startPolling(): void {
		if (this.#poll || !this.#running || document.hidden) return;
		this.#armPoll();
	}

	/**
	 * Arms — or re-arms — the interval, and stamps when it will fire.
	 *
	 * One function for both so the timer and the timestamp cannot drift apart.
	 * Written separately they can: `setInterval` keeps its own schedule and does
	 * not restart because someone called `refresh()` by hand, so a stamp written
	 * at the top of `refresh` would have been a full period out after every
	 * Retry. Here the clock is only ever stamped by the code that sets the timer,
	 * against the same `POLL_MS`.
	 *
	 * Only the price feed's 20s poll is surfaced. `tape.svelte.ts` runs its own
	 * 60s refresh for the universe snapshot; a second countdown next to this one
	 * would be two numbers racing in the chrome to describe something nobody
	 * asked about, so it is deliberately not exposed.
	 */
	#armPoll(): void {
		if (!this.#running) return;
		if (this.#poll) clearInterval(this.#poll);
		this.#poll = setInterval(() => void this.refresh(), POLL_MS);
		this.nextPollAt = Date.now() + POLL_MS;
	}

	#stopPolling(): void {
		if (!this.#poll) return;
		clearInterval(this.#poll);
		this.#poll = null;
		// No poll, no deadline. The countdown disappears rather than resting on a
		// stale number — when the stream opens, the next print is not scheduled.
		this.nextPollAt = undefined;
	}
}

export const live = new LiveFeed();

/**
 * Everything the screen knows about a symbol: price, company record, and the
 * after-hours print, folded into one view.
 *
 * Never returns `undefined` for a syntactically valid ticker. The old version
 * did, for every name outside the fixture, and that was the coverage gate. A
 * symbol nothing has answered for yet comes back `pending` — which is a
 * different statement from "this symbol does not exist", and the one the UI
 * needs in order to show a skeleton rather than a dash.
 */
export function quoteOf(symbol: string): SymbolView | undefined {
	const sym = symbol?.toUpperCase();
	if (!sym) return undefined;

	let view = emptyView(sym);

	const snap = live.get(sym);
	if (snap) view = withSnapshot(view, snap);

	const record = company.get(sym);
	if (record.company) view = withCompany(view, record.company);
	if (record.extended) view = { ...view, extended: record.extended };

	/*
	 * `pending` is asserted from the feed, not from whether a price turned up.
	 *
	 * `emptyView` starts it true and only `withSnapshot` cleared it, so a symbol
	 * whose request *failed* kept it true forever — and the quote header, which
	 * draws a skeleton for exactly this flag, shimmered indefinitely under a
	 * stale banner that had already announced the feed was down. A placeholder
	 * that never resolves is the worst of the three states: it neither shows a
	 * value nor admits there isn't one, and it never stops promising.
	 *
	 * `live.pending` goes false the moment a request settles, whatever it
	 * returned, which is what the flag is documented to mean in `view.ts`.
	 *
	 * Stale is a property of the price, since that is the only part whose age
	 * changes what a reader should believe. It is asserted from the feed rather
	 * than from the timestamp: a closed market is not a stale feed.
	 */
	return { ...view, pending: live.pending(sym), stale: feed.stale };
}

/** `quoteOf` across a list. Order is preserved and nothing is dropped. */
export function quotesOf(symbols: string[]): SymbolView[] {
	return symbols
		.map(quoteOf)
		.filter((v): v is SymbolView => v !== undefined);
}
