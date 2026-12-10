import { describe, expect, it } from 'vitest';

import type {
	ApiBar,
	ApiCompany,
	ApiEarningsHistory,
	ApiEarningsPrint,
	ApiInsiderTrade,
	ApiOwnership,
	ApiShortInterest
} from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { checksFor, INSIDER_ROWS, type Check, type CheckInput } from './checks';
import { coverageFacts } from './sentiment';

/**
 * The eleven checks are the product: Signal Read, the conviction meter and the
 * signal board are all assembled from nothing but their verdicts. These tests
 * pin the two properties that make them trustworthy — that a check with no
 * input says so rather than guessing, and that no two checks are secretly the
 * same number.
 */

/** A daily series with an explicit shape, so a verdict is predictable. */
function bars(closes: number[]): ApiBar[] {
	return closes.map((close, i) => ({
		date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
		open: close,
		high: close,
		low: close,
		close
	}));
}

const ramp = (n: number, from: number, step: number) =>
	Array.from({ length: n }, (_, i) => from + i * step);

const NOTHING: CheckInput = {
	view: undefined,
	daily: undefined,
	positioning: undefined,
	targets: undefined,
	crowd: undefined,
	ownership: undefined,
	earnings: undefined
};

const byName = (checks: Check[], fragment: string): Check => {
	const hit = checks.find((c) => c.name.toLowerCase().includes(fragment.toLowerCase()));
	if (!hit)
		throw new Error(`no check matching ${fragment}: ${checks.map((c) => c.name).join(', ')}`);
	return hit;
};

describe('checksFor', () => {
	it('always returns the same eleven checks in the same order', () => {
		expect(checksFor(NOTHING)).toHaveLength(11);
		expect(checksFor({ ...NOTHING, daily: bars(ramp(60, 100, 1)) })).toHaveLength(11);
	});

	/*
	 * The invariant the whole migration turns on. Every one of these inputs is
	 * genuinely optional — an ETF has no analyst coverage, most listings have no
	 * chain, a recent listing has too little history — and a check with no input
	 * must be ABSENT rather than NEUTRAL. Neutral is a reading; this is the
	 * absence of one, and `theRead` divides by the difference.
	 */
	it('answers ABSENT — never NEUTRAL — when it has nothing to read', () => {
		const checks = checksFor(NOTHING);
		expect(checks.every((c) => c.verdict === 'ABSENT')).toBe(true);
		expect(checks.some((c) => c.verdict === 'NEUTRAL')).toBe(false);
	});

	/*
	 * Ten sessions cannot seed a 20-day mean, a 14-period RSI or a 26/9 MACD.
	 *
	 * The RSI arm of this is the one that was silently broken: `rsi()` clamped
	 * its window instead of warming up, so it always returned a value and the
	 * "Not enough history to seed an RSI" branch was unreachable. A listing four
	 * days old scored a "Momentum · RSI 14" beside names with years of history.
	 */
	it('stays ABSENT on history too short for the indicator', () => {
		const checks = checksFor({ ...NOTHING, daily: bars(ramp(10, 100, 1)) });
		expect(byName(checks, 'trend').verdict).toBe('ABSENT');
		expect(byName(checks, 'momentum').verdict).toBe('ABSENT');
		expect(byName(checks, 'macd').verdict).toBe('ABSENT');
	});

	it('reads an RSI as soon as there is a full window to read', () => {
		const checks = checksFor({ ...NOTHING, daily: bars(ramp(30, 100, 1)) });
		expect(byName(checks, 'momentum').verdict).not.toBe('ABSENT');
	});
});

describe('trend · MA20', () => {
	it('is bullish above the 20-day mean and bearish below it', () => {
		const rising = checksFor({ ...NOTHING, daily: bars(ramp(60, 100, 1)) });
		expect(byName(rising, 'trend').verdict).toBe('BULLISH');

		const falling = checksFor({ ...NOTHING, daily: bars(ramp(60, 160, -1)) });
		expect(byName(falling, 'trend').verdict).toBe('BEARISH');
	});
});

describe('momentum · RSI 14', () => {
	it('calls a relentless advance overbought', () => {
		const checks = checksFor({ ...NOTHING, daily: bars(ramp(60, 100, 1)) });
		const rsi = byName(checks, 'momentum');
		expect(rsi.verdict).toBe('BEARISH');
		expect(Number(rsi.value)).toBeGreaterThan(70);
	});

	it('calls a relentless decline oversold', () => {
		const checks = checksFor({ ...NOTHING, daily: bars(ramp(60, 160, -1)) });
		const rsi = byName(checks, 'momentum');
		expect(rsi.verdict).toBe('BULLISH');
		expect(Number(rsi.value)).toBeLessThan(35);
	});
});

