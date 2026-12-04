import { describe, expect, it } from 'vitest';
import type { ApiEarningsHistory, ApiIncome, ApiMarketSocial, ApiOverview, ApiSignalRead } from '$lib/data/api';
import {
	DAILY_CAP,
	ORDER,
	closedToday,
	fallbackKind,
	flowCandidates,
	flowPost,
	inWindow,
	isSkip,
	mapPost,
	mayPost,
	parseState,
	postLength,
	postedOn,
	posted,
	recorded,
	reportDayInRange,
	signalsCandidates,
	signalsPost,
	type Post,
	type PostState
} from './socialPost';

const TODAY = '2026-12-03'; // a Thursday
const empty: PostState = { posts: [] };

function overview(over: Partial<ApiOverview> = {}): ApiOverview {
	return {
		status: 'Closed',
		session: 'post',
		lastSession: TODAY,
		unpriced: 0,
		advancing: 190,
		declining: 312,
		fearGreed: { score: 48.9, rating: 'neutral', at: 0 },
		sectors: [
			{ name: 'Information Technology', fund: 'XLK', weight: 35, pct: 1.362, names: [] },
			{ name: 'Health Care', fund: 'XLV', weight: 9, pct: -1.234, names: [] },
			{ name: 'Energy', fund: 'XLE', weight: 3, names: [] }
		],
		at: 0,
		...over
	} as ApiOverview;
}

describe('windows', () => {
	it('posts the map after 16:20 on a weekday only', () => {
		expect(inWindow('map', { date: TODAY, minutes: 16 * 60 + 19 })).toBe(false);
		expect(inWindow('map', { date: TODAY, minutes: 16 * 60 + 40 })).toBe(true);
		expect(inWindow('map', { date: '2026-12-05', minutes: 16 * 60 + 40 })).toBe(false);
	});
	it('posts the signals at the close, as the map, not at noon', () => {
		expect(inWindow('signals', { date: TODAY, minutes: 12 * 60 + 30 })).toBe(false);
		expect(inWindow('signals', { date: TODAY, minutes: 16 * 60 + 40 })).toBe(true);
		expect(inWindow('signals', { date: TODAY, minutes: 19 * 60 + 30 })).toBe(false);
	});
	it('bounds the report days a caller can ask for', () => {
		expect(reportDayInRange('2026-11-19', TODAY)).toBe(true);
		expect(reportDayInRange('2026-02-30', TODAY)).toBe(false);
		expect(reportDayInRange('2025-01-01', TODAY)).toBe(false);
		expect(reportDayInRange('2027-03-01', TODAY)).toBe(false);
		expect(reportDayInRange('20261119', TODAY)).toBe(false);
	});
});

describe('state', () => {
	it('still reads an old House trade’s record, and counts it', () => {
		const s = parseState(
			'{"posts":[{"key":"congress:H-1#0","kind":"congress","date":"2026-12-03","at":1,"member":"D000617","filing":"H-1"}]}'
		);
		expect(posted(s, 'congress:H-1#0')).toBe(true);
		expect(postedOn(s, TODAY)).toBe(1);
	});
	it('reads anything that is not a state as empty', () => {
		expect(parseState(undefined)).toEqual(empty);
		expect(parseState('nope')).toEqual(empty);
		expect(parseState('{"posts":[{"key":"map:x","date":"2026-12-01"},{"bad":1}]}').posts).toHaveLength(1);
	});
	it('drops records past the keep window and counts a day', () => {
		const s = recorded({ posts: [{ key: 'old', kind: 'map', date: '2026-01-01', at: 0 }] }, { key: 'map:t', kind: 'map', date: TODAY, at: 1 }, TODAY);
		expect(s.posts.map((p) => p.key)).toEqual(['map:t']);
		expect(postedOn(s, TODAY)).toBe(1);
	});
	it('counts a draft sent to Discord as a post: once, and against the cap', () => {
		const s = parseState(
			JSON.stringify(recorded(empty, { key: 'map:t', kind: 'map', date: TODAY, via: 'discord', at: 1 }, TODAY))
		);
		expect(s.posts[0].via).toBe('discord');
		expect(posted(s, 'map:t')).toBe(true);
		expect(postedOn(s, TODAY)).toBe(1);
	});
});

describe('daily cap', () => {
	it('is one post a day, its reply not counted apart', () => {
		expect(DAILY_CAP).toBe(1);
	});
	it('is reached by one post recorded today, and not by one from yesterday', () => {
		const rec = (date: string) => recorded(empty, { key: `map:${date}`, kind: 'map', date, at: 1 }, TODAY);
		expect(postedOn(rec(TODAY), TODAY) >= DAILY_CAP).toBe(true);
		expect(postedOn(empty, TODAY) >= DAILY_CAP).toBe(false);
		expect(postedOn(rec('2026-12-01'), TODAY) >= DAILY_CAP).toBe(false);
	});
});

