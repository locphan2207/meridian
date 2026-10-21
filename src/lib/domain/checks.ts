import type { ApiBar, ApiCrowd, ApiPositioning, ApiTargets, ApiVolatility } from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { NONE, num, pct } from './format';
import { macd as computeMacd, rsi as computeRsi } from './indicators';
import { coverageFacts, firmCount, putCallBand } from './sentiment';
import { sma } from './stats';

/**
 * The seven checks.
 *
 * This is the heart of the product: each reduces one part of the picture to
 * bullish / bearish / neutral, and The read is assembled from nothing but their
 * verdicts. Adding an eighth changes the sentence, the conviction meter and the
 * signal board at once — which is the point.
 *
 * ## What these were
 *
 * All seven were simulated, and three of them egregiously so. `series.ts`
 * generated a **seeded random walk**, rescaled so its final close matched a
 * hand-written price; `chart.ts` computed RSI and MACD from that walk; and
 * checks 1–3 turned those into verdicts. The read then turned the verdicts into
 * a confident English sentence. The terminal's signature feature was stating
 * opinions derived from a pseudo-random number generator.
 *
 * The other four were flat lookups into the same fixture, and check 7 was the
 * day's move multiplied by 1.4 under a caption reading "vs S&P 500 over 5
 * sessions" — a comparison that was never computed against anything.
 *
 * The old code also read `DB[symbol]` directly rather than through the price
 * accessor, so every check ran against a stale fixture price even when the
 * header beside it was live.
 *
 * ## ABSENT is a first-class verdict
 *
 * Every input here is optional, because the upstreams genuinely disagree about
 * what they carry: an ETF has no analyst coverage, most listings have no options
 * chain, a recent listing has too little history for a moving average, and
 * plenty of names have nobody posting about them. A check with no input is not
 * neutral — neutral is a reading, and this is the absence of one. It must not be
 * counted as evidence in either direction, which is what `ABSENT` exists for and
 * what `theRead.ts` divides by.
 */

export type CheckVerdict = 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'ABSENT';

export interface Check {
	name: string;
	verdict: CheckVerdict;
	/** One-line explanation shown under the name. */
	detail: string;
	/** The number the check is reading. */
	value: string;
}

export interface CheckInput {
	view: SymbolView | undefined;
	/** Daily bars. Never the toolbar's range — see the RSI check below. */
	daily: ApiBar[] | undefined;
	positioning: ApiPositioning | undefined;
	volatility: ApiVolatility | undefined;
	targets: ApiTargets | undefined;
	crowd: ApiCrowd | undefined;
}

/** The shape every check falls back to. Same name, no reading. */
const absent = (name: string, detail = 'No data for this name'): Check => ({
	name,
	verdict: 'ABSENT',
	detail,
	value: NONE
});

export function checksFor(input: CheckInput): Check[] {
	const closes = input.daily?.map((b) => b.close) ?? [];

	return [
		trend(closes),
		momentum(closes),
		macdCheck(closes),
		consensus(input.targets),
		positioningCheck(input.positioning, input.volatility),
		retail(input.crowd),
		relativeStrength(input.view)
	];
}

/**
 * Trend — the last close against its 20-day mean.
 *
 * The old version keyed this off the MACD histogram, so "Trend · MA20" and
 * "MACD 12/26/9" were the same number wearing two labels and always agreed. Two
 * checks that cannot disagree are one check counted twice, which inflated
 * conviction by a seventh whenever the trend was clear.
 */
function trend(closes: number[]): Check {
	const name = 'Trend · MA20';
	const mean = sma(closes, 20);
	const last = closes[closes.length - 1];
	if (mean === undefined || last === undefined) {
		return absent(name, 'Not enough history for a 20-day mean');
	}

	const above = last >= mean;
	return {
		name,
		verdict: above ? 'BULLISH' : 'BEARISH',
		detail: above ? 'Price above the 20-day mean' : 'Price below the 20-day mean',
		value: num(mean)
	};
}

/**
 * Momentum — RSI 14 over **daily** closes.
 *
 * Daily is load-bearing. The old code computed this over whatever the toolbar
 * was showing, so selecting the `1D` range produced a fourteen-*bar* RSI on
 * five-minute candles and kept the label "RSI 14". That is a different statistic
 * under the same name, and it changed as the user clicked around.
 */
function momentum(closes: number[]): Check {
	const name = 'Momentum · RSI 14';
	const series = closes.length ? computeRsi(closes, 14) : [];
	const value = series[series.length - 1];
	if (value === undefined || !Number.isFinite(value)) {
		return absent(name, 'Not enough history to seed an RSI');
	}

	return {
		name,
		verdict: value > 70 ? 'BEARISH' : value < 35 ? 'BULLISH' : 'NEUTRAL',
		detail:
			value > 70 ? 'Overbought territory' : value < 35 ? 'Oversold territory' : 'Mid-range, no signal',
		value: value.toFixed(1)
	};
}

