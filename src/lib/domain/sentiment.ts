import type {
	ApiCrowd,
	ApiFearGreed,
	ApiSocialOrigin,
	ApiSymbolSocial,
	ApiTargets
} from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { clamp, duration, monthDay, NONE, numOr, pctOr, shares, volPct } from './format';

/**
 * The evidence under the Signals tab's board: coverage, targets, the crowd,
 * positioning and the tape. Named for the data, not for a tab — Sentiment was
 * a tab of its own before it was merged into Signals.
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
	/** A target was published but is not shown (`ApiTargets.withheld`): a dash, not "no target". */
	ptWithheld: boolean;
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

	/* ---- Reddit chatter ---- */
	reddit: RedditChatter;

	/* ---- Positioning ---- */
	pcr?: number;
	pcrNote?: string;
	/** The shares short, `164.1M`: finviz's. */
	shortShares?: string;
	/** finviz's Short Float, `17.26% of float`, when its page printed one. */
	shortFloat?: string;
	/** `6.5 days to cover`: finviz's Short Ratio, when it printed one. */
	shortCover?: string;
	/**
	 * FINRA's settlement date, `YYYY-MM-DD` — Nasdaq's, present only when its
	 * report is the one finviz printed (`domain/finvizShort.ts` `sameReport`).
	 */
	shortSettled?: string;
	/** Where and when the figures were read: `finviz, Nov 06`. */
	shortFrom?: string;
	iv30?: string;
	ivRank?: number;
}

export interface SentimentInput {
	view: SymbolView | undefined;
	crowd: ApiCrowd | undefined;
	fearGreed: ApiFearGreed | undefined;
	social: ApiSymbolSocial | undefined;
}

/**
 * Reddit chatter, shaped for the panel.
 *
 * Nested rather than flattened into `Sentiment` with a prefix, which is what
 * the neighbouring groups do — eight `reddit*` fields would be noise where one
 * cohesive object reads as the single thing it is.
 *
 * The field that carries the most weight here is `note`. An empty series has
 * three completely different causes — this build keeps no history, collection
 * has only just started, or hours are genuinely missing — and a chart that
 * rendered all three as flat would be lying about two of them. See
 * `historyNote` below.
 */
export interface RedditChatter {
	/** Mentions in the latest hour. Absent when the name is not in the snapshot. */
	mentions?: number;
	/** 1-based position across every name mentioned this hour. */
	rank?: number;
	/**
	 * The latest hour against the mean of the prior ones, formatted with a sign.
	 *
	 * Deliberately carries no tone. `--up` and `--down` are reserved for price
	 * moves, and colouring a *mention* delta green would say "more chatter is
	 * bullish" — the exact conflation `ApiSocialRow` warns about, since a name
	 * at the top of this list is being talked about rather than liked. The sign
	 * in the text carries the direction; the colour stays out of it.
	 */
	delta?: string;
	/**
	 * Comment tone, -1..1, and its word.
	 *
	 * Absent for most names, and absent must never render as a centred needle:
	 * on this scale 0 is a *reading* of "balanced", not the lack of one.
	 */
	score?: number;
	scoreLabel?: string;
	/** How many comments the tone was read from — what the score is *of*. */
	comments?: number;
	/** The series as bars normalised to its own peak. A shape, not a scale. */
	bars: { height: number; recent: boolean }[];
	/** The window the series actually covers, e.g. "last 38h". */
	window?: string;
	/** One sentence about the history, or absent when there is nothing to say. */
	note?: string;
	/** Whether this deployment collects history at all. */
	durable: boolean;
	origin?: ApiSocialOrigin;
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
		...crowdOf(crowd),
		reddit: redditOf(input.social)
	};
}

/* ---- Analyst coverage --------------------------------------------------- */

/**
 * How many firms cover a name, and the consensus word the source published.
 *
 * The one rule for both, read by the board's Analyst consensus check and by the
 * Coverage panel, so the two cannot disagree about whether a name is covered or
 * what it is rated. They used to: the check read `analystCount` alone, which
 * Nasdaq answers with 0 for some names ("Based on 0 analysts") while publishing
 * a Buy over twenty-six bucketed ratings — so the board said "No analyst
 * coverage" beside a panel reading "Buy · 26 firms".
 *
 * `firms` falls back to the bucket total for that reason. `word` falls back to
 * nothing. It used to fall back to a word derived from our own thresholds over
 * the buckets, which could say "Strong buy" — a bucket the upstream folds into
 * buy before we see it, so a claim the source cannot express. With no published
 * word there is no consensus, and the panel says so.
 */