describe('the day’s plan', () => {
	// 30 November 2026 is a Monday.
	const WEEK = { mon: '2026-11-30', tue: '2026-12-01', wed: '2026-12-02', thu: '2026-12-03', fri: '2026-12-04', sat: '2026-12-05', sun: '2026-12-06' };
	const CLOSE = 16 * 60 + 40;
	const MORNING = 8 * 60 + 45;
	const ok = (kind: 'map' | 'flow' | 'signals', date: string, minutes: number, state = empty, opts = {}) =>
		mayPost(kind, { date, minutes }, state, opts) === true;
	const flowToday = (date: string): PostState => ({ posts: [{ key: 'flow:NVDA:Oct 2026', kind: 'flow', date, at: 0, symbol: 'NVDA' }] });

	it('tries earnings first', () => {
		expect(ORDER[0]).toBe('flow');
		expect([...ORDER].sort()).toEqual(['flow', 'map', 'signals']);
	});
	it('falls back to the map on Monday, Wednesday and Friday, the signals on Tuesday and Thursday, nothing at weekends', () => {
		expect(Object.values(WEEK).map(fallbackKind)).toEqual(['map', 'signals', 'map', 'signals', 'map', undefined, undefined]);
	});
	it('posts a flow on any weekday in its hours, morning or close', () => {
		for (const date of [WEEK.mon, WEEK.tue, WEEK.wed, WEEK.thu, WEEK.fri]) {
			expect(ok('flow', date, MORNING)).toBe(true);
			expect(ok('flow', date, CLOSE)).toBe(true);
			expect(ok('flow', date, 20 * 60)).toBe(false);
		}
	});
	it('posts the day’s fallback at the close when there was no flow, and only that kind', () => {
		for (const [date, kind, other] of [
			[WEEK.mon, 'map', 'signals'],
			[WEEK.tue, 'signals', 'map'],
			[WEEK.wed, 'map', 'signals'],
			[WEEK.thu, 'signals', 'map'],
			[WEEK.fri, 'map', 'signals']
		] as const) {
			expect(ok(kind, date, CLOSE)).toBe(true);
			expect(ok(other, date, CLOSE)).toBe(false);
			expect(ok(kind, date, 12 * 60 + 30)).toBe(false);
			expect(ok(kind, date, MORNING)).toBe(false);
		}
	});
	it('posts no fallback, and no second flow, once a flow was posted that day', () => {
		for (const date of [WEEK.mon, WEEK.tue, WEEK.wed, WEEK.thu, WEEK.fri]) {
			const kind = fallbackKind(date)!;
			expect(mayPost(kind, { date, minutes: CLOSE }, flowToday(date))).toEqual({ skip: '1 post today already' });
			expect(ok('flow', date, CLOSE, flowToday(date))).toBe(false);
			expect(ok(kind, date, CLOSE, flowToday(WEEK.sun))).toBe(true);
		}
	});
	it('posts nothing a second time on a day the fallback posted, nor once the cap is met by an old House trade', () => {
		const map: PostState = { posts: [{ key: `map:${WEEK.fri}`, kind: 'map', date: WEEK.fri, at: 0 }] };
		expect(ok('flow', WEEK.fri, 17 * 60 + 40, map)).toBe(false);
		const house: PostState = { posts: [{ key: 'congress:H-1#0', kind: 'congress', date: WEEK.fri, at: 0 }] };
		expect(ok('map', WEEK.fri, CLOSE, house)).toBe(false);
	});
	it('posts nothing at the weekend', () => {
		for (const date of [WEEK.sat, WEEK.sun]) {
			for (const kind of ORDER) {
				expect(ok(kind, date, MORNING)).toBe(false);
				expect(ok(kind, date, CLOSE)).toBe(false);
			}
		}
	});
	it('lets the site’s read say a holiday was no session, for either fallback', () => {
		// Thanksgiving, 26 November 2026, a Thursday: the hours allow the signals…
		expect(ok('signals', '2026-11-26', CLOSE)).toBe(true);
		// …and the read, its moves still Wednesday's, does not.
		expect(closedToday({ session: 'closed', lastSession: '2026-11-25' }, '2026-11-26')).toEqual({
			skip: 'the last session is 2026-11-25, not 2026-11-26'
		});
		expect(isSkip(mapPost(overview({ lastSession: '2026-11-25' }), '2026-11-26'))).toBe(true);
		expect(closedToday({ session: 'post', lastSession: TODAY }, TODAY)).toBeUndefined();
		expect(closedToday({ session: 'regular' }, TODAY)).toEqual({ skip: 'the session is still open' });
	});
	it('with --force ignores the hours but keeps the day’s fallback; a kind named by --only ignores the fallback too', () => {
		expect(ok('signals', WEEK.thu, MORNING, empty, { force: true })).toBe(true);
		expect(ok('map', WEEK.thu, MORNING, empty, { force: true })).toBe(false);
		expect(ok('map', WEEK.thu, MORNING, empty, { force: true, named: true })).toBe(true);
		expect(ok('map', WEEK.thu, CLOSE, empty, { named: true })).toBe(true);
		expect(ok('map', WEEK.sat, CLOSE, empty, { force: true })).toBe(false);
		expect(ok('flow', WEEK.sat, MORNING, empty, { force: true })).toBe(true);
		expect(ok('map', WEEK.thu, MORNING, flowToday(WEEK.thu), { force: true, named: true })).toBe(false);
	});
});