describe('trend and MACD are two checks, not one counted twice', () => {
	/*
	 * Both used to key off the MACD histogram, so they could never disagree —
	 * one check counted twice, inflating conviction by a whole check whenever
	 * the trend was clear. They read different statistics now, so a series that is
	 * above its 20-day mean while its MACD histogram has rolled over must be
	 * able to produce two different verdicts.
	 */
	it('can disagree on a series that is rising but decelerating', () => {
		// A strong advance that flattens: still well above the MA20, but the
		// histogram turns down as the fast EMA stops pulling away.
		const closes = [...ramp(40, 100, 2), ...ramp(25, 180, 0.05)];
		const checks = checksFor({ ...NOTHING, daily: bars(closes) });

		const trend = byName(checks, 'trend');
		const macd = byName(checks, 'macd');

		expect(trend.verdict).toBe('BULLISH');
		expect(macd.verdict).not.toBe('ABSENT');
		expect(macd.verdict).not.toBe(trend.verdict);
	});
});

describe('consensus', () => {
	it('reads the analyst split when there is coverage', () => {
		const checks = checksFor({
			...NOTHING,
			targets: { analystCount: 30, buy: 24, hold: 5, sell: 1, consensus: 'Buy' }
		});
		expect(byName(checks, 'consensus').verdict).toBe('BULLISH');
	});

	it('is ABSENT for a listing nobody covers', () => {
		const checks = checksFor({
			...NOTHING,
			targets: { analystCount: 0, buy: 0, hold: 0, sell: 0 }
		});
		expect(byName(checks, 'consensus').verdict).toBe('ABSENT');
		expect(byName(checks, 'consensus').detail).toBe('No analyst coverage');
	});

	it('is ABSENT with no counts at all', () => {
		const checks = checksFor({ ...NOTHING, targets: undefined });
		expect(byName(checks, 'consensus').detail).toBe('No analyst coverage');
		// A published word with nobody counted behind it is not coverage either.
		const word = checksFor({
			...NOTHING,
			targets: { analystCount: 0, buy: 0, hold: 0, sell: 0, consensus: 'Buy', mean: 50 }
		});
		expect(byName(word, 'consensus').detail).toBe('No analyst coverage');
	});

	// CRWV's shape: Nasdaq publishes a Buy "based on 0 analysts" over 26 rated.
	// The Coverage panel counted the buckets and showed the Buy; the board read
	// only analystCount and dropped the check.
	it('reads a published word when analystCount is 0 but the buckets are not', () => {
		const targets = { analystCount: 0, buy: 19, hold: 4, sell: 3, consensus: 'Buy', mean: 135.08 };
		const check = byName(checksFor({ ...NOTHING, targets }), 'consensus');
		expect(check.verdict).toBe('BULLISH');
		expect(check.detail).toBe('26 firms · target 135');
		expect(coverageFacts(targets)).toEqual({ firms: 26, word: 'Buy' });
	});

	// BOSC's shape: one firm, one buy, no published word. No consensus is
	// derived from the bucket — the source folds strong-buy into buy, so a word
	// of ours could claim a bucket it cannot express.
	it('is ABSENT "No published consensus" for coverage with no word', () => {
		const targets = { analystCount: 1, buy: 1, hold: 0, sell: 0, mean: 8 };
		const check = byName(checksFor({ ...NOTHING, targets }), 'consensus');
		expect(check.verdict).toBe('ABSENT');
		expect(check.detail).toBe('No published consensus · 1 firm · target 8');
	});
});

describe('retail', () => {
	it('is ABSENT when no message carried a sentiment tag', () => {
		const checks = checksFor({
			...NOTHING,
			crowd: { symbol: 'X', tagged: 0, messages: 30, buzz: [], at: 0 }
		});
		// A name nobody has tagged has no split — 50/50 would read as genuine
		// ambivalence, which is a different and false claim.
		expect(byName(checks, 'retail').verdict).toBe('ABSENT');
	});

	it('reads a lopsided tagged sample', () => {
		const checks = checksFor({
			...NOTHING,
			crowd: { symbol: 'X', bullish: 88, bearish: 12, tagged: 40, messages: 120, buzz: [], at: 0 }
		});
		expect(byName(checks, 'retail').verdict).toBe('BULLISH');
	});
});

