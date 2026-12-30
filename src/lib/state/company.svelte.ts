import type { ApiCompany, ApiExtended } from '$lib/data/api';
import { provider, type Headline } from '$lib/data/provider';
import { extendedTick } from '$lib/domain/extendedTick';
import { mergeExtendedPrint } from '$lib/domain/priceStream';
import type { Tick } from './live.svelte';

/**
 * The company record behind the drawer.
 *
 * `live.svelte.ts` is the same idea for price and explains the shape: a
 * reactive store read synchronously, so nothing blocks a render and `$derived`
 * keeps working. This is the slower half of it — fundamentals, analyst
 * coverage, short interest, volatility, options positioning, trailing returns
 * and the earnings date.
 *
 * Because none of that ticks, the loading rules are the opposite of price's.
 * Price polls. This fetches **once per symbol, on demand**, and holds the
 * answer: a P/E is the same figure a minute later, and a short-interest report
 * is published fortnightly.
 *
 * ## One request, where there used to be five
 *
 * This module used to fan out to profile, fundamentals, ratings, earnings and
 * news separately and stitch the results together in the browser. The
 * composition moved to the server, where the upstreams are actually reachable
 * and where the cache is shared by every open tab, so the static half is now a
 * single call to `/api/company`. What is left here is the part that genuinely
 * belongs to a browser session: when to ask, and what to do while waiting.
 *
 * ## Three clocks, not one
 *
 * The three things fetched here decay at very different rates, so they are
 * stamped separately rather than refreshed together:
 *
 * - the **record** stands for half an hour (the server holds it an hour);
 * - **news** for ten minutes, being the one part that moves during a session;
 * - the **extended-hours print** for a minute — every 20 seconds while it is a
 *   pre-market, after-hours or overnight print, because then it is the only
 *   price that is moving.
 *
 * That last one is also the only thing here that refreshes on a timer, and only
 * for the symbol currently on screen, while the tab is visible — see `focus`.
 */

const STATIC_TTL_MS = 30 * 60_000;
const NEWS_TTL_MS = 10 * 60_000;
const EXTENDED_TTL_MS = 60_000;
/**
 * The timer's tick. While the on-screen print is a pre- or post-market one it
 * is the only price on the page that moves — the headline is the regular
 * close by design — so it is asked for on the price feed's own 20-second
 * cadence. The server holds each read a minute (`sources/nasdaq.ts`), so this
 * costs Nasdaq nothing more; it only stops a print landing on the server from
 * waiting up to a minute more to reach the screen. The overnight print
 * (`night`) is live too: it is the quote page's, held 30 s on the server
 * (`design/overnight-session.md`, B5), and until the night's first trade the
 * answer is the evening's `post` print, re-asked as one so that first trade
 * arrives. At other hours every third tick, the old minute.
 */
const EXTENDED_LIVE_MS = 20_000;
const IDLE_TICKS = Math.round(EXTENDED_TTL_MS / EXTENDED_LIVE_MS);

export interface CompanyRecord {
	symbol: string;
	/** The whole server-composed record. Absent until the first read settles. */
	company?: ApiCompany;
	news?: Headline[];
	/** The pre/post-market print. `session: 'closed'` mid-session is normal. */
	extended?: ApiExtended;
	/**
	 * The extended print's last change of price, for the header's tick flash —
	 * the headline's own treatment, from the same `Tick` shape. Set only when
	 * an answer carries a different price from the one on screen.
	 */
	extendedTick?: Tick;
	/** A request for the static half has settled, successfully or not. */
	settled: boolean;
	newsSettled: boolean;
	error?: string;
}

const EMPTY: CompanyRecord = { symbol: '', settled: false, newsSettled: false };

class CompanyState {
	#records = $state<Record<string, CompanyRecord>>({});

	#staticAt = new Map<string, number>();
	#newsAt = new Map<string, number>();
	#extendedAt = new Map<string, number>();
	/** Last time SSE delivered an active extended print for a symbol; plain (not `$state`). */
	#extendedStreamedAt = new Map<string, number>();
	/** Symbols with a request already out, so a re-render cannot double it. */
	#inFlight = new Set<string>();

	#focused: string | null = null;
	#timer: ReturnType<typeof setInterval> | null = null;
	#ticks = 0;
	/** Between `focus` and `blur`. The timer alone can't say, since hiding the tab stops it. */
	#watching = false;

