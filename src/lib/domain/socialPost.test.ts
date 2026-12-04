import { describe, expect, it } from 'vitest';
import type { ApiCongressTrade, ApiEarningsHistory, ApiIncome, ApiMarketSocial, ApiOverview, ApiPoliticians, ApiSignalRead } from '$lib/data/api';
import {
	DAILY_CAP,
	amountWords,
	congressPost,
	flowCandidates,
	flowPost,
	inWindow,
	isSkip,
	mapPost,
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
	it('posts congress on weekends, after each ingest', () => {
		expect(inWindow('congress', { date: '2026-12-05', minutes: 8 * 60 + 45 })).toBe(true);
		expect(inWindow('congress', { date: TODAY, minutes: 20 * 60 + 39 })).toBe(false);
		expect(inWindow('congress', { date: TODAY, minutes: 21 * 60 })).toBe(true);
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

function trade(over: Partial<ApiCongressTrade> = {}): ApiCongressTrade {
	return {
		id: 'H-1#0',
		chamber: 'house',
		filing: 'H-1',
		url: 'https://example.invalid/1.pdf',
		filer: 'Suzan K. DelBene',
		member: 'D000617',
		filed: '2026-12-01',
		traded: '2026-11-06',
		kind: 'sale',
		band: 6,
		amount: '$1,000,001 - $5,000,000',
		asset: 'Microsoft Corporation (MSFT) [ST]',
		symbol: 'MSFT',
		...over
	};
}

function feed(trades: ApiCongressTrade[], over: Partial<ApiPoliticians> = {}): ApiPoliticians {
	return {
		window: '14D',
		today: TODAY,
		since: '2026-11-20',
		trades,
		members: {
			D000617: { id: 'D000617', name: 'Suzan K. DelBene', party: 'D', chamber: 'house', state: 'WA', district: 1 },
			T000490: { id: 'T000490', name: 'David J. Taylor', party: 'R', chamber: 'house', state: 'OH', district: 2 }
		},
		chambers: { house: { state: 'ok' }, senate: { state: 'absent' } },
		durable: true,
		at: 0,
		...over
	} as ApiPoliticians;
}

describe('congressPost', () => {
	it('words the largest fresh stock trade', () => {
		const small = trade({ id: 'H-2#0', filing: 'H-2', member: 'T000490', band: 2, symbol: 'AAPL' });
		const p = congressPost(feed([small, trade()]), empty, TODAY) as Post;
		expect(p.text).toBe('Rep. Suzan K. DelBene (D-WA) sold $1M–$5M of $MSFT on November 6 and disclosed it December 1, 25 days later.');
		expect(p.reply).toBe('Every trade Suzan K. DelBene has filed, WA-1: https://meridianstock.app/politicians/D000617');
		expect(p.card).toBeUndefined();
		expect(p).toMatchObject({ key: 'congress:H-1#0', member: 'D000617', filing: 'H-1' });
	});
	it('says whose trade a spouse’s is, and words the top bands', () => {
		const p = congressPost(feed([trade({ owner: 'spouse', kind: 'purchase', band: 10 })]), empty, TODAY) as Post;
		expect(p.text.startsWith('Rep. Suzan K. DelBene (D-WA)’s spouse bought over $1M of $MSFT')).toBe(true);
		expect(amountWords({ band: 9, amount: '' })).toBe('over $50M');
		expect(amountWords({ amount: '$12,000' })).toBe('$12,000');
	});
	it('skips stale, unresolved, exchanged and already-posted trades', () => {
		const stale = trade({ filed: '2026-11-25' });
		const noSymbol = trade({ id: 'H-3#0', filing: 'H-3', symbol: undefined });
		const exchange = trade({ id: 'H-4#0', filing: 'H-4', kind: 'exchange' });
		const small = trade({ id: 'H-5#0', filing: 'H-5', band: 1 });
		expect(isSkip(congressPost(feed([stale, noSymbol, exchange, small]), empty, TODAY))).toBe(true);
		const done: PostState = { posts: [{ key: 'congress:H-1#0', kind: 'congress', date: '2026-12-02', at: 0, filing: 'H-1' }] };
		expect(isSkip(congressPost(feed([trade(), trade({ id: 'H-1#1' })]), done, TODAY))).toBe(true);
	});
	it('posts no member twice in a day, and nothing when the House read is not ok', () => {
		const today: PostState = { posts: [{ key: 'congress:H-9#0', kind: 'congress', date: TODAY, at: 0, member: 'D000617', filing: 'H-9' }] };
		expect(isSkip(congressPost(feed([trade()]), today, TODAY))).toBe(true);
		const failed = feed([trade()], { chambers: { house: { state: 'failed' }, senate: { state: 'absent' } } });
		expect(isSkip(congressPost(failed, empty, TODAY))).toBe(true);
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
