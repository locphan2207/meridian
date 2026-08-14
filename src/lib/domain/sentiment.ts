import type { ApiCrowd, ApiFearGreed, ApiTargets } from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { clamp, NONE, numOr, pctOr, volPct } from './format';

/**
 * The Sentiment tab: coverage, targets, the crowd, positioning and the tape.
 *
 * Every figure here was simulated, and the previous version of this file
 * documented that as permanent: price targets needed a premium endpoint, crowd
 * sentiment needed another, and put/call needed an options chain the vendor did
 * not carry at any price. All three are now read from sources that charge
 * nothing — Nasdaq publishes targets and short interest, Cboe publishes the
 * chain, CNN publishes fear & greed, and Stocktwits publishes the crowd.
 *
 * ## Two corrections that are more than plumbing
 *
 * **Fear & greed is a property of the market, not of a symbol.** The old code
 * gave every ticker its own score out of the fixture. CNN publishes a single
 * composite for the whole tape, so this now takes one reading and the UI labels
 * it as a market-wide number. The per-symbol version was never a real quantity.
 *
 * **The crowd is a sample, and the sample size is part of the reading.** It is
 * the bull/bear split of the subset of recent messages whose authors tagged one
 * — roughly a third of them. So `crowdTagged` and `crowdSampled` travel with the
 * percentages: 90% bullish over nine tagged messages and over nine hundred are
 * different claims, and a panel showing only the percentage conflates them.
 * When nothing is tagged there is no split, and these are `undefined` rather
 * than 50/50, which would read as genuine ambivalence.
 *
 * Everything optional is optional because a real upstream may have no answer —
 * an ETF has no analyst coverage, most listings have no options.
 */
export interface Sentiment {
	/* ---- Analyst coverage ---- */
	consensus?: string;
	/** 1–5, from the buy/hold/sell distribution. */
	score?: number;
	ratingCount?: number;
	buy?: number;
	hold?: number;
	sell?: number;
	/** Percentage widths for the ratings distribution bar. */
	buyPct: number;
	holdPct: number;
	sellPct: number;

	/* ---- The 12-month target ---- */
	ptLo?: number;
	ptAvg?: number;
	ptHi?: number;
	upside?: number;
	/** Positions along the target scale, in percent. Absent without a range. */
	nowPct?: number;
	avgPct?: number;

	/* ---- The tape ---- */
	fg?: number;
	fgLabel: string;
	fgTone: 'up' | 'accent' | 'neutral' | 'down';
	/** When CNN last recomputed the index. It is a daily figure. */
	fgAt?: number;

	/* ---- The crowd ---- */
	bull?: number;
	bear?: number;
	crowdTagged?: number;
	crowdSampled?: number;
	watchers?: number;
	/** Hourly buzz bars normalised to the peak. Hours, not days — see below. */
	buzz: { height: number; recent: boolean }[];
	buzzDelta?: string;
	/** The window the buzz series actually covers, e.g. "last 9h". */
	buzzWindow?: string;

	/* ---- Positioning ---- */
	pcr?: number;
	pcrNote?: string;
	shortInterest?: string;
	shortNote?: string;
	shortAsOf?: string;
	iv30?: string;
	ivRank?: number;
}

export interface SentimentInput {
	view: SymbolView | undefined;
	crowd: ApiCrowd | undefined;
	fearGreed: ApiFearGreed | undefined;
}

export function sentiment(input: SentimentInput): Sentiment {
	const { view, crowd, fearGreed } = input;
	const c = view?.company;

	const coverage = coverageOf(c?.targets);
	const target = targetOf(c?.targets, view?.px);
	const tape = fearGreedOf(fearGreed);
	const positioning = positioningOf(view);

	return {
		...coverage,
		...target,
		...tape,
		...positioning,
		...crowdOf(crowd)
	};
}

/* ---- Analyst coverage --------------------------------------------------- */

function coverageOf(targets: ApiTargets | undefined) {
	const buy = targets?.buy;
	const hold = targets?.hold;
	const sell = targets?.sell;
	const total = (buy ?? 0) + (hold ?? 0) + (sell ?? 0);

	if (!targets || !total) {
		return {
			consensus: undefined,
			score: undefined,
			ratingCount: targets?.analystCount,
			buy,
			hold,
			sell,
			buyPct: 0,
			holdPct: 0,
			sellPct: 0
		};
	}

	// A 1–5 score from the three published buckets. The upstream collapses
	// strong-buy into buy before we see it, so the extremes are 5 and 1 rather
	// than a finer scale — stated because the number looks like it has more
	// resolution than it does.
	const score = (5 * (buy ?? 0) + 3 * (hold ?? 0) + 1 * (sell ?? 0)) / total;

	return {
		// The upstream publishes its own consensus word; prefer it over deriving
		// one, so the tab agrees with the source rather than with our thresholds.
		consensus: targets.consensus ?? derivedConsensus(score),
		score,
		ratingCount: targets.analystCount || total,
		buy,
		hold,
		sell,
		buyPct: ((buy ?? 0) / total) * 100,
		holdPct: ((hold ?? 0) / total) * 100,
		sellPct: ((sell ?? 0) / total) * 100
	};
}

function derivedConsensus(score: number): string {
	if (score >= 4.3) return 'Strong buy';
	if (score >= 3.6) return 'Buy';
	if (score >= 2.6) return 'Hold';
	return 'Reduce';
}

/* ---- The 12-month target ------------------------------------------------ */