describe('postLength', () => {
	it('counts a link as 23', () => {
		expect(postLength('see https://meridianstock.app/terminal/NVDA/signals')).toBe(4 + 23);
		expect(postLength('−')).toBe(1);
	});
});

describe('mapPost', () => {
	it('words the close, the sectors and Fear & Greed', () => {
		const p = mapPost(overview(), TODAY) as Post;
		expect(p.key).toBe('map:2026-12-03');
		expect(p.text).toBe(
			'S&P 500 at the December 3 close: 190 names up, 312 down.\n\nBest sector: Information Technology +1.36%\nWorst: Health Care −1.23%\n\nCNN Fear & Greed: 49, neutral'
		);
		expect(p.reply).toBe('The live map: https://meridianstock.app/map');
		expect(p.card).toEqual({ kind: 'map', path: '/map' });
	});
	it('posts nothing in the session or on a holiday', () => {
		expect(isSkip(mapPost(overview({ session: 'regular' }), TODAY))).toBe(true);
		expect(isSkip(mapPost(overview({ lastSession: '2026-12-02' }), TODAY))).toBe(true);
		expect(isSkip(mapPost(overview({ lastSession: undefined }), TODAY))).toBe(true);
	});
	it('leaves out what was not answered', () => {
		const p = mapPost(overview({ fearGreed: undefined, sectors: [] }), TODAY) as Post;
		expect(p.text).toBe('S&P 500 at the December 3 close: 190 names up, 312 down.');
	});
});

describe('flow', () => {
	const caps = new Map([
		['NVDA', 4.5e12],
		['TINY', 1e9],
		['MSFT', 3.5e12]
	]);
	const days = [
		{ date: '2026-11-19', prints: [{ symbol: 'NVDA', period: 'Oct 2026', epsActual: 1.3, epsEstimate: 1.25 }, { symbol: 'TINY', period: 'Oct 2026', epsActual: 0.1 }] },
		{ date: '2026-12-10', prints: [{ symbol: 'MSFT', period: 'Dec 2026', epsEstimate: 3.1 }] }
	];

	it('finds large companies that have reported, largest first', () => {
		expect(flowCandidates(days, caps, empty)).toEqual([{ symbol: 'NVDA', period: 'Oct 2026', reported: '2026-11-19', cap: 4.5e12 }]);
		const done: PostState = { posts: [{ key: 'flow:NVDA:Oct 2026', kind: 'flow', date: TODAY, at: 0 }] };
		expect(flowCandidates(days, caps, done)).toEqual([]);
	});

	const candidate = { symbol: 'NVDA', period: 'Oct 2026', reported: '2026-11-19', cap: 4.5e12 };
	const income = (period: string, filed: string, netIncome = 31.9e9): ApiIncome => ({
		symbol: 'NVDA',
		at: 0,
		statement: { start: '2026-07-27', period, lines: { revenue: 57e9, netIncome }, derived: [], form: '10-Q', filed, accession: 'x' }
	});
	const history: ApiEarningsHistory = {
		symbol: 'NVDA',
		prints: [{ period: 'Oct 2026', reported: '2026-11-19', epsEstimate: 1.25, epsActual: 1.3 }],
		quarters: 4,
		at: 0
	} as unknown as ApiEarningsHistory;

	it('words the filed quarter and its EPS', () => {
		const p = flowPost(candidate, 'NVIDIA Corporation', income('2026-10-26', '2026-12-01'), history, TODAY) as Post;
		expect(p.text).toBe(
			'NVIDIA Corporation ($NVDA), the quarter to October 26, 2026, as filed with the SEC: revenue $57.0B, net income $31.9B.\n\nEPS $1.30 against $1.25 expected.'
		);
		expect(p.card).toEqual({ kind: 'flow', path: '/terminal/NVDA/earnings' });
		expect(p.key).toBe('flow:NVDA:Oct 2026');
	});
	it('says a loss is a loss', () => {
		const p = flowPost(candidate, undefined, income('2026-10-26', '2026-12-01', -2e9), history, TODAY) as Post;
		expect(p.text).toContain('$NVDA, the quarter');
		expect(p.text).toContain('net loss $2.0B.');
	});
	it('waits for the 10-Q, and lets an old one go', () => {
		expect(isSkip(flowPost(candidate, 'N', income('2026-07-26', '2026-08-27'), history, TODAY))).toBe(true);
		expect(isSkip(flowPost(candidate, 'N', income('2026-10-26', '2026-11-20'), history, TODAY))).toBe(true);
		expect(isSkip(flowPost(candidate, 'N', { symbol: 'NVDA', at: 0, absent: 'no-filer' }, history, TODAY))).toBe(true);
	});
});

