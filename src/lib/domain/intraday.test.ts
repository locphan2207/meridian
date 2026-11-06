import { describe, expect, it } from 'vitest';
import {
	FULL_SESSION_BUCKETS,
	baseOf,
	basesOf,
	POPULATION_CAP,
	RECENT_CAP,
	bucketCount,
	closeMinuteOf,
	downsample,
	easternInstant,
	easternOf,
	easternStamp,
	marketToday,
	expiryOf,
	mergeSession,
	newestSessions,
	noteRecent,
	packSession,
	planPopulation,
	rebase,
	sessionOver,
	sessionPoints,
	stillToRead,
	unbased,
	unpackSession,
	type SessionPack
} from './intraday';

/** Five-minute bars for one session, as `nasdaq.intraday` returns them. */
function fiveMinute(date: string, closeMinute = 960, px = (m: number) => 100 + (m - 570) / 100) {
	const out: { date: string; close: number }[] = [];
	for (let m = 570; m < closeMinute; m += 5) {
		out.push({ date: new Date(easternInstant(date, m)).toISOString(), close: px(m) });
	}
	return out;
}

describe('the exchange clock', () => {
	it('reads summer and winter sessions on their own offsets', () => {
		// 2026's clocks change on Sunday 1 November.
		expect(new Date(easternInstant('2026-10-30', 570)).toISOString()).toBe('2026-10-30T13:30:00.000Z');
		expect(new Date(easternInstant('2026-11-02', 570)).toISOString()).toBe('2026-11-02T14:30:00.000Z');
		expect(easternOf(Date.parse('2026-11-02T14:30:00Z'))).toEqual({ date: '2026-11-02', minutes: 570 });
	});

	it('writes timestamps with the exchange offset in force that day', () => {
		expect(easternStamp(easternInstant('2026-10-30', 570))).toBe('2026-10-30T09:30:00-04:00');
		expect(easternStamp(easternInstant('2026-11-02', 945))).toBe('2026-11-02T15:45:00-05:00');
		expect(Date.parse(easternStamp(easternInstant('2026-11-02', 945)))).toBe(easternInstant('2026-11-02', 945));
	});

	it('believes only an early close', () => {
		expect(closeMinuteOf(undefined)).toBe(960);
		expect(closeMinuteOf(780)).toBe(780);
		expect(closeMinuteOf(1200)).toBe(960);
		expect(closeMinuteOf(500)).toBe(960);
		expect(bucketCount(960)).toBe(26);
		expect(bucketCount(780)).toBe(14);
	});

	it('waits for the close to settle before a session counts as over', () => {
		const close = easternInstant('2026-10-30', 960);
		expect(sessionOver('2026-10-30', 960, close + 5 * 60_000)).toBe(false);
		expect(sessionOver('2026-10-30', 960, close + 20 * 60_000)).toBe(true);
		// A half-day is over at 13:10, not 16:10.
		expect(sessionOver('2026-11-27', 780, easternInstant('2026-11-27', 800))).toBe(true);
	});
});

describe('downsample', () => {
	it('keeps the close of each fifteen-minute bucket — 26 a session', () => {
		const s = downsample(fiveMinute('2026-10-30'))!;
		expect(s.date).toBe('2026-10-30');
		expect(s.closes).toHaveLength(FULL_SESSION_BUCKETS);
		// The 09:30 bucket's close is the 09:40 bar's.
		expect(s.closes[0]).toBeCloseTo(100.1);
		// The last is the 15:55 bar's.
		expect(s.closes[25]).toBeCloseTo(100 + (955 - 570) / 100);
	});

	it('stamps each bucket at its start, across a daylight-saving change', () => {
		for (const date of ['2026-10-30', '2026-11-02']) {
			const points = sessionPoints(downsample(fiveMinute(date))!);
			expect(points).toHaveLength(26);
			expect(easternOf(points[0].at)).toEqual({ date, minutes: 570 });
			expect(easternOf(points[25].at)).toEqual({ date, minutes: 945 });
		}
	});

	it('leaves a bucket nobody traded in empty, never carried forward', () => {
		const bars = fiveMinute('2026-10-30').filter((b) => {
			const m = easternOf(Date.parse(b.date)).minutes;
			return m < 600 || m >= 615;
		});
		const s = downsample(bars)!;
		expect(s.closes[2]).toBeNull();
		expect(s.closes[1]).not.toBeNull();
		expect(sessionPoints(s)).toHaveLength(25);
	});

	it('stores a half-day as what the session had, and drops what came after its close', () => {
		// The feed's bars run to 16:00; the session closed at 13:00.
		const s = downsample(fiveMinute('2026-11-27'), 780)!;
		expect(s.closeMinute).toBe(780);
		expect(s.closes).toHaveLength(14);
		expect(s.closes[13]).toBeCloseTo(100 + (775 - 570) / 100);
	});

	it('drops extended hours and keeps only the session being served', () => {
		const pre = { date: new Date(easternInstant('2026-10-30', 500)).toISOString(), close: 1 };
		const yesterday = fiveMinute('2026-10-29', 960, () => 50);
		const s = downsample([pre, ...yesterday, ...fiveMinute('2026-10-30')])!;
		expect(s.date).toBe('2026-10-30');
		expect(s.closes.every((c) => c !== null && c > 99)).toBe(true);
	});

	it('is nothing for no bars, and for bars outside the session', () => {
		expect(downsample([])).toBeNull();
		expect(downsample([{ date: new Date(easternInstant('2026-10-30', 500)).toISOString(), close: 1 }])).toBeNull();
	});
});