	/**
	 * What is known about a symbol right now.
	 *
	 * Always returns a record rather than `undefined`, so call sites can read
	 * `company.get(s).company?.peTTM` without a guard at every level. An
	 * untouched symbol is an empty record, which is the truth: nothing known.
	 */
	/** How often the on-screen extended print is asked for, ms — what the header's line states. */
	readonly extendedPollMs = EXTENDED_LIVE_MS;

	get(symbol: string): CompanyRecord {
		return this.#records[symbol] ?? EMPTY;
	}

	/**
	 * Applies an extended-hours print pushed over SSE (`event: extended`).
	 *
	 * Merges monotonically via `mergeExtendedPrint` so older or slower-cached
	 * prints never regress the header or `1D` grey line, drives `extendedTick`
	 * for the header's second-line flash, and marks SSE fresh so the 20-second
	 * REST `/api/extended` fallback timer stays quiet while ticks are arriving.
	 */
	applyExtended(tick: ApiExtended): void {
		const symbol = tick.symbol.trim().toUpperCase();
		if (!symbol) return;

		const normalized = tick.symbol === symbol ? tick : { ...tick, symbol };
		const now = Date.now();
		if (normalized.session === 'closed') {
			this.#extendedStreamedAt.delete(symbol);
		} else {
			this.#extendedStreamedAt.set(symbol, now);
		}

		const prev = this.get(symbol);
		const merged = mergeExtendedPrint(prev.extended, normalized);
		const nextTick = extendedTick(prev.extended, merged, prev.extendedTick);

		this.#records[symbol] = {
			...prev,
			symbol,
			extended: merged,
			extendedTick: nextTick
		};

