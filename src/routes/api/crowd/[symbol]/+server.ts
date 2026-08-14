/**
 * `GET /api/crowd/AAPL` — retail positioning and message volume.
 *
 * A 404 here means nobody is posting about the ticker, which is an ordinary
 * state for most listings and not a fault. The panel is expected to say so
 * rather than render an empty split — see the `ApiCrowd` docblock on why a
 * missing bull/bear reading must not become 50/50.
 */

import type { ApiCrowd } from '$lib/data/api';
import { failed, notFound, ok } from '$lib/server/respond';
import { crowd } from '$lib/server/sources/stocktwits';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		const reading = await crowd(symbol);
		if (!reading) return notFound(`crowd for ${symbol}`);
		return ok(reading satisfies ApiCrowd, { maxAge: 300, swr: 900 });
	} catch (e) {
		return failed(e);
	}
};