describe('relative strength', () => {
	it('is ABSENT without a benchmark comparison', () => {
		const view = { symbol: 'X', pending: false, stale: false } as SymbolView;
		expect(byName(checksFor({ ...NOTHING, view }), 'relative').verdict).toBe('ABSENT');
	});
});

describe('options positioning', () => {
	const verdictAt = (putCallOI: number) =>
		byName(
			checksFor({ ...NOTHING, positioning: { putCallOI } as CheckInput['positioning'] }),
			'positioning'
		).verdict;

	it('bands on the same rule as every printed put/call note', () => {
		expect(verdictAt(0.6)).toBe('BULLISH');
		expect(verdictAt(0.749)).toBe('NEUTRAL');
		expect(verdictAt(1.004)).toBe('NEUTRAL');
		expect(verdictAt(1.2)).toBe('BEARISH');
	});

	it('states the ratio alone, with no implied-vol note, and is still one of eleven', () => {
		const checks = checksFor({ ...NOTHING, positioning: { putCallOI: 0.93 } as CheckInput['positioning'] });
		expect(checks).toHaveLength(11);
		const c = byName(checks, 'positioning');
		expect(c.detail).toBe('Put/call 0.93 on open interest');
		expect(c.value).toBe('0.93');
		expect(c.detail).not.toMatch(/IV|realised/);
	});

	it('is ABSENT with no listed options', () => {
		expect(byName(checksFor(NOTHING), 'positioning').detail).toBe('No listed options');
	});
});

/* ---- The four added in October 2026 ------------------------------------ */

/** 22 October 2026, mid-session. The windows below count back from it. */
const NOW = Date.UTC(2026, 9, 22, 16);

describe('long trend · MA200', () => {
	it('is ABSENT under two hundred closes, where the 20-day already reads', () => {
		const checks = checksFor({ ...NOTHING, daily: bars(ramp(199, 100, 1)) });
		expect(byName(checks, 'MA200').verdict).toBe('ABSENT');
		expect(byName(checks, 'MA20').verdict).toBe('BULLISH');
	});

	it('is bullish above the 200-day mean and bearish below it', () => {
		expect(byName(checksFor({ ...NOTHING, daily: bars(ramp(220, 100, 1)) }), 'MA200').verdict).toBe(
			'BULLISH'
		);
		expect(
			byName(checksFor({ ...NOTHING, daily: bars(ramp(220, 400, -1)) }), 'MA200').verdict
		).toBe('BEARISH');
	});

	// A dip inside a year-long advance: under the 20-day, over the 200-day.
	it('can disagree with the 20-day trend', () => {
		const closes = [...ramp(200, 100, 1), ...ramp(20, 300, -2)];
		const checks = checksFor({ ...NOTHING, daily: bars(closes) });
		expect(byName(checks, 'MA20').verdict).toBe('BEARISH');
		expect(byName(checks, 'MA200').verdict).toBe('BULLISH');
	});
});