		if (merged.session !== 'closed') {
			this.#extendedAt.set(symbol, now);
		}
	}

	/**
	 * Fetches everything the drawer needs for a symbol.
	 *
	 * Safe to call on every render — the TTLs and the in-flight set are what
	 * make that true, and the terminal calls it from an `$effect` that reruns
	 * whenever the selection changes.
	 *
	 * `forceExtended` is for `focus`'s timer alone, and for the reason
	 * `tape.svelte.ts` forces its own: the timer *is* the cadence, so it must
	 * not be deduped by the TTL it is pacing. It was, and it lost every other
	 * tick — a tick stamps the print, the next lands sixty seconds later, and
	 * sixty seconds is not *more* than the sixty-second TTL. The print meant to
	 * refresh every minute refreshed every two. `>=` would only move the
	 * problem: one tick running a few milliseconds late leaves the next gap a
	 * few short, and that tick skips instead. The news and the record stay on
	 * their own TTLs either way.
	 */
	load(symbol: string, forceExtended = false): void {
		if (!symbol) return;

		const now = Date.now();
		const wantStatic = now - (this.#staticAt.get(symbol) ?? 0) > STATIC_TTL_MS;
		const wantNews = now - (this.#newsAt.get(symbol) ?? 0) > NEWS_TTL_MS;
		const wantExtended =
			forceExtended || now - (this.#extendedAt.get(symbol) ?? 0) > EXTENDED_TTL_MS;

		if (!wantStatic && !wantNews && !wantExtended) return;
		if (this.#inFlight.has(symbol)) return;

		this.#inFlight.add(symbol);
		void this.#fetch(symbol, wantStatic, wantNews, wantExtended).finally(() => {
			this.#inFlight.delete(symbol);
		});
	}

	/**
	 * Keeps one symbol's extended-hours price refreshing.
	 *
	 * Only the symbol on screen, and only this field: the rest of the record is
	 * static enough that a timer over it would be spending requests to re-read
	 * numbers that cannot have changed. Called from the terminal's `$effect`, so
	 * switching symbols moves the timer rather than adding one.
	 *
	 * And only while the tab is visible. Each tick is a `load()`, which also
	 * re-reads whatever else has aged out, so a terminal left behind other tabs
	 * kept asking for the extended print every minute, the news every ten and
	 * the whole company record every thirty, for nobody. On return the same
	 * TTL-gated `load()` catches up on whatever is due, and nothing else.
	 */
	focus(symbol: string): void {
		this.#focused = symbol;
		if (this.#watching) return;
		this.#watching = true;
		document.addEventListener('visibilitychange', this.#onVisibility);
		if (!document.hidden) this.#resume();
	}

	blur(): void {
		this.#focused = null;
		if (!this.#watching) return;
		this.#watching = false;
		document.removeEventListener('visibilitychange', this.#onVisibility);
		this.#pause();
	}

	#onVisibility = (): void => {
		if (document.hidden) return this.#pause();
		if (this.#focused) this.load(this.#focused);
		this.#resume();
	};

	#resume(): void {
		if (this.#timer) return;
		this.#ticks = 0;
		this.#timer = setInterval(() => {
			const symbol = this.#focused;
			if (!symbol) return;
			this.#ticks += 1;
			const session = this.get(symbol).extended?.session;
			const live = session === 'pre' || session === 'post' || session === 'night';
			const streamedAt = this.#extendedStreamedAt.get(symbol);
			const sseFresh = streamedAt !== undefined && Date.now() - streamedAt < EXTENDED_TTL_MS;
			if (sseFresh) {
				if (this.#ticks % IDLE_TICKS === 0) this.load(symbol, false);
			} else if (live || this.#ticks % IDLE_TICKS === 0) {
				this.load(symbol, true);
			}
		}, EXTENDED_LIVE_MS);
	}

	#pause(): void {
		if (!this.#timer) return;
		clearInterval(this.#timer);
		this.#timer = null;
	}

	async #fetch(
		symbol: string,
		wantStatic: boolean,
		wantNews: boolean,
		wantExtended: boolean
	): Promise<void> {
		// Stamped before the wire rather than after, so a slow round trip cannot
		// let a second call through behind it.
		const now = Date.now();
		if (wantStatic) this.#staticAt.set(symbol, now);
		if (wantNews) this.#newsAt.set(symbol, now);
		if (wantExtended) this.#extendedAt.set(symbol, now);

		const extendedRead = wantExtended && provider.extended ? provider.extended(symbol) : null;
		// The print lands the moment it is answered. It is the one price on the
		// page that moves outside the session, and waiting for the pass below
		// held it behind the company record — six seconds on a cold server with
		// the print already answered (`check:ui` dayMove, 20 November 2026).
		// The pass writes it again with the rest; `extendedTick` draws no second
		// flash for the same answer.
		extendedRead?.then(
			(next) => {
				if (next) this.#landExtended(symbol, next);
			},
			() => {}
		);

		// Settled rather than awaited in sequence. A name with no analyst
		// coverage, no options and no news is an ordinary state, and one of the
		// three failing should cost that field rather than the tab.
		const [record, news, extended] = await Promise.allSettled([
			wantStatic && provider.company ? provider.company(symbol) : null,
			wantNews && provider.companyNews ? provider.companyNews(symbol) : null,
			extendedRead
		]);

		const value = <T>(r: PromiseSettledResult<T | null>): T | undefined =>
			r.status === 'fulfilled' && r.value ? r.value : undefined;

		const failure = [record, news, extended].find((r) => r.status === 'rejected');
		const prev = this.get(symbol);
		const next = value(extended);
		const mergedExtended = next ? mergeExtendedPrint(prev.extended, next) : prev.extended;
		const tick: Tick | undefined = extendedTick(prev.extended, mergedExtended, prev.extendedTick);
		if (mergedExtended?.session === 'closed') this.#extendedStreamedAt.delete(symbol);

		this.#records[symbol] = {
			symbol,
			// `?? prev.x` matters on a partial refresh: an extended-only pass does
			// not ask for the record, so merging its undefined in would blank the
			// grid already on screen.
			company: value(record) ?? prev.company,
			news: value(news) ?? prev.news,
			extended: mergedExtended,
			extendedTick: tick,
			settled: prev.settled || wantStatic,
			newsSettled: prev.newsSettled || wantNews,
			error:
				failure?.status === 'rejected'
					? failure.reason instanceof Error
						? failure.reason.message
						: String(failure.reason)
					: undefined
		};

		// A wholly failed pass should not be cached for half an hour. Releasing
		// the stamp lets reopening the symbol retry rather than wait out the TTL.
		if (wantStatic && !value(record)) this.#staticAt.delete(symbol);
		if (wantNews && !value(news)) this.#newsAt.delete(symbol);
		if (wantExtended && !value(extended) && this.#extendedAt.get(symbol) === now) {
			this.#extendedAt.delete(symbol);
		}
	}

	/** The extended print alone, merged monotonically into whatever the record holds. */
	#landExtended(symbol: string, next: ApiExtended): void {
		const prev = this.get(symbol);
		const merged = mergeExtendedPrint(prev.extended, next);
		if (merged.session === 'closed') this.#extendedStreamedAt.delete(symbol);
		this.#records[symbol] = {
			...prev,
			symbol,
			extended: merged,
			extendedTick: extendedTick(prev.extended, merged, prev.extendedTick)
		};
	}
}

export const company = new CompanyState();