describe('the stored session', () => {
	const pack = (rows: SessionPack['rows'], gaps: string[] = [], date = '2026-10-30'): SessionPack => ({
		date,
		closeMinute: 960,
		rows,
		gaps,
		collectedAt: 1,
		expireAt: expiryOf(date)
	});
	const closes = (base: number) => Array.from({ length: 26 }, (_, i) => (i === 3 ? null : base + i / 10));

	it('round-trips through the packed form, empty buckets included', () => {
		const p = pack({ AAPL: closes(270), 'BRK.B': closes(480) }, ['XYZ']);
		const packed = packSession(p);
		expect(packed.rows[0].startsWith('AAPL 270 270.1 270.2 - ')).toBe(true);
		expect(unpackSession(JSON.parse(JSON.stringify(packed)))).toEqual(p);
	});

	it('drops a row it cannot read whole, rather than drawing half a session', () => {
		const packed = packSession(pack({ AAPL: closes(270) }));
		const raw = { ...packed, rows: [...packed.rows, 'MSFT 1 2 3', 'NVDA ' + Array(26).fill('x').join(' ')] };
		expect(Object.keys(unpackSession(raw)!.rows)).toEqual(['AAPL']);
		expect(unpackSession({ ...packed, interval: 5 })).toBeNull();
		expect(unpackSession({ rows: [] })).toBeNull();
	});

	it('adds on a rerun, and a failed retry never erases an earlier read', () => {
		const first = pack({ AAPL: closes(270) }, ['MSFT']);
		const retry = pack({ MSFT: closes(500) }, ['AAPL', 'NVDA']);
		const merged = mergeSession(first, retry);
		expect(Object.keys(merged.rows).sort()).toEqual(['AAPL', 'MSFT']);
		expect(merged.rows.AAPL).toEqual(first.rows.AAPL);
		expect(merged.gaps).toEqual(['NVDA']);
		// Idempotent: the same run again is the same document.
		expect(mergeSession(merged, retry)).toEqual(merged);
		expect(() => mergeSession(first, pack({}, [], '2026-10-29'))).toThrow();
	});

	it('round-trips bases, and a document without them unpacks exactly as before', () => {
		const plain = pack({ AAPL: closes(270), 'BRK.B': closes(480) }, ['XYZ']);
		const packedPlain = packSession(plain);
		expect('bases' in packedPlain).toBe(false);
		expect(unpackSession(JSON.parse(JSON.stringify(packedPlain)))).toEqual(plain);
		expect('bases' in unpackSession(packedPlain)!).toBe(false);

		const based: SessionPack = { ...plain, bases: { AAPL: { prev: 349.51, close: 344.17 } } };
		const packed = packSession(based);
		expect(packed.bases).toEqual(['AAPL 349.51 344.17']);
		// The rows are the same strings either way: an old reader reads them unchanged.
		expect(packed.rows).toEqual(packedPlain.rows);
		expect(unpackSession(JSON.parse(JSON.stringify(packed)))).toEqual(based);
		// An empty set of bases is no field at all.
		expect('bases' in packSession({ ...plain, bases: {} })).toBe(false);
	});

	it('drops a base it cannot read, or one that names no stored row', () => {
		const packed = packSession(pack({ AAPL: closes(270), MSFT: closes(500) }));
		const raw = {
			...packed,
			bases: ['AAPL 349.51 344.17', 'MSFT 0 501', 'NVDA 200 201', 'BAD 1', 7, 'MSFT x 2']
		};
		expect(unpackSession(raw)!.bases).toEqual({ AAPL: { prev: 349.51, close: 344.17 } });
		expect('bases' in unpackSession({ ...packed, bases: ['NVDA 200 201'] })!).toBe(false);
		expect('bases' in unpackSession({ ...packed, bases: 'AAPL 1 2' })!).toBe(false);
	});

	it('fills bases on a rerun, replaces one with a later read, and never removes one', () => {
		const first: SessionPack = {
			...pack({ AAPL: closes(270), MSFT: closes(500), NVDA: closes(200) }),
			bases: { AAPL: { prev: 349.51, close: 344.17 }, NVDA: { prev: 200, close: 201 } }
		};
		const retry: SessionPack = {
			...pack({}),
			bases: { AAPL: { prev: 349.51, close: 344.2 }, MSFT: { prev: 500, close: 505 }, XYZ: { prev: 1, close: 2 } }
		};
		const merged = mergeSession(first, retry);
		expect(merged.bases).toEqual({
			// Replaced by the later read of the same session's close.
			AAPL: { prev: 349.51, close: 344.2 },
			// Filled.
			MSFT: { prev: 500, close: 505 },
			// No later read: kept.
			NVDA: { prev: 200, close: 201 }
		});
		expect(merged.rows).toEqual(first.rows);
		expect(mergeSession(merged, retry)).toEqual(merged);
		// Neither side has any: the field stays absent.
		expect('bases' in mergeSession(pack({ AAPL: closes(1) }), pack({}))).toBe(false);
	});

	it('writes only the bases that are new or differ from what is stored', () => {
		const prior: SessionPack = {
			...pack({ AAPL: closes(1), MSFT: closes(2), NVDA: closes(3) }),
			bases: { AAPL: { prev: 349.51, close: 344.17 }, NVDA: { prev: 200, close: 201 } }
		};
		expect(
			rebase(prior, {
				AAPL: { prev: 349.51, close: 343.9 },
				MSFT: { prev: 500, close: 505 },
				NVDA: { prev: 200, close: 201 }
			})
		).toEqual({ AAPL: { prev: 349.51, close: 343.9 }, MSFT: { prev: 500, close: 505 } });
		expect(rebase(prior, {})).toEqual({});
		expect(rebase(null, { AAPL: { prev: 1, close: 2 } })).toEqual({ AAPL: { prev: 1, close: 2 } });
	});

	it('names the stored rows still without a base', () => {
		const p: SessionPack = { ...pack({ AAPL: closes(1), MSFT: closes(2) }), bases: { AAPL: { prev: 1, close: 2 } } };
		expect(unbased(['AAPL', 'MSFT', 'MSFT', 'NVDA'], p)).toEqual(['MSFT', 'NVDA']);
		expect(unbased(['AAPL'], null)).toEqual(['AAPL']);
		expect(basesOf(p)).toEqual(new Map([['AAPL', { prev: 1, close: 2 }]]));
		expect(basesOf(pack({})).size).toBe(0);
	});

	it('expires ten calendar days after the session', () => {
		expect(new Date(expiryOf('2026-10-30')).toISOString()).toBe('2026-11-09T00:00:00.000Z');
	});
});