describe('earnings', () => {
	/** Daily bars dated from 2026-07-01, one per calendar day, flat at 100 unless set. */
	const tape = (moves: Record<string, number> = {}): ApiBar[] =>
		Array.from({ length: 100 }, (_, i) => {
			const date = new Date(Date.UTC(2026, 6, 1 + i)).toISOString().slice(0, 10);
			const close = moves[date] ?? 100;
			return { date, open: close, high: close, low: close, close };
		});

	const history = (...prints: Partial<ApiEarningsPrint>[]): ApiEarningsHistory => ({
		symbol: 'X',
		prints: prints.map((p) => ({ period: 'Sep 2026', reported: '2026-08-20', ...p })),
		quarters: prints.length,
		origin: 'surprise',
		at: 0
	});

	const earningsOf = (input: Partial<CheckInput>) =>
		byName(checksFor({ ...NOTHING, now: NOW, ...input }), 'earnings');

	// Reported before the open on the 20th: the 19th is the anchor, the 20th reacts.
	const up = tape({ '2026-08-20': 104 });
	const down = tape({ '2026-08-20': 96 });

	it('is bullish on a beat the tape bought', () => {
		const c = earningsOf({ daily: up, earnings: history({ epsEstimate: 1, epsActual: 1.1 }) });
		expect(c.verdict).toBe('BULLISH');
		expect(c.detail).toBe('Beat Sep 2026 EPS by 10.0% · +4.0% on the first session');
		expect(c.value).toBe('+10.0%');
	});

	it('is bearish on a miss the tape sold', () => {
		const c = earningsOf({ daily: down, earnings: history({ epsEstimate: 1, epsActual: 0.9 }) });
		expect(c.verdict).toBe('BEARISH');
	});

	it('is neutral when the print and the tape disagree, or the print is in line', () => {
		expect(
			earningsOf({ daily: down, earnings: history({ epsEstimate: 1, epsActual: 1.1 }) }).verdict
		).toBe('NEUTRAL');
		expect(
			earningsOf({ daily: up, earnings: history({ epsEstimate: 1, epsActual: 0.9 }) }).verdict
		).toBe('NEUTRAL');
		const flat = earningsOf({ daily: up, earnings: history({ epsEstimate: 1, epsActual: 1 }) });
		expect(flat.verdict).toBe('NEUTRAL');
		expect(flat.detail).toMatch(/^In line on Sep 2026 EPS · /);
	});

	// Reported today, before anything has traded on it: the surprise alone, said so.
	it('judges on the surprise alone before the reaction has traded', () => {
		const c = earningsOf({
			daily: tape(),
			earnings: history({ reported: '2026-10-22', epsEstimate: 1, epsActual: 1.2 }),
			now: NOW
		});
		expect(tape().at(-1)?.date).toBe('2026-10-08');
		expect(c.verdict).toBe('BULLISH');
		expect(c.detail).toBe('Beat Sep 2026 EPS by 20.0% · reaction not traded yet, surprise alone');

		const miss = earningsOf({
			daily: tape(),
			earnings: history({ reported: '2026-10-22', epsEstimate: 1, epsActual: 0.8 })
		});
		expect(miss.verdict).toBe('BEARISH');
	});

	it('reads the newest print, whatever order the rows came in', () => {
		const c = earningsOf({
			daily: up,
			earnings: history(
				{ period: 'Jun 2026', reported: '2026-05-20', epsEstimate: 1, epsActual: 0.5 },
				{ period: 'Sep 2026', reported: '2026-08-20', epsEstimate: 1, epsActual: 1.1 }
			)
		});
		expect(c.verdict).toBe('BULLISH');
	});

	it('is ABSENT with no print, no estimate, or a print past 120 days', () => {
		expect(earningsOf({ earnings: history() }).verdict).toBe('ABSENT');
		expect(earningsOf({ earnings: history() }).detail).toBe('No reported quarters on file');
		expect(earningsOf({ earnings: history({ epsActual: 1 }) }).detail).toBe(
			'No EPS consensus to judge Sep 2026 against'
		);
		const old = earningsOf({
			earnings: history({ reported: '2026-06-20', epsEstimate: 1, epsActual: 2 })
		});
		expect(old.verdict).toBe('ABSENT');
		expect(old.detail).toBe('Last print Jun 20, 124 days ago — past the current quarter');
		// 120 days exactly still reads.
		expect(
			earningsOf({
				daily: up,
				earnings: history({ reported: '2026-06-24', epsEstimate: 1, epsActual: 2 })
			}).verdict
		).not.toBe('ABSENT');
	});

	it('is ABSENT when a newer quarter is reported but could not be dated', () => {
		const c = earningsOf({
			daily: up,
			earnings: {
				...history({ period: 'Jun 2026', epsEstimate: 1, epsActual: 1.1 }),
				missing: ['Sep 2026']
			}
		});
		expect(c.verdict).toBe('ABSENT');
		expect(c.detail).toBe('Sep 2026 is reported but could not be dated');
	});

	// A failed read is not a name with no prints.
	it('says the read failed rather than that there are no prints', () => {
		const c = earningsOf({ earningsFailure: { message: 'Nasdaq answered 502', status: 502 } });
		expect(c.verdict).toBe('ABSENT');
		expect(c.detail).toBe('Earnings history unavailable · Nasdaq answered 502');
		expect(c.detail).not.toMatch(/no reported/i);
	});
});

