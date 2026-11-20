/**
 * Stocktwits — retail positioning and how loud a name is.
 *
 * `api.stocktwits.com/api/2/streams/symbol/{SYMBOL}.json` is the feed behind
 * the platform's own symbol pages: free, no key, no account. It is the only
 * free source found for the two things the Sentiment tab was inventing — a
 * bull/bear split and a measure of chatter.
 *
 * ## What this is, and what it is not
 *
 * It is **not a survey, and not "the crowd"**. It is the bull/bear split of the
 * subset of recent messages whose authors chose to tag one, which in practice
 * is about a third of them. That distinction is not pedantry: a 90% bullish
 * reading over nine tagged messages and the same figure over nine hundred are
 * different claims, and a panel showing only the percentage conflates them. So
 * `tagged` and `messages` are both returned, and the UI is expected to say what
 * the split is of.
 *
 * ## The sample window is hours, not days
 *
 * The stream pages thirty messages at a time. For a name people are actually
 * posting about that is a few hours, so reconstructing the fortnight the buzz
 * chart was designed around would cost hundreds of requests. Three pages is the
 * compromise: enough to see a rate and a recent trend, cheap enough to cache
 * for five minutes. The series is therefore hourly and carries `spanHours`, so
 * the panel can label the window it got rather than assert one it didn't.
 *
 * Nothing here is inferred beyond the sample. Gaps *inside* the window are real
 * zeros — no one posted that hour, and we have every message in the span — and
 * so is every hour from the newest message up to the read, since the stream is
 * newest first. The series never extends past the oldest message seen. The
 * bucketing is `hourlyBuzz` in `domain/buzz.ts`.
 */

import { hourlyBuzz } from '$lib/domain/buzz';
import { stocktwitsUnknown } from '$lib/domain/stocktwitsAnswer';
import { cached } from '../cache';
import { upstream, UpstreamError } from '../http';

const BASE = 'https://api.stocktwits.com/api/2/streams/symbol';

/** Chatter moves fast enough to be worth re-reading, slowly enough to cache. */
const TTL_MS = 5 * 60_000;
const SWR_MS = 15 * 60_000;

/** Three pages, ~90 messages. See the note above on why not more. */
const PAGES = 3;

/** The most recent hourly buckets to return. Matches the panel's bar count. */
const BUCKETS = 14;

interface Message {
	id?: number;
	created_at?: string;
	entities?: { sentiment?: { basic?: string } | null } | null;
}

interface Body {
	symbol?: { watchlist_count?: number };
	cursor?: { max?: number; more?: boolean };
	messages?: Message[];
}

export interface Crowd {
	symbol: string;
	bullish?: number;
	bearish?: number;
	tagged: number;
	messages: number;
	watchers?: number;
	buzz: { date: string; count: number }[];
	buzzDelta?: number;
	spanHours?: number;
	at: number;
}

export async function crowd(symbol: string): Promise<Crowd | null> {
	const sym = symbol.toUpperCase();

	return cached(`stocktwits:${sym}`, { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const collected: Message[] = [];
		let watchers: number | undefined;
		let cursor: number | undefined;

		for (let page = 0; page < PAGES; page++) {
			const url = `${BASE}/${encodeURIComponent(sym)}.json${cursor ? `?max=${cursor}` : ''}`;
			let body: Body;
			try {
				body = await upstream<Body>(url, { source: 'stocktwits/stream' });
			} catch (e) {
				// Stocktwits' own "Symbol not found" is an answer: no such name.
				// Every other failure is the feed's, and keeps its words.
				if (page === 0 && e instanceof UpstreamError && stocktwitsUnknown(e.status, e.answer?.body)) {
					return null;
				}
				throw e;
			}

			// The first page is the one that establishes the symbol exists. A later
			// page failing is a thinner sample, not a failure.
			if (!body?.messages?.length) {
				if (page === 0) return null;
				break;
			}

			if (page === 0) watchers = body.symbol?.watchlist_count;
			collected.push(...body.messages);

			if (!body.cursor?.more || !body.cursor.max) break;
			cursor = body.cursor.max;
		}

		if (!collected.length) return null;

		/* ---- The split, over tagged messages only ------------------------- */

		let bull = 0;
		let bear = 0;
		for (const m of collected) {
			const tag = m.entities?.sentiment?.basic;
			if (tag === 'Bullish') bull++;
			else if (tag === 'Bearish') bear++;
		}
		const tagged = bull + bear;

		/* ---- The buzz series, bucketed by hour ---------------------------- */

		const stamps = collected
			.map((m) => Date.parse(m.created_at ?? ''))
			.filter((t) => Number.isFinite(t));

		const { buzz, buzzDelta, spanHours } = hourlyBuzz(stamps, Date.now(), BUCKETS);

		return {
			symbol: sym,
			bullish: tagged ? (bull / tagged) * 100 : undefined,
			bearish: tagged ? (bear / tagged) * 100 : undefined,
			tagged,
			messages: collected.length,
			watchers,
			buzz,
			buzzDelta,
			spanHours,
			at: Date.now()
		} satisfies Crowd;
	});
}
