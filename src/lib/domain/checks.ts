import type {
	ApiBar,
	ApiCheckFinding,
	ApiCrowd,
	ApiEarningsHistory,
	ApiEarningsLocked,
	ApiEarningsPrint,
	ApiOwnership,
	ApiPositioning,
	ApiTargets
} from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { newestPrint, reactionFor, surpriseOf } from './earnings';
import type { Failure } from './failure';
import { NONE, monthDay, num, pct, shares } from './format';
import { macd as computeMacd, rsi as computeRsi } from './indicators';
import { isDiscretionary } from './ownership';
import { coverageFacts, firmCount, putCallBand, shortSource } from './sentiment';
import { sma } from './stats';

/**
 * The eleven checks.
 *
 * This is the heart of the product: each reduces one part of the picture to
 * bullish / bearish / neutral, and Signal Read is assembled from nothing but their
 * verdicts. Adding a twelfth changes the sentence, the conviction meter and the
 * signal board at once — which is the point.
 *
 * ## Why eleven, and why these four were added (October 2026)
 *
 * There were seven, and four of them read the price series. Another technical
 * would mostly have agreed with those four — and two checks that cannot
 * disagree are one check counted twice (see `trend` below). So of the four
 * added, one is a longer horizon on the same series (`longTrend`, which can
 * and often does disagree with the 20-day), and three read evidence nothing
 * else here touches: the company's own last print (`earningsCheck`), the bets
 * against the stock (`shortInterestCheck`) and what its insiders did with
 * their own money (`insiderCheck`). All four read data the terminal already
 * loads for every symbol it opens, so they cost no upstream request.
 *
 * ## The order
 *
 * The order is the meter's left-to-right and the order the sentence names a
 * side's checks in, two at most. It runs by kind of evidence: the price series
 * (the 20-day trend, RSI, MACD, the move against the S&P, then the 200-day),
 * the street (analysts, the last print), positioning and flows (options, short
 * interest, insiders), then the crowd. The first three keep the places they
 * have always had, so the sentence does not churn for a reader who knows it.
 * The 200-day closes the price group rather than sitting beside the 20-day:
 * when the two agree they are the weakest pair of independent witnesses on the
 * board, and side by side they would take both of the sentence's name slots
 * with what is nearly one finding.
 *
 * ## What these were
 *
 * The original seven were all simulated, and three of them egregiously so.
 * `series.ts` generated a **seeded random walk**, rescaled so its final close matched a
 * hand-written price; `chart.ts` computed RSI and MACD from that walk; and
 * checks 1–3 turned those into verdicts. Signal Read then turned the verdicts into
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
	/**
	 * The read this check needed did not answer (`ABSENT` with it, always).
	 * Set only by `failed` below, so the board can word the verdict as a
	 * failure rather than as "No data" (#201): a failed read makes no claim
	 * about the name. The meter still draws it hollow — it is not evidence.
	 */
	failed?: true;
}

export interface CheckInput {
	view: SymbolView | undefined;
	/** Daily bars. Never the toolbar's range — see the RSI check below. */
	daily: ApiBar[] | undefined;
	positioning: ApiPositioning | undefined;
	targets: ApiTargets | undefined;
	crowd: ApiCrowd | undefined;
	/** The Ownership tab's record — the Form 4 rows the insider check reads. */
	ownership: ApiOwnership | undefined;
	/**
	 * The insider check's finding, judged on the server over the whole record,
	 * when the ownership answer was a locked one (`ApiOwnershipLocked.insider`).
	 * Used verbatim when `ownership` is absent, so the sentence does not change
	 * by plan.
	 */
	insider?: ApiCheckFinding;
	/** Why the ownership read failed, if it did. Never drawn as "no filings". */
	ownershipFailure?: Failure;
	/**
	 * The Earnings tab's reported quarters. A locked answer (`ApiEarningsLocked`)
	 * carries each print's period, date and EPS, and `missing` — all this check reads.
	 */
	earnings: ApiEarningsHistory | ApiEarningsLocked | undefined;
	/** Why the earnings read failed, if it did. Never drawn as "no prints". */
	earningsFailure?: Failure;
	/** For the windows the insider and earnings checks count back over. Tests pin it. */
	now?: number;
}

