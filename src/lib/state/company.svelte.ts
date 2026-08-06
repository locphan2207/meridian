import type { EarningsEvent, Fundamentals, Headline, Profile, Ratings } from '$lib/data/provider';
import { provider } from '$lib/data/provider';
import { configured } from '$lib/data/transport';

/**
 * The company record behind the drawer.
 *
 * `live.svelte.ts` is the same idea for price and explains the shape: a
 * reactive store read synchronously, so nothing blocks a render and `$derived`
 * keeps working. This is the slower half of it — fundamentals, analyst
 * coverage, the earnings date and per-symbol news, none of which tick.
 *
 * Because they don't tick, the loading rules are the opposite of price's. Price
 * polls every 30s for thirteen symbols. This fetches **once per symbol, on
 * demand**, and holds the answer: a P/E does not change between two glances at
 * the same terminal, and re-fetching one would spend the rate limit that the
 * price poll actually needs.
 *
 * Failure is deliberately quiet, for the same reason `live.prime` is. A drawer
 * that couldn't reach the fundamentals endpoint falls back to the simulated
 * record and reads exactly as it did before any of this existed. That is a
 * narrower fact than "the feed is down", and dimming the whole terminal to say
 * it would overstate it — `error` is published for anyone who wants to, and
 * nothing currently does.
 */

/** Five calls per symbol, once. See the comment above for why this is safe. */
const STATIC_TTL_MS = 6 * 60 * 60_000;

/** News is the one part that moves during a session. */
const NEWS_TTL_MS = 10 * 60_000;

export interface CompanyRecord {
	symbol: string;
	profile?: Profile;
	fundamentals?: Fundamentals;
	ratings?: Ratings;
	/** Upcoming releases, soonest first. */
	earnings?: EarningsEvent[];
	news?: Headline[];
	/** A request for the static half has settled, successfully or not. */
	settled: boolean;
	newsSettled: boolean;
	error?: string;
}

const EMPTY: CompanyRecord = { symbol: '', settled: false, newsSettled: false };

class CompanyState {
	#records = $state<Record<string, CompanyRecord>>({});

	/** When each symbol's two halves were last fetched. */
	#staticAt = new Map<string, number>();
	#newsAt = new Map<string, number>();
	/** Symbols with a request already on the wire, so a re-render can't double it. */
	#inFlight = new Set<string>();

	/** Whether there is a provider to ask at all. */
	get available(): boolean {
		return configured && typeof provider.fundamentals === 'function';
	}

	/**
	 * What is known about a symbol right now.
	 *
	 * Always returns a record rather than `undefined`, so call sites read
	 * `company.get(s).fundamentals?.peTTM` without a guard at every level. An
	 * untouched symbol is an empty record, which is the truth: nothing known.
	 */
	get(symbol: string): CompanyRecord {
		return this.#records[symbol] ?? EMPTY;
	}

	/**
	 * Fetches everything the drawer needs for a symbol, once.
	 *
	 * Safe to call on every render — the TTL and the in-flight set are what make
	 * that true, and the terminal does call it from an `$effect` that reruns
	 * whenever the selected symbol changes.
	 */
	load(symbol: string): void {
		if (!symbol || !this.available) return;

		const now = Date.now();
		const staleStatic = now - (this.#staticAt.get(symbol) ?? 0) > STATIC_TTL_MS;
		const staleNews = now - (this.#newsAt.get(symbol) ?? 0) > NEWS_TTL_MS;
		if (!staleStatic && !staleNews) return;
		if (this.#inFlight.has(symbol)) return;

		this.#inFlight.add(symbol);
		void this.#fetch(symbol, staleStatic, staleNews).finally(() => {
			this.#inFlight.delete(symbol);
		});
	}

	async #fetch(symbol: string, wantStatic: boolean, wantNews: boolean): Promise<void> {
		// Stamped before the wire rather than after, so a slow round trip can't
		// let a second call through behind it.
		const now = Date.now();
		if (wantStatic) this.#staticAt.set(symbol, now);
		if (wantNews) this.#newsAt.set(symbol, now);

		// One wave of five. Settled rather than awaited in sequence: a symbol with
		// no profile (an ETF) or no analyst coverage is normal, and one endpoint
		// answering 403 on a tier that lost it should cost that field, not the tab.
		const [profile, fundamentals, ratings, earnings, news] = await Promise.allSettled([
			wantStatic && provider.profile ? provider.profile(symbol) : null,
			wantStatic && provider.fundamentals ? provider.fundamentals(symbol) : null,
			wantStatic && provider.ratings ? provider.ratings(symbol) : null,
			wantStatic && provider.earnings ? provider.earnings(symbol) : null,
			wantNews && provider.companyNews ? provider.companyNews(symbol) : null
		]);

		const value = <T>(r: PromiseSettledResult<T | null>): T | undefined =>
			r.status === 'fulfilled' && r.value ? r.value : undefined;

		const reason = [profile, fundamentals, ratings, earnings, news].find(
			(r) => r.status === 'rejected'
		);

		const prev = this.get(symbol);

		this.#records[symbol] = {
			symbol,
			// `?? prev.x` matters on a news-only refresh: that pass doesn't ask for
			// the static half, so merging its undefineds in would blank the grid
			// that is already on screen.
			profile: value(profile) ?? prev.profile,
			fundamentals: value(fundamentals) ?? prev.fundamentals,
			ratings: value(ratings) ?? prev.ratings,
			earnings: value(earnings) ?? prev.earnings,
			news: value(news) ?? prev.news,
			settled: prev.settled || wantStatic,
			newsSettled: prev.newsSettled || wantNews,
			error:
				reason?.status === 'rejected'
					? reason.reason instanceof Error
						? reason.reason.message
						: String(reason.reason)
					: undefined
		};

		// A wholly failed static pass shouldn't be cached for six hours. Releasing
		// the stamp lets reopening the symbol try again.
		if (wantStatic && !value(profile) && !value(fundamentals) && !value(ratings)) {
			this.#staticAt.delete(symbol);
		}
		if (wantNews && !value(news)) this.#newsAt.delete(symbol);
	}
}

export const company = new CompanyState();

/**
 * The next scheduled report, or undefined when none is on the calendar.
 *
 * The vendor's window includes today, and a company reporting this afternoon is
 * still "next" — so this filters on the date rather than dropping anything not
 * strictly in the future.
 */
export function nextEarnings(record: CompanyRecord): EarningsEvent | undefined {
	const today = new Date().toISOString().slice(0, 10);
	return record.earnings?.find((e) => e.date >= today);
}
