/**
 * CNN — the Fear & Greed index.
 *
 * `production.dataviz.cnn.io` is the feed behind CNN's own Fear & Greed page.
 * The index is a composite of seven market-wide inputs (momentum, breadth, put/
 * call, volatility, safe-haven demand, junk-bond spreads, market strength),
 * which is worth stating because it settles a question the old simulated
 * version left open: **Fear & Greed is a property of the market, not of a
 * symbol.** The per-symbol values this replaces were never a real quantity.
 *
 * The endpoint answers 418 unless the `Referer` names a CNN page: `edition` and
 * `www.cnn.com` both pass, while none at all or anyone else's fails. `Origin`
 * makes no difference either way. A browser only ever sends a page on its own
 * origin as `Referer`, or nothing, so this is server-only in a stricter sense
 * than the CORS problem alone — a browser could not call it even with
 * permissive headers.
 */

import { cached } from '../cache';
import { upstream } from '../http';

const URL = 'https://production.dataviz.cnn.io/index/fearandgreed/graphdata';

/** Recomputed once a day at the close; polling it faster is wasted. */
const TTL_MS = 30 * 60_000;
const SWR_MS = 4 * 60 * 60_000;

interface Body {
	fear_and_greed?: {
		score?: number;
		rating?: string;
		timestamp?: string;
		previous_close?: number;
		previous_1_week?: number;
		previous_1_month?: number;
		previous_1_year?: number;
	};
}

export interface FearGreed {
	/** 0–100. Below 50 is fear, above is greed. */
	score: number;
	/** CNN's own words: "extreme fear" … "extreme greed". */
	rating: string;
	at: number;
	previousClose?: number;
	weekAgo?: number;
	monthAgo?: number;
	yearAgo?: number;
}

export async function fearGreed(): Promise<FearGreed | null> {
	return cached('cnn:feargreed', { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const body = await upstream<Body>(URL, {
			source: 'cnn/feargreed',
			// Required. Without a Referer the endpoint answers 418.
			headers: { Referer: 'https://edition.cnn.com/' }
		});

		const d = body?.fear_and_greed;
		if (!d || typeof d.score !== 'number') return null;

		const at = Date.parse(d.timestamp ?? '');

		return {
			score: Math.round(d.score * 10) / 10,
			rating: (d.rating ?? '').trim(),
			at: Number.isFinite(at) ? at : Date.now(),
			previousClose: d.previous_close,
			weekAgo: d.previous_1_week,
			monthAgo: d.previous_1_month,
			yearAgo: d.previous_1_year
		} satisfies FearGreed;
	});
}
