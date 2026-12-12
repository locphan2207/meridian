import { describe, expect, it } from 'vitest';
import { extendedAsOf, extendedStamp, intervalWords, priceStamp, stampParts } from './priceStamp';

// 2026-11-05 19:32:05 UTC — 14:32:05 in New York, 11:32:05 in Los Angeles.
const AT = Date.UTC(2026, 10, 5, 19, 32, 5);
const LA = { timeZone: 'America/Los_Angeles', locale: 'en-US' };

describe('intervalWords', () => {
	it('says whole minutes as minutes and the rest as seconds', () => {
		expect(intervalWords(20_000)).toBe('20s');
		expect(intervalWords(300_000)).toBe('5 min');
		expect(intervalWords(90_000)).toBe('90s');
	});
});

describe('priceStamp', () => {
	it('states a fast-tier price on the reader’s clock, with seconds and the cadence', () => {
		expect(priceStamp({ at: AT, now: AT + 5_000, basis: 'live', refreshMs: 20_000, ...LA })?.text).toBe(
			'As of 11:32:05 AM PST · refreshes every 20s'
		);
	});

	it('is the reader’s zone, not the exchange’s', () => {
		const s = priceStamp({ at: AT, now: AT, basis: 'live', refreshMs: 20_000, timeZone: 'Asia/Tokyo', locale: 'en-GB' });
		expect(s?.text).toBe('As of 4:32:05 GMT+9 · refreshes every 20s');
	});

	it('drops the seconds for a five-minute name', () => {
		expect(priceStamp({ at: AT, now: AT, basis: 'live', refreshMs: 300_000, ...LA })?.text).toBe(
			'As of 11:32 AM PST · refreshes every 5 min'
		);
	});

	it('takes the cadence from the server, whatever it is', () => {
		expect(priceStamp({ at: AT, now: AT, basis: 'live', refreshMs: 30_000, ...LA })?.text).toMatch(/every 30s$/);
	});

	it('adds the date when the reading is not from the reader’s today', () => {
		const now = AT + 13 * 3_600_000; // 00:32 the next day in Los Angeles
		expect(priceStamp({ at: AT, now, basis: 'live', refreshMs: 300_000, ...LA })?.text).toBe(
			'As of Nov 5, 11:32 AM PST · refreshes every 5 min'
		);
	});

	it('promises no cadence for a name outside the store', () => {
		expect(priceStamp({ at: AT, now: AT, basis: 'live', ...LA })?.text).toBe('As of 11:32 AM PST');
	});

	it('names the close’s session outside it, never a refresh', () => {
		const s = priceStamp({ at: AT, now: AT, basis: 'close', closeDate: '2026-11-04', refreshMs: 20_000, ...LA });
		expect(s?.text).toBe('Close · Wed, Nov 4');
		expect(s?.text).not.toMatch(/refresh/);
	});

	it('keeps the session date a calendar date in any zone', () => {
		const s = priceStamp({ at: AT, now: AT, basis: 'close', closeDate: '2026-11-04', timeZone: 'Pacific/Kiritimati', locale: 'en-US' });
		expect(s?.text).toBe('Close · Wed, Nov 4');
	});

	it('falls back to the reading time when the close is undated', () => {
		expect(priceStamp({ at: AT, now: AT, basis: 'close', ...LA })?.text).toBe('Close · as of 11:32 AM PST');
	});

	it('draws nothing without a time', () => {
		expect(priceStamp({ at: undefined, now: AT, basis: 'live', refreshMs: 20_000, ...LA })).toBeUndefined();
		expect(priceStamp({ at: Number.NaN, now: AT, basis: 'live', ...LA })).toBeUndefined();
	});

	it('never says delayed and never counts down', () => {
		const s = priceStamp({ at: AT, now: AT, basis: 'live', refreshMs: 20_000, ...LA })!;
		expect(`${s.text} ${s.title}`).not.toMatch(/delayed|next refresh in/i);
	});
});

describe('extendedStamp', () => {
	// 2026-11-06 00:19 UTC — 19:19 in New York, 16:19 in Los Angeles, on the 5th.
	const TRADED = Date.UTC(2026, 10, 6, 0, 19, 30);
	const NOW = TRADED + 15 * 60_000;

	it('states the trade’s time on the reader’s clock and the slower of the two clocks', () => {
		expect(
			extendedStamp({ session: 'post', tradedAt: TRADED, now: NOW, refreshMs: 60_000, pollMs: 20_000, ...LA })?.text
		).toBe('4:19 PM PST · refreshes every 1 min');
	});

	it('says the page’s interval when it is the slower', () => {
		expect(
			extendedStamp({ session: 'pre', tradedAt: TRADED, now: NOW, refreshMs: 15_000, pollMs: 20_000, ...LA })?.text
		).toBe('4:19 PM PST · refreshes every 20s');
	});

	it('is the reader’s zone', () => {
		expect(
			extendedStamp({ session: 'post', tradedAt: TRADED, now: NOW, pollMs: 20_000, timeZone: 'America/New_York', locale: 'en-US' })
				?.text
		).toBe('7:19 PM EST · refreshes every 20s');
	});

	it('never presents a fetch time as a trade time', () => {
		const s = extendedStamp({ session: 'post', tradedAt: undefined, now: NOW, refreshMs: 60_000, pollMs: 20_000, ...LA });
		expect(s?.text).toBe('refreshes every 1 min');
		expect(s?.title).toMatch(/did not date/);
	});

	it('promises no cadence it was not given', () => {
		expect(extendedStamp({ session: 'post', tradedAt: TRADED, now: NOW, ...LA })?.text).toBe('4:19 PM PST');
		expect(extendedStamp({ session: 'post', tradedAt: undefined, now: NOW, ...LA })).toBeUndefined();
	});

	it('dates a trade from another day on the reader’s clock', () => {
		expect(
			extendedStamp({ session: 'post', tradedAt: TRADED, now: TRADED + 20 * 3_600_000, pollMs: 20_000, ...LA })?.text
		).toBe('Nov 5, 4:19 PM PST · refreshes every 20s');
	});
});

