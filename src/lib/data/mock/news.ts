import type { NewsItem } from '../types';
import { DB } from './db';
import { NEWS } from './newsData';

/**
 * Names without hand-written coverage get four plausible items assembled from
 * their own fundamentals, so the story always matches the numbers on screen.
 */
function generateNews(symbol: string): NewsItem[] {
	const d = DB[symbol];
	const sector = d.sector.toLowerCase();
	const up = d.pct > 0;

	return [
		{
			tag: 'Earnings',
			src: 'Marketwire',
			time: '41m',
			move: d.pct * 0.6,
			rvol: '1.3×',
			senti: up ? 'Bullish' : 'Bearish',
			title: `${d.name} guides above consensus as ${sector} demand holds`,
			snippet: 'Management held margin guidance and pointed to an improving order book.',
			body: `${d.name} guided the coming quarter above consensus, telling analysts that demand across its ${sector} end markets held through the quarter and that the order book improved sequentially.\n\nMargin guidance was unchanged, which management attributed to pricing discipline rather than cost relief. Free cash flow conversion stayed in the range set out at the investor day.\n\nThe print lands with the stock ${up ? 'extending' : 'reversing'} recent momentum and implied volatility already elevated into the event.`
		},
		{
			tag: 'Analyst',
			src: 'Street Notes',
			time: '2h 30m',
			move: 0.5,
			rvol: '0.9×',
			senti: 'Bullish',
			title: `Target moves to $${d.ptHi} on a longer runway for the core franchise`,
			snippet:
				'Rating unchanged; the note extends the forecast horizon rather than raising near-term estimates.',
			body: `The firm lifted its target to $${d.ptHi} while leaving its rating unchanged, extending its forecast horizon rather than raising near-term estimates. The analyst argues the market is discounting a shorter runway for the core franchise than the reinvestment rate implies.\n\nRisks named in the note: customer concentration, a slower pricing environment, and the pace of the current capex cycle.`
		},
		{
			tag: 'Sector',
			src: 'Reuters',
			time: '4h 55m',
			move: -0.6,
			rvol: '1.1×',
			senti: 'Neutral',
			title: `Peer results reset expectations across ${sector}`,
			snippet: 'Two competitors guided conservatively, citing the same end-market softness.',
			body: `Two competitors guided conservatively this week, citing softness in the same end markets. The read-through for ${symbol} is mixed: it has taken share through the cycle, but the sector multiple compresses together.\n\nPositioning data show funds trimming sector exposure for a third consecutive week while holding their largest single names.`
		},
		{
			tag: 'Flow',
			src: 'Meridian Desk',
			time: '6h 20m',
			move: 0.2,
			rvol: '1.2×',
			senti: 'Neutral',
			title: `Options positioning tilts ${d.pcr > 1 ? 'defensive' : 'bullish'} with a put/call ratio of ${d.pcr.toFixed(2)}`,
			snippet: 'Open interest is concentrated in the front two expiries.',
			body: `Open interest is concentrated in the front two expiries, with a put/call ratio of ${d.pcr.toFixed(2)}. Term structure is ${d.ivr > 40 ? 'inverted, a sign the market expects the next catalyst to resolve quickly' : 'upward-sloping, consistent with no imminent catalyst'}.\n\nThe desk notes ${d.si} of float held short, which is ${parseFloat(d.si) > 3 ? 'enough to fuel a squeeze on good news' : 'unlikely to drive a squeeze on its own'}.`
		}
	];
}

const cache = new Map<string, NewsItem[]>();

export function news(symbol: string): NewsItem[] {
	const hit = cache.get(symbol);
	if (hit) return hit;
	const items = NEWS[symbol] ?? generateNews(symbol);
	cache.set(symbol, items);
	return items;
}

/** Analyst and Flow items are desk output — the design tints those chips accent. */
export function isDeskTag(tag: string): boolean {
	return tag === 'Analyst' || tag === 'Flow';
}