/** The shape every check falls back to. Same name, no reading. */
const absent = (name: string, detail = 'No data for this name'): Check => ({
	name,
	verdict: 'ABSENT',
	detail,
	value: NONE
});

/** A read that did not answer, worded as one. The upstream's own words follow. */
const failed = (name: string, what: string, failure: Failure | undefined): Check => ({
	...absent(name, `${what} unavailable · ${failure?.message ?? 'the upstream did not answer'}`),
	failed: true
});

export function checksFor(input: CheckInput): Check[] {
	const closes = input.daily?.map((b) => b.close) ?? [];
	const today = isoDay(input.now ?? Date.now());

	return [
		trend(closes),
		momentum(closes),
		macdCheck(closes),
		relativeStrength(input.view),
		longTrend(closes),
		consensus(input.targets),
		earningsCheck(input, today),
		positioningCheck(input.positioning),
		shortInterestCheck(input.view),
		input.ownership === undefined && input.insider
			? { name: 'Insider activity', ...input.insider }
			: insiderCheck(input.ownership, input.ownershipFailure, today),
		retail(input.crowd)
	];
}

/* ---- Dates ------------------------------------------------------------- */

/** The calendar day of an instant, `YYYY-MM-DD`, in UTC. */
function isoDay(at: number): string {
	return new Date(at).toISOString().slice(0, 10);
}

/**
 * Whole days from one ISO date to a later one. Both are read as UTC midnights,
 * so the answer is a count of calendar days whatever the reader's zone — a
 * filing is dated, not timed.
 */
function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** `today` less `days`, as an ISO date. */
function daysBefore(today: string, days: number): string {
	return isoDay(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000);
}

/**
 * The two means the trend checks judge against, in sessions. Exported for the
 * chart's overlays (`domain/chartOverlays.ts`), which draw these means with
 * the same `sma` over the same daily bars, so a toolbar chip and its board row
 * cannot differ.
 */
export const TREND_DAYS = 20;
export const LONG_TREND_DAYS = 200;

/**
 * Trend — the last close against its 20-day mean.
 *
 * The old version keyed this off the MACD histogram, so "Trend · MA20" and
 * "MACD 12/26/9" were the same number wearing two labels and always agreed. Two
 * checks that cannot disagree are one check counted twice, which inflated
 * conviction by a whole check whenever the trend was clear.
 */