describe('short interest', () => {
	const company = (si?: Partial<ApiShortInterest>, extra: Partial<ApiCompany> = {}) =>
		({
			symbol: 'X',
			pending: false,
			stale: false,
			company: {
				symbol: 'X',
				name: 'X',
				partial: [],
				at: 0,
				shortInterest: si ? { shares: 1, source: 'finviz', asOf: '2026-11-06', ...si } : undefined,
				...extra
			}
		}) as unknown as SymbolView;

	const shortOf = (view: SymbolView) => byName(checksFor({ ...NOTHING, view }), 'short');

	it.each([
		[12, 0, 'BEARISH'],
		[10, -30, 'BEARISH'],
		[6, 25, 'BEARISH'],
		[6, 19, 'NEUTRAL'],
		[4, 40, 'NEUTRAL'],
		[3, -25, 'BULLISH'],
		[9.9, -20, 'BULLISH'],
		[3, -10, 'NEUTRAL']
	] as [number, number, string][])('%f%% of float, %f%% change: %s', (level, change, verdict) => {
		expect(shortOf(company({ percentOfFloat: level, changePct: change })).verdict).toBe(verdict);
	});

	it('judges the level alone with no matched change', () => {
		expect(shortOf(company({ percentOfFloat: 10 })).verdict).toBe('BEARISH');
		expect(shortOf(company({ percentOfFloat: 6 })).verdict).toBe('NEUTRAL');
		expect(shortOf(company({ percentOfFloat: 3 })).verdict).toBe('NEUTRAL');
	});

	it('names the float, the change and finviz with its day', () => {
		const c = shortOf(company({ shares: 164.1e6, percentOfFloat: 17.26, changePct: -2.9, settlementDate: '2026-10-15' }));
		expect(c.verdict).toBe('BEARISH');
		expect(c.detail).toBe('164.1M shares short, 17.3% of float, down 2.9% since the last report · finviz, Nov 06');
		expect(c.value).toBe('164.1M');
		expect(shortOf(company({ shares: 164.1e6, percentOfFloat: 6, changePct: 14 })).detail).toMatch(
			/^164\.1M shares short, 6\.0% of float, up 14\.0% since/
		);
		expect(shortOf(company({ shares: 5e6, percentOfFloat: 1.3, changePct: 0.2 })).detail).toBe(
			'5.0M shares short, 1.3% of float, unchanged since the last report · finviz, Nov 06'
		);
		expect(shortOf(company({ shares: 5e6, percentOfFloat: 1.3 })).detail).toBe('5.0M shares short, 1.3% of float · finviz, Nov 06');
	});

	it('is ABSENT with no finviz row, whatever Nasdaq did', () => {
		expect(shortOf(company()).detail).toBe('Not reported by finviz');
		expect(shortOf(company(undefined, { partial: ['short-interest'] })).verdict).toBe('ABSENT');
	});

	it('is ABSENT for a fund', () => {
		const fund = shortOf(company({ percentOfFloat: 10.5, changePct: 7 }, { assetClass: 'etf' }));
		expect(fund.verdict).toBe('ABSENT');
		expect(fund.detail).toBe("A fund's short interest is hedging, not a call · finviz, Nov 06");
	});

	it('takes no reading without a Short Float — never a guess — and says so', () => {
		const none = shortOf(company({ shares: 5e6, changePct: -40 }));
		expect(none.verdict).toBe('ABSENT');
		expect(none.detail).toBe('5.0M shares short, no Short Float printed · finviz, Nov 06');
	});
});

