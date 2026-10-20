import type { ApiCompany, ApiEarningsDate, ApiExtended } from '$lib/data/api';
import { provider, type Headline } from '$lib/data/provider';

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
 * - the **extended-hours print** for a minute, because when it is live at all
 *   it is the only price that is moving.
 *
 * That last one is also the only thing here that refreshes on a timer, and only
 * for the symbol currently on screen, while the tab is visible — see `focus`.
 */

const STATIC_TTL_MS = 30 * 60_000;
const NEWS_TTL_MS = 10 * 60_000;
const EXTENDED_TTL_MS = 60_000;

export interface CompanyRecord {
	symbol: string;
	/** The whole server-composed record. Absent until the first read settles. */
	company?: ApiCompany;
	news?: Headline[];
	/** The pre/post-market print. `session: 'closed'` mid-session is normal. */
	extended?: ApiExtended;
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
	/** Symbols with a request already out, so a re-render cannot double it. */
	#inFlight = new Set<string>();

	#focused: string | null = null;
	#timer: ReturnType<typeof setInterval> | null = null;
	/** Between `focus` and `blur`. The timer alone can't say, since hiding the tab stops it. */
	#watching = false;

	/**
	 * What is known about a symbol right now.
	 *
	 * Always returns a record rather than `undefined`, so call sites can read
	 * `company.get(s).company?.peTTM` without a guard at every level. An
	 * untouched symbol is an empty record, which is the truth: nothing known.
	 */
	get(symbol: string): CompanyRecord {
		return this.#records[symbol] ?? EMPTY;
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
		this.#timer = setInterval(() => {
			if (this.#focused) this.load(this.#focused, true);
		}, EXTENDED_TTL_MS);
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

		// Settled rather than awaited in sequence. A name with no analyst
		// coverage, no options and no news is an ordinary state, and one of the
		// three failing should cost that field rather than the tab.
		const [record, news, extended] = await Promise.allSettled([
			wantStatic && provider.company ? provider.company(symbol) : null,
			wantNews && provider.companyNews ? provider.companyNews(symbol) : null,
			wantExtended && provider.extended ? provider.extended(symbol) : null
		]);

		const value = <T>(r: PromiseSettledResult<T | null>): T | undefined =>
			r.status === 'fulfilled' && r.value ? r.value : undefined;

		const failure = [record, news, extended].find((r) => r.status === 'rejected');
		const prev = this.get(symbol);

		this.#records[symbol] = {
			symbol,
			// `?? prev.x` matters on a partial refresh: an extended-only pass does
			// not ask for the record, so merging its undefined in would blank the
			// grid already on screen.
			company: value(record) ?? prev.company,
			news: value(news) ?? prev.news,
			extended: value(extended) ?? prev.extended,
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
		if (wantExtended && !value(extended)) this.#extendedAt.delete(symbol);
	}
}

export const company = new CompanyState();

/**
 * The next scheduled report, or nothing when none is on the calendar.
 *
 * A company that reported last week genuinely has no next date announced, and
 * saying so is correct — the dataset this replaced printed one regardless. The
 * comparison includes today, because a company reporting this afternoon is
 * still next.
 */
export function nextEarnings(record: CompanyRecord): ApiEarningsDate | undefined {
	const earnings = record.company?.earnings;
	if (!earnings) return undefined;
	return earnings.date >= new Date().toISOString().slice(0, 10) ? earnings : undefined;
}
