import { describe, expect, it } from 'vitest';
import { intervalWords, priceStamp } from './priceStamp';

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