export interface CoverageFacts {
	firms: number;
	word?: string;
}

export function coverageFacts(targets: ApiTargets | undefined): CoverageFacts {
	const total = (targets?.buy ?? 0) + (targets?.hold ?? 0) + (targets?.sell ?? 0);
	const firms = targets?.analystCount || total;
	// A word with nobody counted behind it is not coverage, and printing it in
	// the rail beside "No analyst coverage" on the tab would be two answers.
	return { firms, word: (firms && targets?.consensus) || undefined };
}

/** `1 firm`, `26 firms`. */
export const firmCount = (n: number) => `${n} firm${n === 1 ? '' : 's'}`;

function coverageOf(targets: ApiTargets | undefined) {
	const buy = targets?.buy;
	const hold = targets?.hold;
	const sell = targets?.sell;
	const total = (buy ?? 0) + (hold ?? 0) + (sell ?? 0);
	const { firms, word } = coverageFacts(targets);

	if (!targets || !total) {
		return {
			consensus: word,
			score: undefined,
			ratingCount: firms || undefined,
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
		consensus: word,
		score,
		ratingCount: firms,
		buy,
		hold,
		sell,
		buyPct: ((buy ?? 0) / total) * 100,
		holdPct: ((hold ?? 0) / total) * 100,
		sellPct: ((sell ?? 0) / total) * 100
	};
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
		ptWithheld: targets?.withheld === true && avg === undefined,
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
		buzzWindow: crowd.spanHours === undefined ? undefined : `last ${duration(crowd.spanHours)}`
	};
}

/* ---- Reddit chatter ----------------------------------------------------- */

/** The number of trailing hours the panel draws. Matches the crowd's bar count. */
const REDDIT_BARS = 14;

function redditOf(social: ApiSymbolSocial | undefined): RedditChatter {
	if (!social) {
		return { bars: [], durable: false };
	}

	const series = social.series.slice(-REDDIT_BARS);

	// Normalised to its own peak, which is all these bars have ever meant. The
	// crowd's buzz bars work the same way and for the same reason.
	const peak = series.reduce((max, p) => Math.max(max, p.mentions), 0);
	const recentFrom = Math.max(0, series.length - 2);

	const spanHours = series.length >= 2 ? (series[series.length - 1].at - series[0].at) / 3_600_000 : undefined;

	return {
		mentions: social.mentions,
		rank: social.rank,
		delta: social.delta === undefined ? undefined : pctOr(social.delta, 0),
		// Tests the type, not truthiness: 0 is a real reading of "balanced".
		score: social.score,
		scoreLabel: social.score === undefined ? undefined : toneLabel(social.score),
		comments: social.comments,
		bars: series.map((p, i) => ({
			height: peak ? Math.round((p.mentions / peak) * 100) : 0,
			recent: i >= recentFrom
		})),
		window: spanHours === undefined ? undefined : `last ${duration(spanHours)}`,
		note: historyNote(social),
		durable: social.durable,
		origin: social.origin
	};
}

/**
 * The one sentence that explains an empty or holed series.
 *
 * Four states, and conflating any two of them would misrepresent the data:
 *
 * - **Not durable** — this deployment has no database, so there will never be a
 *   series. Saying "no history yet" would imply one is coming.
 * - **Nothing collected** — durable, but this name has never cleared the
 *   tracking floor. Quiet, not unmonitored.
 * - **Just started** — one hour is not a trend, and drawing a single bar as
 *   though it were one invites reading a slope that does not exist.
 * - **Gaps** — hours we did not collect, which is not the same as hours with no
 *   posts. Reported rather than drawn as zeros.
 *
 * And one that is not about collection at all: **withheld** — the history
 * exists and this reader's plan does not carry it. The server's own sentence,
 * verbatim, so the panel and the paywall cannot word it differently. It yields
 * to "not durable", because a deployment that keeps no history has none to sell.
 */
function historyNote(social: ApiSymbolSocial): string | undefined {
	if (!social.durable) return 'This deployment keeps no chatter history.';
	if (social.withheld) return social.withheld;
	if (!social.series.length) return 'No history collected for this name yet.';
	if (social.series.length < 2) return 'History starts here — one hour collected so far.';
	if (social.gaps > 0) return `${social.gaps} hour${social.gaps === 1 ? '' : 's'} in this window were not collected.`;
	return undefined;
}

/**
 * A word for the tone score.
 *
 * The thresholds are wider than they look precise: the underlying score is a
 * text-derived figure over a handful of comments, so "slightly bullish" at 0.16
 * and "neutral" at 0.14 is a distinction the source cannot really support. The
 * band around zero is deliberately broad for that reason.
 */