/** MACD — the histogram's sign, over daily closes. */
function macdCheck(closes: number[]): Check {
	const name = 'MACD 12/26/9';
	// The slow EMA needs 26 periods before the line means anything; the signal
	// needs 9 more on top of that.
	if (closes.length < 35) return absent(name, 'Not enough history for a 12/26/9 MACD');

	const { histogram } = computeMacd(closes);
	const value = histogram[histogram.length - 1];
	if (value === undefined || !Number.isFinite(value)) return absent(name);

	return {
		name,
		verdict: value >= 0 ? 'BULLISH' : 'BEARISH',
		detail: value >= 0 ? 'Histogram above the signal' : 'Histogram below the signal',
		value: value.toFixed(2)
	};
}

/**
 * Analyst consensus — the published word, the firm count and the mean target.
 *
 * The counts could already be real here. What could not was the target in the
 * detail line, which came from the fixture on every tier; it is published now.
 */
function consensus(targets: ApiTargets | undefined): Check {
	const name = 'Analyst consensus';
	// The same rule the Coverage panel reads — see `coverageFacts`.
	const { firms, word } = coverageFacts(targets);
	if (!firms) return absent(name, 'No analyst coverage');

	const target = targets?.mean === undefined ? NONE : num(targets.mean, 0);
	const detail = `${firmCount(firms)} · target ${target}`;

	// Covered but no published word: there is no consensus to read, and the
	// buckets are not turned into one by a threshold of ours.
	if (!word) return absent(name, `No published consensus · ${detail}`);

	const lower = word.toLowerCase();
	const verdict: CheckVerdict = lower.includes('buy')
		? 'BULLISH'
		: lower.includes('sell')
			? 'BEARISH'
			: 'NEUTRAL';

	return { name, verdict, detail, value: word };
}

/**
 * Options positioning — the put/call ratio and where implied vol sits.
 *
 * `rankVsRealised` is deliberately not called "IV rank". A paid terminal ranks
 * implied vol against its own history, and no free source carries an implied-vol
 * time series; this ranks it against a year of *realised* vol, which is a real
 * and comparable quantity and a different one. The label says so rather than
 * borrowing the other name. See `ApiVolatility` in `api.ts`.
 */
function positioningCheck(
	positioning: ApiPositioning | undefined,
	volatility: ApiVolatility | undefined
): Check {
	const name = 'Options positioning';
	const ratio = positioning?.putCallOI;
	if (ratio === undefined) return absent(name, 'No listed options');

	const rank = volatility?.rankVsRealised;
	const rankNote = rank === undefined ? '' : ` · IV ${rank.toFixed(0)}% vs realised`;

	// The bands every printed put/call note uses — see `putCallBand`.
	const band = putCallBand(ratio);

	return {
		name,
		verdict: band === 'put' ? 'BEARISH' : band === 'call' ? 'BULLISH' : 'NEUTRAL',
		detail: `Put/call ${ratio.toFixed(2)} on open interest${rankNote}`,
		value: ratio.toFixed(2)
	};
}

/**
 * Retail sentiment — the bull/bear split of tagged messages.
 *
 * Two things this must not do, both of which the previous version did. It must
 * not report a split when nothing is tagged: `bullish` is optional precisely
 * because a name with no tagged messages has no split, and 50/50 would read as
 * genuine ambivalence. And it must say what the split is *of* — a 90% bullish
 * reading over nine messages and over nine hundred are different claims.
 */
function retail(crowd: ApiCrowd | undefined): Check {
	const name = 'Retail sentiment';
	if (!crowd) return absent(name, 'Nobody posting about this name');
	if (crowd.bullish === undefined || !crowd.tagged) {
		return absent(name, `${crowd.messages} messages, none tagged`);
	}

	const bull = crowd.bullish;
	return {
		name,
		verdict: bull > 60 ? 'BULLISH' : bull < 45 ? 'BEARISH' : 'NEUTRAL',
		detail: `${bull.toFixed(0)}% bullish of ${crowd.tagged} tagged · ${crowd.messages} sampled`,
		value: `${bull.toFixed(0)}%`
	};
}

/**
 * Relative strength — the 5-session return minus the benchmark's.
 *
 * Computed on the server over the sessions the two series actually share, which
 * is why it is a field rather than a calculation here. The old version was the
 * day's move times 1.4 under a caption claiming a five-session comparison
 * against the S&P; nothing was ever compared.
 */
function relativeStrength(view: SymbolView | undefined): Check {
	const name = 'Relative strength';
	const excess = view?.company?.returns?.relative5d;
	if (excess === undefined) return absent(name, 'Not enough shared history');

	return {
		name,
		verdict: excess > 1 ? 'BULLISH' : excess < -1 ? 'BEARISH' : 'NEUTRAL',
		detail: 'vs S&P 500 over 5 sessions',
		value: pct(excess)
	};
}