describe('the population', () => {
	it('reads the funds first, then the index by weight, then recent names, once each', () => {
		const out = planPopulation({ funds: ['SPY', 'QQQ'], members: ['AAPL', 'NVDA', 'SPY'], recent: ['pltr', 'AAPL'] });
		expect(out).toEqual(['SPY', 'QQQ', 'AAPL', 'NVDA', 'PLTR']);
	});

	it('cuts from the least recent request, never the funds', () => {
		const members = Array.from({ length: 600 }, (_, i) => `M${i}`);
		const recent = Array.from({ length: 100 }, (_, i) => `R${i}`);
		const out = planPopulation({ funds: ['SPY'], members, recent });
		expect(out).toHaveLength(POPULATION_CAP);
		expect(out[0]).toBe('SPY');
		expect(out.at(-1)).toBe('R18');
	});

	it('reads only the names a session does not already hold', () => {
		const prior: SessionPack = {
			date: '2026-10-30',
			closeMinute: 960,
			rows: { SPY: [] },
			gaps: ['AAPL'],
			collectedAt: 0,
			expireAt: 0
		};
		expect(stillToRead(['SPY', 'AAPL', 'MSFT'], prior)).toEqual(['AAPL', 'MSFT']);
		expect(stillToRead(['SPY'], null)).toEqual(['SPY']);
	});
});