function trend(closes: number[]): Check {
	const name = 'Trend · MA20';
	const mean = sma(closes, TREND_DAYS);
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
 * Long trend — the last close against its 200-day mean, on the same `sma` as
 * the 20-day.
 *
 * The one technical added in October 2026, and added because it can disagree
 * with the four already here: a pullback inside a year-long advance is below
 * its 20-day mean and above its 200-day, and that pair of verdicts is the
 * reading — a dip, not a turn. The 200-day is the horizon the street itself
 * quotes, so it is a mean a reader can look up rather than one of ours.
 *
 * ABSENT under two hundred closes, which is a listing younger than about ten
 * months: a 200-day mean over less is a different statistic under its label.
 */
function longTrend(closes: number[]): Check {
	const name = 'Long trend · MA200';
	const mean = sma(closes, LONG_TREND_DAYS);
	const last = closes[closes.length - 1];
	if (mean === undefined || last === undefined) {
		return absent(name, 'Not enough history for a 200-day mean');
	}

	const above = last >= mean;
	return {
		name,
		verdict: above ? 'BULLISH' : 'BEARISH',
		detail: above ? 'Price above the 200-day mean' : 'Price below the 200-day mean',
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
			value > 70
				? 'Overbought territory'
				: value < 35
					? 'Oversold territory'
					: 'Mid-range, no signal',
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
 * Options positioning — the put/call ratio on open interest, across every
 * listed expiry.
 *
 * It once carried a note of where implied vol sat against realised. Implied
 * vol left the product when Cboe went behind Cloudflare (November 2026): no
 * keyless source publishes it, and the verdict never read it.
 */
function positioningCheck(positioning: ApiPositioning | undefined): Check {
	const name = 'Options positioning';
	const ratio = positioning?.putCallOI;
	if (ratio === undefined) return absent(name, 'No listed options');

	// The bands every printed put/call note uses — see `putCallBand`.
	const band = putCallBand(ratio);

	return {
		name,
		verdict: band === 'put' ? 'BEARISH' : band === 'call' ? 'BULLISH' : 'NEUTRAL',
		detail: `Put/call ${ratio.toFixed(2)} on open interest`,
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

/**
 * Earnings — the newest reported print, and how the tape took it.
 *
 * The surprise and the reaction are the Earnings tab's own figures: the same
 * `surpriseOf`, and the same `reactionFor` over the same daily bars from the
 * same anchor, with the same reporting slot (`hour`, the company's standing
 * one — the one inference `domain/earnings.ts` discloses). So a bar here and
 * the newest card on that tab cannot tell two stories.
 *
 * The verdict needs the print and the tape to agree: a beat the market sold
 * on the first session is not a bullish finding, and nor is a miss it bought.
 * Until the first session after the print has closed there is no reaction to
 * read, so the surprise is judged alone and the detail says so.
 *
 * ## Why 120 days
 *
 * A quarter is ~91 days, so the newest print is normally under a hundred days
 * old. The longest regular gap is the one before the annual report, whose
 * filing deadline runs later than a quarterly one: across the eighteen
 * reporting names this was checked against in October 2026, consecutive
 * prints were 91 days apart at the median and 112 at the longest (Coca-Cola,
 * October to February). 120 covers that gap and stops well short of a print
 * two quarters back: past it, the company has missed a report or the history
 * has not caught up with one, and either way the print on file is no longer
 * the current story.
 */
export const EARNINGS_MAX_AGE_DAYS = 120;

function earningsCheck(input: CheckInput, today: string): Check {
	const name = 'Earnings';
	const history = input.earnings;
	// Data first, then the failure, then the absence — `domain/failure.ts`.
	if (!history) {
		return input.earningsFailure
			? failed(name, 'Earnings history', input.earningsFailure)
			: absent(name, 'No reported quarters on file');
	}

	const newest = newestPrint(history.prints);
	if (!newest) {
		return history.missing?.length
			? absent(name, `${history.missing[0]} is reported but could not be dated`)
			: absent(name, 'No reported quarters on file');
	}

	// A newer quarter the calendar could not place means the newest print on
	// file is not the newest print — reading it would be reading last quarter.
	const unplaced = history.missing?.find(
		(p) => (periodKey(p) ?? 0) > (periodKey(newest.period) ?? 0)
	);
	if (unplaced) return absent(name, `${unplaced} is reported but could not be dated`);

	const age = daysBetween(newest.reported, today);
	if (age > EARNINGS_MAX_AGE_DAYS) {
		return absent(
			name,
			`Last print ${monthDay(newest.reported)}, ${age} days ago — past the current quarter`
		);
	}

	const finding = printFinding(newest, input.daily, input.view?.company?.earnings?.hour);
	return finding.verdict === 'ABSENT'
		? absent(name, finding.detail)
		: { name, verdict: finding.verdict, detail: finding.detail, value: finding.value };
}

/** What the Earnings check reads off one print: its verdict, its sentence and its figure. */
export interface PrintFinding {
	verdict: CheckVerdict;
	detail: string;
	value: string;
}

/**
 * One reported print judged as the Earnings check judges it: the surprise
 * against consensus, then the first session's reaction from the last close
 * before the print could be traded (`reactionFor`).
 *
 * The check runs it on the newest print; the chart's earnings markers run it
 * on every print in their window, so a marker and the board row say the same
 * words about the same print. `daily` is the closes the reaction is measured
 * over and `hour` the slot the next scheduled report carries — the one
 * inference `domain/earnings.ts` describes.
 */
export function printFinding(
	print: ApiEarningsPrint,
	daily: ApiBar[] | undefined,
	hour: string | undefined
): PrintFinding {
	const { epsEstimate: est, epsActual: act } = print;
	if (est === undefined || act === undefined) {
		return { verdict: 'ABSENT', detail: `No EPS consensus to judge ${print.period} against`, value: NONE };
	}

	const side = Math.sign(act - est);
	const surprise = surpriseOf(est, act);
	const word = side > 0 ? 'Beat' : side < 0 ? 'Missed' : 'In line on';
	const by = side && surprise !== undefined ? ` by ${Math.abs(surprise).toFixed(1)}%` : '';
	const lead = `${word} ${print.period} EPS${by}`;
	const value =
		surprise !== undefined && side
			? pct(surprise, 1)
			: side > 0
				? 'Beat'
				: side < 0
					? 'Miss'
					: 'In line';

	const d1 = reactionFor(daily ?? [], print.reported, hour).d1After;

	if (d1 === undefined) {
		const why = daily?.length ? 'reaction not traded yet' : 'no bars to measure the reaction';
		return {
			verdict: side > 0 ? 'BULLISH' : side < 0 ? 'BEARISH' : 'NEUTRAL',
			detail: `${lead} · ${why}, surprise alone`,
			value
		};
	}

	return {
		verdict: side > 0 && d1 > 0 ? 'BULLISH' : side < 0 && d1 < 0 ? 'BEARISH' : 'NEUTRAL',
		detail: `${lead} · ${pct(d1, 1)} on the first session`,
		value
	};
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** `Jun 2026` -> a sortable month number. Undefined for a wording it cannot read. */
function periodKey(period: string): number | undefined {
	const [mon, year] = period.trim().toLowerCase().split(/\s+/);
	const m = MONTHS.indexOf(mon?.slice(0, 3) ?? '');
	const y = Number(year);
	return m < 0 || !Number.isFinite(y) ? undefined : y * 12 + m;
}

/**
 * Short interest — the bets against the stock, as finviz printed them this
 * week (the daily scrape, `domain/finvizShort.ts`; owner, 6 November 2026).
 *
 * Two ways to be bearish: a large standing short (a tenth of the float), or a
 * moderate one that is growing fast (a twentieth, up a fifth in a fortnight).
 * One way to be bullish: shorts covering fast, from a level that was not
 * already alarming — a fifth of the short gone in one report. The level is
 * finviz's Short Float, the convention these thresholds come from; no Short
 * Float is no level, and no reading. The change is Nasdaq's, present only
 * when its report is the one finviz printed (`sameReport`); without it the
 * level is judged alone.
 *
 * **Funds are ABSENT.** An ETF's short interest is mostly market makers and
 * authorised participants hedging creations, and routinely runs past 10% —
 * QQQ's did on the first day this was drawn — without anyone betting against
 * the index. The threshold is calibrated on single stocks and means nothing
 * there, so a fund gets no reading rather than a false bearish one.
 *
 * The detail ends on the source and the day it was read.
 */
function shortInterestCheck(view: SymbolView | undefined): Check {
	const name = 'Short interest';
	const company = view?.company;
	const si = company?.shortInterest;
	if (!si) return absent(name, 'Not reported by Finviz');

	const from = shortSource(si);
	if (company?.assetClass?.toLowerCase() === 'etf') {
		return absent(name, `A fund's short interest is hedging, not a call · ${from}`);
	}

	const level = si.percentOfFloat;
	const held = shares(si.shares);
	if (level === undefined) return absent(name, `${held} shares short, no Short Float printed · ${from}`);

	const change = si.changePct;
	const bearish = level >= 10 || (level >= 5 && change !== undefined && change >= 20);
	const bullish = !bearish && change !== undefined && change <= -20 && level < 10;
	const moved =
		change === undefined
			? ''
			: Math.round(change) === 0
				? ', unchanged since the last report'
				: `, ${change > 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}% since the last report`;

	return {
		name,
		verdict: bearish ? 'BEARISH' : bullish ? 'BULLISH' : 'NEUTRAL',
		detail: `${held} shares short, ${level.toFixed(1)}% of float${moved} · ${from}`,
		value: held
	};
}

/**
 * Insider activity — open-market trades by the company's own insiders.
 *
 * Read from the Form 4 rows, never the upstream's counters: those cannot tell
 * a scheduled-plan sale from a discretionary one, and they come from a
 * different table that does not reconcile with the rows (`ApiOwnership`). Only
 * `isDiscretionary` trades count — a 10b5-1 sale was set months before the
 * price it printed at, and a grant is pay. Insiders are counted, not trades:
 * one executive selling in twelve prints is one seller.
 *
 * Asymmetric on purpose. Insiders sell for a dozen reasons — tax, a house,
 * diversification — and buy for one, so a single buyer is a finding where a
 * single seller is not: two distinct sellers and no buyer before it reads
 * bearish.
 *
 * ## The window is the rows', when the rows run out
 *
 * The feed answers with the newest `INSIDER_ROWS` filings and no more. On a
 * busy name those can all fall inside the last few weeks, and then "90 days"
 * would claim three months the check never saw — so the detail says how far
 * back the rows actually reach. Fewer rows than the cap is the whole register,
 * and the window is the full ninety days. (The source drops a row with no date
 * or no share count, so a capped answer could arrive as forty-nine and read as
 * whole. None has in practice; the cost would be a detail claiming ninety days.)
 */
export const INSIDER_ROWS = 50;
export const INSIDER_WINDOW_DAYS = 90;

export function insiderCheck(
	record: ApiOwnership | undefined,
	failure: Failure | undefined,
	today: string
): Check {
	const name = 'Insider activity';
	if (!record) {
		return failure
			? failed(name, 'Insider filings', failure)
			: absent(name, 'No insider filings on file');
	}
	// The record answered and its Form 4 half did not.
	if (record.partial.includes('nasdaq/insider')) return failed(name, 'Insider filings', undefined);
	if (!record.trades.length) return absent(name, 'No insider filings on file');

	const start = daysBefore(today, INSIDER_WINDOW_DAYS);
	const oldest = record.trades.reduce(
		(min, t) => (t.date < min ? t.date : min),
		record.trades[0].date
	);
	const capped = record.trades.length >= INSIDER_ROWS && oldest > start;

	const inWindow = record.trades.filter(
		(t) => t.date >= start && t.date <= today && isDiscretionary(t.kind)
	);
	const buyers = new Set(inWindow.filter((t) => t.kind === 'market-buy').map((t) => t.insider))
		.size;
	const sellers = new Set(inWindow.filter((t) => t.kind === 'market-sell').map((t) => t.insider))
		.size;

	const span = capped
		? `${daysBetween(oldest, today)} days, as far back as the ${record.trades.length} filings on file go`
		: `${INSIDER_WINDOW_DAYS} days`;

	return {
		name,
		verdict:
			buyers >= 1 && buyers >= sellers
				? 'BULLISH'
				: sellers >= 2 && !buyers
					? 'BEARISH'
					: 'NEUTRAL',
		detail: `${buyers} ${buyers === 1 ? 'insider' : 'insiders'} bought, ${sellers} sold on the open market · ${span}`,
		value: `${buyers} buy · ${sellers} sell`
	};
}
