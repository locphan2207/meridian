/**
 * `GET /api/read/NVDA` — one symbol's read, reduced to its meter.
 *
 * What the watchlist rail draws beside each name: the eleven verdicts the band
 * would show if the name were open, and their counts. See `lib/server/read.ts`
 * for why it is composed from the terminal's own reads and computed by the
 * band's own function.
 *
 * Five minutes at the edge, the shortest cadence among its inputs — the crowd,
 * which the server holds five — so the edge never serves a verdict over a
 * reading the server considers expired. An answer with a failed read is held a
 * minute and no longer: an outage is not a name with no data. Public, because
 * nothing in it depends on who asked.
 */

import type { ApiSignalRead } from '$lib/data/api';
import { signalRead } from '$lib/server/read';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		const reading = await signalRead(symbol);
		if (!reading) return notFound(symbol);
		const ttl = reading.partial.length ? { maxAge: 60, swr: 0 } : { maxAge: 300, swr: 900 };
		return ok(reading satisfies ApiSignalRead, ttl);
	} catch (e) {
		return failed(e);
	}
};