describe('recently requested', () => {
	it('keeps the newest day per name, newest first, for a week', () => {
		const list = noteRecent(
			[
				{ symbol: 'PLTR', day: '2026-10-20' },
				{ symbol: 'HOOD', day: '2026-10-28' }
			],
			[
				{ symbol: 'hood', day: '2026-10-30' },
				{ symbol: 'SOFI', day: '2026-10-29' }
			],
			'2026-10-30'
		);
		expect(list).toEqual([
			{ symbol: 'HOOD', day: '2026-10-30' },
			{ symbol: 'SOFI', day: '2026-10-29' }
		]);
	});

	it('is capped', () => {
		const many = Array.from({ length: RECENT_CAP + 30 }, (_, i) => ({ symbol: `S${i}`, day: '2026-10-30' }));
		expect(noteRecent([], many, '2026-10-30')).toHaveLength(RECENT_CAP);
	});
});

describe('choosing the newest sessions in code', () => {
	// The Firestore driver lists the collection unordered, so the order and the
	// limit are decided here, not by a query that would need a manual index.
	const pack = (date: string, expireAt: number) => ({ date, expireAt }) as unknown as SessionPack;
	const now = 1_000;

	it('returns the newest first, whatever order the store listed them in', () => {
		const packs = [pack('2026-10-27', 2000), pack('2026-10-30', 2000), pack('2026-10-28', 2000)];
		expect(newestSessions(packs, now, 6).map((p) => p.date)).toEqual([
			'2026-10-30',
			'2026-10-28',
			'2026-10-27'
		]);
	});

	it('drops an expired session before it counts against the limit', () => {
		const packs = [pack('2026-10-30', 500), pack('2026-10-29', 2000), pack('2026-10-28', 2000)];
		expect(newestSessions(packs, now, 2).map((p) => p.date)).toEqual(['2026-10-29', '2026-10-28']);
	});
});

describe('marketToday', () => {
	const at = (iso: string) => marketToday(Date.parse(iso));

	it('is the New York date in the evening, when UTC has already turned over (EST)', () => {
		expect(at('2026-11-05T23:30:00Z')).toBe('2026-11-05'); // 18:30 EST
		expect(at('2026-11-06T04:30:00Z')).toBe('2026-11-05'); // 23:30 EST
		expect(at('2026-11-06T05:30:00Z')).toBe('2026-11-06'); // 00:30 EST
	});

	it('does the same in summer (EDT, UTC−4)', () => {
		expect(at('2026-07-15T23:30:00Z')).toBe('2026-07-15'); // 19:30 EDT
		expect(at('2026-07-16T03:30:00Z')).toBe('2026-07-15'); // 23:30 EDT
		expect(at('2026-07-16T04:30:00Z')).toBe('2026-07-16'); // 00:30 EDT
	});
});

describe('bases', () => {
	const close = { basis: 'close' as const, px: 344.17, change: -5.34, closeDate: '2026-11-05' };

	it('is the store’s close and the close less its change, when dated to the session', () => {
		expect(baseOf(close, '2026-11-05')).toEqual({ prev: 349.51, close: 344.17 });
		// No float noise from the subtraction.
		expect(baseOf({ ...close, px: 0.3, change: 0.1 }, '2026-11-05')).toEqual({ prev: 0.2, close: 0.3 });
	});

	it('is absent for another session’s close, an undated one, a live price or a close with no move', () => {
		expect(baseOf(close, '2026-11-04')).toBeUndefined();
		expect(baseOf({ ...close, closeDate: undefined }, '2026-11-05')).toBeUndefined();
		expect(baseOf({ ...close, basis: 'live' }, '2026-11-05')).toBeUndefined();
		expect(baseOf({ ...close, change: undefined }, '2026-11-05')).toBeUndefined();
		expect(baseOf(undefined, '2026-11-05')).toBeUndefined();
		expect(baseOf({ ...close, change: 344.17 }, '2026-11-05')).toBeUndefined();
	});
});
