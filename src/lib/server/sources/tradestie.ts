/**
 * Tradestie — which way r/wallstreetbets is leaning.
 *
 * `tradestie.com/api/v1/apps/reddit` returns the day's most-discussed WSB
 * tickers with a signed sentiment score read from the comment text, plus the
 * comment count the score was read from. Free, no key.
 *
 * This is the half `apewisdom.ts` cannot supply. ApeWisdom counts mentions
 * across many subreddits and never reads them; this reads one board and covers
 * a few dozen names. Neither is a substitute for the other, which is why both
 * are here and why `domain/social.ts` joins them rather than picking one.
 *
 * ## The sample is one board, and that is a real limit
 *
 * r/wallstreetbets is not "retail" and is certainly not "the market". It is one
 * loud, self-selecting, options-heavy community, and a bullish reading here is
 * evidence about that community and nothing wider. The score therefore travels
 * with `comments` for the same reason the Stocktwits split travels with
 * `tagged`: 0.5 over four comments and 0.5 over four hundred are different
 * claims, and a panel showing only the score conflates them.
 *
 * ## `date` gives real history, which is unusual and worth using
 *
 * The endpoint accepts `?date=MM-DD-YYYY` and answers for a past day. That is
 * rare among free sources and it is what lets a freshly-deployed instance show
 * a sentiment history it did not sit and accumulate — see `history/backfill`
 * on how far back it is worth walking.
 */

import type { ToneRow } from '$lib/domain/social';
import { cached } from '../cache';
import { upstream } from '../http';

const BASE = 'https://tradestie.com/api/v1/apps/reddit';

/** The upstream recomputes through the session; this is the same cadence as mentions. */
const TTL_MS = 15 * 60_000;
const SWR_MS = 60 * 60_000;

const SYMBOL = /^[A-Z]{1,6}(-[A-Z]{1,2})?$/;

interface Row {
	ticker?: string;
	sentiment_score?: number;
	no_of_comments?: number;
}

/** `MM-DD-YYYY`, which is the only format this endpoint accepts. */
export function tradestieDate(at: number): string {
	const d = new Date(at);
	const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
	const dd = String(d.getUTCDate()).padStart(2, '0');
	return `${mm}-${dd}-${d.getUTCFullYear()}`;
}

/**
 * Comment tone per ticker, for today or for a past day.
 *
 * A score outside -1..1 is dropped rather than clamped: the scale is the
 * source's own and a value off it means the row is not what we think it is,
 * which is a reason to discard the row rather than to reshape it into range.
 */
export async function tones(day?: number): Promise<ToneRow[]> {
	const date = day === undefined ? undefined : tradestieDate(day);
	const url = date ? `${BASE}?date=${date}` : BASE;

	return cached(`tradestie:${date ?? 'today'}`, { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const body = await upstream<Row[] | { error?: string }>(url, { source: 'tradestie/reddit' });

		// A bad date answers `{ error }` with a 200. Not an exception — an empty
		// tone set is a legitimate result and the join treats it as one.
		if (!Array.isArray(body)) return [];

		const rows: ToneRow[] = [];
		const seen = new Set<string>();

		for (const row of body) {
			const symbol = row.ticker?.trim().toUpperCase();
			if (!symbol || !SYMBOL.test(symbol) || seen.has(symbol)) continue;

			const score = row.sentiment_score;
			if (typeof score !== 'number' || !Number.isFinite(score)) continue;
			if (score < -1 || score > 1) continue;

			const comments = row.no_of_comments;
			seen.add(symbol);
			rows.push({
				symbol,
				score,
				comments: typeof comments === 'number' && Number.isFinite(comments) ? comments : 0
			});
		}

		return rows;
	});
}