describe('signals', () => {
	const social = {
		at: 0,
		rows: [
			{ symbol: 'SPY', mentions: 900, upvotes: 0 },
			{ symbol: 'LAES', mentions: 700, upvotes: 0 },
			{ symbol: 'MU', mentions: 112, upvotes: 0 },
			{ symbol: 'NVDA', mentions: 622, upvotes: 0 }
		],
		total: 4,
		origin: 'live',
		durable: false
	} as unknown as ApiMarketSocial;
	const caps = new Map([
		['NVDA', 4.5e12],
		['MU', 2e11],
		['LAES', 5e8]
	]);

	it('ranks listed large companies by mentions, less those posted this week', () => {
		expect(signalsCandidates(social, caps, empty, TODAY).map((r) => r.symbol)).toEqual(['NVDA', 'MU']);
		const lastWeek: PostState = { posts: [{ key: 'signals:2026-11-30', kind: 'signals', date: '2026-11-30', at: 0, symbol: 'NVDA' }] };
		expect(signalsCandidates(social, caps, lastWeek, TODAY).map((r) => r.symbol)).toEqual(['MU']);
		const today: PostState = { posts: [{ key: 'signals:2026-12-03', kind: 'signals', date: TODAY, at: 0, symbol: 'MU' }] };
		expect(signalsCandidates(social, caps, today, TODAY)).toEqual([]);
	});

	const read: ApiSignalRead = {
		symbol: 'NVDA',
		meter: ['BEARISH', 'NEUTRAL', 'BULLISH', 'BEARISH', 'BEARISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'ABSENT', 'NEUTRAL', 'BULLISH'],
		bullish: 3,
		bearish: 3,
		neutral: 4,
		absent: 1,
		stance: 'are evenly split',
		sentence: "NVDA's signals are evenly split (on 10 of 11 checks).",
		partial: [],
		at: 0
	};

	it('posts every check by side, and no Reddit count', () => {
		const p = signalsPost(social.rows[3], read, TODAY) as Post;
		expect(p.text).toBe(
			"$NVDA's signals are evenly split (on 10 of 11 checks).\n\n" +
				'Bullish: MACD, Analysts, Retail\n' +
				'Bearish: Trend (20-day), vs S&P (5 days), 200-day trend\n' +
				'Neutral: RSI, Earnings, Options, Insiders\n' +
				'No data: Short interest'
		);
		expect(p.text).not.toMatch(/Reddit|622/);
		expect(p.reply).toBe('All eleven checks: https://meridianstock.app/terminal/NVDA/signals');
		expect(p.card).toEqual({ kind: 'signals', path: '/terminal/NVDA/signals' });
	});
	it('leaves out a side with no checks', () => {
		const all = { ...read, meter: read.meter.map((v) => (v === 'ABSENT' ? 'NEUTRAL' : v)) as ApiSignalRead['meter'], neutral: 5, absent: 0 };
		expect((signalsPost(social.rows[3], all, TODAY) as Post).text).not.toMatch(/No data/);
	});
	it('posts nothing on a partial or thin read', () => {
		expect(isSkip(signalsPost(social.rows[3], { ...read, partial: ['chart'] }, TODAY))).toBe(true);
		expect(isSkip(signalsPost(social.rows[3], { ...read, neutral: 0 }, TODAY))).toBe(true);
		expect(isSkip(signalsPost(social.rows[3], { ...read, meter: read.meter.slice(1) }, TODAY))).toBe(true);
	});
});