function toneLabel(score: number): string {
	if (score >= 0.35) return 'Bullish';
	if (score >= 0.15) return 'Leaning bullish';
	if (score > -0.15) return 'Balanced';
	if (score > -0.35) return 'Leaning bearish';
	return 'Bearish';
}

/* ---- Positioning -------------------------------------------------------- */

/**
 * Which band a put/call ratio falls in: the one rule behind the board's Options
 * positioning check and every word printed under a ratio.
 *
 * Judged on the figure as printed, to two decimals. Banding the raw ratio let
 * LIN's 0.749 print as "0.75 · Call-skewed", a note that disagrees with the
 * number above it; the bands are drawn on what the reader can see.
 */
export type PutCallBand = 'call' | 'balanced' | 'put';

export function putCallBand(ratio: number | undefined): PutCallBand | undefined {
	if (ratio === undefined || !Number.isFinite(ratio)) return undefined;
	const shown = Math.round(ratio * 100) / 100;
	if (shown > 1) return 'put';
	if (shown < 0.75) return 'call';
	return 'balanced';
}

const PUT_CALL_WORD: Record<PutCallBand, string> = {
	call: 'Call-skewed',
	balanced: 'Balanced',
	put: 'Hedging heavy'
};

/**
 * The word under a put/call ratio, wherever one is printed.
 *
 * One function because the Signals tab and the chain's strip used to band the
 * same kind of ratio differently — three bands here, two there — so 0.82 read
 * "Balanced" on one tab and "Call-skewed" on the other. No ratio, no word: a
 * note under an em dash is a reading of nothing.
 */
export function putCallNote(ratio: number | undefined): string | undefined {
	const band = putCallBand(ratio);
	return band && PUT_CALL_WORD[band];
}

function positioningOf(view: SymbolView | undefined) {
	const c = view?.company;
	const pcr = c?.positioning?.putCallOI;
	const si = c?.shortInterest;

	return {
		pcr,
		pcrNote: putCallNote(pcr),
		shortShares: si ? shares(si.shares) : undefined,
		shortFloat: si?.percentOfFloat === undefined ? undefined : `${si.percentOfFloat.toFixed(2)}% of float`,
		shortCover: si?.daysToCover === undefined ? undefined : `${si.daysToCover.toFixed(1)} days to cover`,
		// Real provenance: FINRA settles short interest twice a month and
		// publishes it about eight business days later, so the figure is
		// legitimately weeks old rather than wrong.
		shortSettled: si?.settlementDate,
		shortFrom: si ? shortSource(si) : undefined,
		iv30: c?.volatility?.iv30 === undefined ? undefined : volPct(c.volatility.iv30),
		ivRank: c?.volatility?.rankVsRealised
	};
}

/** Who the short interest is from and the day it was read: `finviz, Nov 06`. */
export function shortSource(si: { source: string; asOf: string }): string {
	return `${si.source}, ${monthDay(si.asOf)}`;
}

/**
 * The tile's note: days to cover when finviz printed them, the settlement
 * date when Nasdaq's report is the same one, then the source and its day —
 * `6.5 days to cover · settled Oct 15 · finviz, Nov 06`. Nothing without a
 * short interest.
 */
export function shortNote(s: Sentiment): string | undefined {
	if (!s.shortFrom) return undefined;
	return [s.shortCover, s.shortSettled && `settled ${monthDay(s.shortSettled)}`, s.shortFrom]
		.filter(Boolean)
		.join(' · ');
}

/** The right rail's compact six-row summary. */
export function sentimentRows(s: Sentiment): { k: string; v: string; note?: string }[] {
	return [
		{ k: 'Analyst consensus', v: s.consensus ?? NONE, note: s.ratingCount ? firmCount(s.ratingCount) : undefined },
		{ k: 'Fear / greed', v: s.fg === undefined ? NONE : s.fg.toFixed(0), note: 'market-wide' },
		{
			k: 'Retail crowd',
			v: s.bull === undefined ? NONE : `${s.bull.toFixed(0)}% bull`,
			note: s.crowdTagged ? `${s.crowdTagged} tagged` : undefined
		},
		{ k: 'Put / call', v: numOr(s.pcr), note: s.pcrNote },
		{
			k: 'Short interest',
			v: s.shortShares ? `${s.shortShares} sh${s.shortFloat ? ` · ${s.shortFloat}` : ''}` : NONE,
			note: shortNote(s)
		},
		{ k: 'Implied vol', v: s.iv30 ?? NONE, note: s.ivRank === undefined ? undefined : `${s.ivRank.toFixed(0)}% vs realised` }
	];
}