describe('the market close moves to the top bar', () => {
	it('marks a close that is the market’s own last session', () => {
		const s = priceStamp({ at: AT, now: AT, basis: 'close', closeDate: '2026-11-04', marketClose: '2026-11-04', ...LA });
		expect(s?.text).toBe('Close · Wed, Nov 4');
		expect(s?.market).toBe(true);
	});

	it('keeps a name’s own close when it is another session’s', () => {
		const s = priceStamp({ at: AT, now: AT, basis: 'close', closeDate: '2026-11-03', marketClose: '2026-11-04', ...LA });
		expect(s?.text).toBe('Close · Tue, Nov 3');
		expect(s?.market).toBeUndefined();
	});

	it('keeps it when the market’s close is not known', () => {
		expect(priceStamp({ at: AT, now: AT, basis: 'close', closeDate: '2026-11-04', ...LA })?.market).toBeUndefined();
	});

	it('never marks a live stamp', () => {
		const s = priceStamp({ at: AT, now: AT, basis: 'live', closeDate: '2026-11-04', marketClose: '2026-11-04', refreshMs: 20_000, ...LA });
		expect(s?.market).toBeUndefined();
	});
});

describe('extendedAsOf', () => {
	it('returns the bare stamp with its session, for the component to mark with an icon', () => {
		const stamp = { text: '7:19 PM PST · refreshes every 1 min', title: 'why' };
		expect(extendedAsOf('post', stamp)).toEqual({ session: 'post', text: '7:19 PM PST · refreshes every 1 min', title: 'why' });
		expect(extendedAsOf('pre', stamp).session).toBe('pre');
		expect(extendedAsOf('pre', stamp).text).not.toMatch(/Pre-market|After hours/);
	});
});

describe('stampParts', () => {
	it('cuts the line around its time, so the time alone takes the measure’s face', () => {
		const s = priceStamp({ at: AT, now: AT + 5_000, basis: 'live', refreshMs: 20_000, ...LA })!;
		expect(stampParts(s)).toEqual({ before: 'As of ', time: '11:32:05 AM PST', after: ' · refreshes every 20s' });
	});

	it('carries the extended print’s time through `extendedAsOf`', () => {
		const s = extendedStamp({ session: 'post', tradedAt: AT, now: AT, refreshMs: 60_000, pollMs: 20_000, ...LA })!;
		expect(stampParts(extendedAsOf('post', s))).toEqual({ before: '', time: '11:32 AM PST', after: ' · refreshes every 1 min' });
	});

	it('is the whole text when the line has no time', () => {
		expect(stampParts({ text: 'Close · Wed, Nov 4' })).toEqual({ before: 'Close · Wed, Nov 4', after: '' });
		expect(stampParts({ text: 'refreshes every 1 min', time: '9:00 AM' })).toEqual({ before: 'refreshes every 1 min', after: '' });
	});
});

describe('extendedStamp — the overnight print', () => {
	// 1:28 AM in New York on 11 December 2026.
	const TRADED = Date.parse('2026-12-11T01:28:00-05:00');
	const NOW = TRADED + 90_000;

	it('“1:28 AM EST · refreshes every 30s”, from Nasdaq’s quote', () => {
		const s = extendedStamp({
			session: 'night',
			tradedAt: TRADED,
			now: NOW,
			refreshMs: 30_000,
			pollMs: 20_000,
			timeZone: 'America/New_York',
			locale: 'en-US'
		});
		expect(s?.text).toBe('1:28 AM EST · refreshes every 30s');
		expect(s?.title).toBe("Last overnight trade 1:28 AM EST, from Nasdaq's quote. Re-read every 30s.");
		expect(extendedAsOf('night', s!)).toMatchObject({ session: 'night', text: s!.text });
	});

	it('the reader’s clock and zone', () => {
		expect(
			extendedStamp({ session: 'night', tradedAt: TRADED, now: NOW, refreshMs: 30_000, pollMs: 20_000, ...LA })?.text
		).toBe('10:28 PM PST · refreshes every 30s');
	});
});
