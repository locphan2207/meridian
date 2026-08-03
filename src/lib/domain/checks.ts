import { DB } from '$lib/data/mock/db';
import { chart } from './chart';
import { pct, num } from './format';
import { sentiment } from './sentiment';
import type { Range } from './series';
import type { Verdict } from './screenerQuery';

/**
 * The seven checks.
 *
 * This is the heart of the product: every one of them reduces some part of the
 * picture to bullish / bearish / neutral, and The read is assembled from
 * nothing but their verdicts. Adding an eighth check changes the sentence, the
 * conviction meter and the signal board at once — which is the point.
 */
export interface Check {
	name: string;
	verdict: Verdict;
	/** One-line explanation shown under the name. */
	detail: string;
	/** The number the check is reading. */
	value: string;
}

export function checks(symbol: string, range: Range): Check[] {
	const d = DB[symbol];
	const c = chart(symbol, range);
	const s = sentiment(symbol);
	const rsi = c.rsiNow ?? 50;
	const macd = c.macdNow;

	return [
		{
			name: 'Trend · MA20',
			verdict: macd >= 0 ? 'BULLISH' : 'BEARISH',
			detail: macd >= 0 ? 'Price above the 20-period mean' : 'Price below the 20-period mean',
			value: c.c
		},
		{
			name: 'Momentum · RSI 14',
			verdict: rsi > 70 ? 'BEARISH' : rsi < 35 ? 'BULLISH' : 'NEUTRAL',
			detail:
				rsi > 70 ? 'Overbought territory' : rsi < 35 ? 'Oversold territory' : 'Mid-range, no signal',
			value: rsi.toFixed(1)
		},
		{
			name: 'MACD 12/26/9',
			verdict: macd >= 0 ? 'BULLISH' : 'BEARISH',
			detail: macd >= 0 ? 'Histogram above the signal' : 'Histogram below the signal',
			value: macd.toFixed(2)
		},
		{
			name: 'Analyst consensus',
			verdict:
				s.consensus === 'Strong buy' || s.consensus === 'Buy'
					? 'BULLISH'
					: s.consensus === 'Hold'
						? 'NEUTRAL'
						: 'BEARISH',
			detail: `${s.ratingCount} firms · target ${num(s.ptAvg, 0)}`,
			value: `${s.score.toFixed(2)}/5`
		},
		{
			name: 'Options positioning',
			verdict: d.pcr > 1 ? 'BEARISH' : d.pcr < 0.75 ? 'BULLISH' : 'NEUTRAL',
			detail: `Put/call ${d.pcr.toFixed(2)} · IVR ${d.ivr}%`,
			value: `${d.si} short`
		},
		{
			name: 'Retail sentiment',
			verdict: d.bull > 60 ? 'BULLISH' : d.bull < 45 ? 'BEARISH' : 'NEUTRAL',
			detail: `${d.bull}% bullish across ${s.votes} votes`,
			value: `${s.buzzDelta} buzz`
		},
		{
			name: 'Relative strength',
			verdict: d.pct > 1 ? 'BULLISH' : d.pct < -1 ? 'BEARISH' : 'NEUTRAL',
			detail: 'vs S&P 500 over 5 sessions',
			value: pct(d.pct * 1.4)
		}
	];
}