function targetOf(targets: ApiTargets | undefined, px: number | undefined) {
	const lo = targets?.low;
	const avg = targets?.mean;
	const hi = targets?.high;

	// Upside compares a published target to the *traded* price. Both halves have
	// to be present; the old version compared a simulated target to a live price
	// and reported the difference as though it meant something.
	const upside = avg !== undefined && px ? (avg / px - 1) * 100 : undefined;

	const span = lo !== undefined && hi !== undefined ? hi - lo : undefined;
	const position = (value: number | undefined) =>
		span && span > 0 && value !== undefined && lo !== undefined
			? clamp(((value - lo) / span) * 100, 2, 98)
			: undefined;

	return {
		ptLo: lo,
		ptAvg: avg,
		ptHi: hi,
		upside,
		nowPct: position(px),
		avgPct: position(avg)
	};
}

/* ---- The tape ----------------------------------------------------------- */

function fearGreedOf(fearGreed: ApiFearGreed | undefined) {
	const score = fearGreed?.score;

	if (score === undefined) {
		return {
			fg: undefined,
			// The dial still has to render something; "unknown" is the honest
			// label and the neutral tone is the one that asserts least.
			fgLabel: NONE,
			fgTone: 'neutral' as const,
			fgAt: undefined
		};
	}

	return {
		fg: score,
		// CNN publishes its own rating word alongside the score. Using it keeps
		// the label and the number from disagreeing at a threshold.
		fgLabel: fearGreed?.rating ? titleCase(fearGreed.rating) : derivedFgLabel(score),
		fgTone: score >= 70 ? ('up' as const) : score >= 55 ? ('accent' as const) : score >= 40 ? ('neutral' as const) : ('down' as const),
		fgAt: fearGreed?.at
	};
}

function derivedFgLabel(score: number): string {
	if (score >= 75) return 'Extreme greed';
	if (score >= 60) return 'Greed';
	if (score >= 45) return 'Neutral';
	if (score >= 30) return 'Fear';
	return 'Extreme fear';
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* ---- The crowd ---------------------------------------------------------- */

function crowdOf(crowd: ApiCrowd | undefined) {
	if (!crowd) {
		return {
			bull: undefined,
			bear: undefined,
			crowdTagged: undefined,
			crowdSampled: undefined,
			watchers: undefined,
			buzz: [],
			buzzDelta: undefined,
			buzzWindow: undefined
		};
	}

	// Normalised to the peak of its own series, which is all these bars have ever
	// meant — they are a shape, not a scale.
	const peak = crowd.buzz.reduce((max, b) => Math.max(max, b.count), 0);
	const recentFrom = Math.max(0, crowd.buzz.length - 2);

	return {
		bull: crowd.bullish,
		bear: crowd.bearish,
		crowdTagged: crowd.tagged,
		crowdSampled: crowd.messages,
		watchers: crowd.watchers,
		buzz: crowd.buzz.map((b, i) => ({
			height: peak ? Math.round((b.count / peak) * 100) : 0,
			recent: i >= recentFrom
		})),
		buzzDelta: crowd.buzzDelta === undefined ? undefined : pctOr(crowd.buzzDelta, 0),
		// The window is stated rather than assumed. The panel was designed around
		// fourteen days; the source pages thirty messages at a time, so an active
		// name burns through that in hours and days of history would cost hundreds
		// of requests. Saying "last 9h" is accurate; drawing 14 bars captioned as
		// days would not be.
		buzzWindow: crowd.spanHours === undefined ? undefined : `last ${Math.round(crowd.spanHours)}h`
	};
}

/* ---- Positioning -------------------------------------------------------- */

function positioningOf(view: SymbolView | undefined) {
	const c = view?.company;
	const pcr = c?.positioning?.putCallOI;
	const si = c?.shortInterest;
	const shortPct = si?.percentOfShares;

	return {
		pcr,
		pcrNote:
			pcr === undefined
				? undefined
				: pcr > 1
					? 'Hedging heavy'
					: pcr < 0.75
						? 'Call-skewed'
						: 'Balanced',
		shortInterest: shortPct === undefined ? undefined : `${shortPct.toFixed(2)}%`,
		shortNote:
			shortPct === undefined
				? undefined
				: shortPct > 3
					? 'Squeeze risk'
					: 'Low float pressure',
		// Real provenance: these reports are fortnightly, so the figure is
		// legitimately weeks old rather than wrong.
		shortAsOf: si?.settlementDate,
		iv30: c?.volatility?.iv30 === undefined ? undefined : volPct(c.volatility.iv30),
		ivRank: c?.volatility?.rankVsRealised
	};
}

/** The right rail's compact six-row summary. */
export function sentimentRows(s: Sentiment): { k: string; v: string; note?: string }[] {
	return [
		{ k: 'Analyst consensus', v: s.consensus ?? NONE, note: s.ratingCount ? `${s.ratingCount} firms` : undefined },
		{ k: 'Fear / greed', v: s.fg === undefined ? NONE : s.fg.toFixed(0), note: 'market-wide' },
		{
			k: 'Retail crowd',
			v: s.bull === undefined ? NONE : `${s.bull.toFixed(0)}% bull`,
			note: s.crowdTagged ? `${s.crowdTagged} tagged` : undefined
		},
		{ k: 'Put / call', v: numOr(s.pcr), note: s.pcrNote },
		{ k: 'Short interest', v: s.shortInterest ?? NONE, note: s.shortNote },
		{ k: 'Implied vol', v: s.iv30 ?? NONE, note: s.ivRank === undefined ? undefined : `${s.ivRank.toFixed(0)}% vs realised` }
	];
}