describe('insider activity', () => {
	const trade = (
		insider: string,
		kind: ApiInsiderTrade['kind'],
		date = '2026-10-01'
	): ApiInsiderTrade => ({
		insider,
		relation: 'Officer',
		date,
		type: kind,
		kind,
		shares: 100,
		direct: true
	});

	const record = (...trades: ApiInsiderTrade[]): ApiOwnership => ({
		symbol: 'X',
		insiderSentence: '',
		insiderSummary: {},
		trades,
		institutionalSentence: '',
		institutional: {},
		holders: [],
		partial: [],
		at: 0
	});

	const insiderOf = (input: Partial<CheckInput>) =>
		byName(checksFor({ ...NOTHING, now: NOW, ...input }), 'insider');

	it('is bullish when someone bought and buyers are not outnumbered', () => {
		const c = insiderOf({
			ownership: record(
				trade('A', 'market-buy'),
				trade('B', 'market-buy'),
				trade('C', 'market-sell')
			)
		});
		expect(c.verdict).toBe('BULLISH');
		expect(c.detail).toBe('2 insiders bought, 1 sold on the open market · 90 days');
	});

	it('counts insiders, not prints', () => {
		// One seller in three prints is one seller, against one buyer: bullish.
		const c = insiderOf({
			ownership: record(
				trade('A', 'market-buy'),
				trade('S', 'market-sell'),
				trade('S', 'market-sell'),
				trade('S', 'market-sell')
			)
		});
		expect(c.verdict).toBe('BULLISH');
		expect(c.detail).toBe('1 insider bought, 1 sold on the open market · 90 days');
	});

	it('is bearish on two discretionary sellers and no buyer', () => {
		expect(
			insiderOf({ ownership: record(trade('A', 'market-sell'), trade('B', 'market-sell')) }).verdict
		).toBe('BEARISH');
	});

	it('is neutral on one seller, or on scheduled sales and grants alone', () => {
		expect(insiderOf({ ownership: record(trade('A', 'market-sell')) }).verdict).toBe('NEUTRAL');
		const scheduled = insiderOf({
			ownership: record(
				trade('A', 'scheduled-sell'),
				trade('B', 'scheduled-sell'),
				trade('C', 'grant')
			)
		});
		expect(scheduled.verdict).toBe('NEUTRAL');
		expect(scheduled.detail).toBe('0 insiders bought, 0 sold on the open market · 90 days');
	});

	it('ignores trades older than ninety days', () => {
		const c = insiderOf({
			ownership: record(
				trade('A', 'market-sell', '2026-07-01'),
				trade('B', 'market-sell', '2026-07-02')
			)
		});
		expect(c.verdict).toBe('NEUTRAL');
	});

	it('is ABSENT with no filings on file', () => {
		const c = insiderOf({ ownership: record() });
		expect(c.verdict).toBe('ABSENT');
		expect(c.detail).toBe('No insider filings on file');
	});

	// The feed caps the rows; when they all fall inside the window, it is shorter.
	it('says how far back the rows reach when they run out before ninety days', () => {
		const full = Array.from({ length: INSIDER_ROWS }, (_, i) =>
			trade(`G${i}`, 'grant', i ? '2026-10-01' : '2026-09-22')
		);
		const c = insiderOf({
			ownership: record(...full, trade('A', 'market-sell'), trade('B', 'market-sell'))
		});
		expect(c.verdict).toBe('BEARISH');
		expect(c.detail).toBe(
			`0 insiders bought, 2 sold on the open market · 30 days, as far back as the ${INSIDER_ROWS + 2} filings on file go`
		);
		// Fewer rows than the cap is the whole register: the window is the full ninety.
		expect(
			insiderOf({ ownership: record(trade('A', 'market-sell', '2026-10-20')) }).detail
		).toMatch(/· 90 days$/);
	});

	it('says the read failed rather than that nobody filed', () => {
		const whole = insiderOf({ ownershipFailure: { message: 'Access Denied', status: 403 } });
		expect(whole.verdict).toBe('ABSENT');
		expect(whole.detail).toBe('Insider filings unavailable · Access Denied');

		const half = insiderOf({ ownership: { ...record(), partial: ['nasdaq/insider'] } });
		expect(half.verdict).toBe('ABSENT');
		expect(half.detail).toMatch(/^Insider filings unavailable/);
	});
});

describe('the insider check on a locked ownership answer', () => {
	const byName = (checks: Check[], name: string) => checks.find((c) => c.name === name)!;

	it('uses the server\'s finding verbatim when the ownership answer is locked', () => {
		const insider = { verdict: 'BEARISH' as const, detail: '0 insiders bought, 2 sold on the open market · 90 days', value: '0 buy · 2 sell' };
		const check = byName(checksFor({ ...NOTHING, insider }), 'Insider activity');
		expect(check).toEqual({ name: 'Insider activity', ...insider });
	});

	it('keeps a failed finding failed', () => {
		const insider = { verdict: 'ABSENT' as const, detail: 'Insider filings unavailable · the upstream did not answer', value: '—', failed: true as const };
		expect(byName(checksFor({ ...NOTHING, insider }), 'Insider activity').failed).toBe(true);
	});

	it('reads the whole record over a finding when it has one', () => {
		const insider = { verdict: 'BULLISH' as const, detail: 'x', value: 'y' };
		const own = { symbol: 'X', insiderSentence: '', insiderSummary: {}, trades: [], institutionalSentence: '', institutional: {}, holders: [], partial: [], at: 0 };
		expect(byName(checksFor({ ...NOTHING, ownership: own, insider }), 'Insider activity').verdict).toBe('ABSENT');
	});
});
