import { describe, expect, it } from 'vitest';
import { easternInstant, easternOf } from './intraday';
import {
	isEasternWeekday,
	isMarketWarmWindow,
	needsSocialCatchup,
	nextIntradayRunAt,
	nextNewsRunAt,
	nextPoliticiansRunAt,
	nextSocialRunAt,
	shouldCatchupIntraday,
	socialHourKey
} from './jobSchedule';

describe('isEasternWeekday & isMarketWarmWindow', () => {
	it('matches weekdays 09:00–16:59 America/New_York in EST (winter)', () => {
		// 2026-01-15 is a Thursday (EST = UTC-5)
		expect(isMarketWarmWindow(Date.parse('2026-01-15T13:59:59.999Z'))).toBe(false); // 08:59:59.999 EST
		expect(isMarketWarmWindow(Date.parse('2026-01-15T14:00:00.000Z'))).toBe(true); // 09:00:00.000 EST
		expect(isMarketWarmWindow(Date.parse('2026-01-15T17:30:00.000Z'))).toBe(true); // 12:30 EST
		expect(isMarketWarmWindow(Date.parse('2026-01-15T21:59:59.999Z'))).toBe(true); // 16:59:59.999 EST
		expect(isMarketWarmWindow(Date.parse('2026-01-15T22:00:00.000Z'))).toBe(false); // 17:00:00.000 EST
	});

	it('matches weekdays 09:00–16:59 America/New_York in EDT (summer)', () => {
		// 2026-07-15 is a Wednesday (EDT = UTC-4)
		expect(isMarketWarmWindow(Date.parse('2026-07-15T12:59:59.999Z'))).toBe(false); // 08:59:59.999 EDT
		expect(isMarketWarmWindow(Date.parse('2026-07-15T13:00:00.000Z'))).toBe(true); // 09:00:00.000 EDT
		expect(isMarketWarmWindow(Date.parse('2026-07-15T20:59:59.999Z'))).toBe(true); // 16:59:59.999 EDT
		expect(isMarketWarmWindow(Date.parse('2026-07-15T21:00:00.000Z'))).toBe(false); // 17:00:00.000 EDT
	});

	it('excludes Saturday and Sunday even during 09:00–16:59 ET', () => {
		// 2026-01-17 Saturday, 2026-01-18 Sunday
		expect(isEasternWeekday(easternInstant('2026-01-16', 12 * 60))).toBe(true);
		expect(isEasternWeekday(easternInstant('2026-01-17', 12 * 60))).toBe(false);
		expect(isEasternWeekday(easternInstant('2026-01-18', 12 * 60))).toBe(false);
		expect(isEasternWeekday(easternInstant('2026-01-19', 12 * 60))).toBe(true);

		expect(isMarketWarmWindow(easternInstant('2026-01-17', 12 * 60))).toBe(false);
		expect(isMarketWarmWindow(easternInstant('2026-01-18', 12 * 60))).toBe(false);
	});

	it('handles UTC date ahead of Eastern date on Friday evening', () => {
		// Friday 2026-01-16 20:30 EST = Saturday 2026-01-17T01:30:00Z
		const friEvening = Date.parse('2026-01-17T01:30:00Z');
		expect(isEasternWeekday(friEvening)).toBe(true);
		expect(isMarketWarmWindow(friEvening)).toBe(false);
	});

	it('tracks spring-forward and fall-back DST boundaries accurately', () => {
		// Monday after spring-forward (2026-03-09, EDT = UTC-4)
		expect(isMarketWarmWindow(Date.parse('2026-03-09T12:59:59.999Z'))).toBe(false);
		expect(isMarketWarmWindow(Date.parse('2026-03-09T13:00:00.000Z'))).toBe(true);
		expect(isMarketWarmWindow(Date.parse('2026-03-09T20:59:59.999Z'))).toBe(true);
		expect(isMarketWarmWindow(Date.parse('2026-03-09T21:00:00.000Z'))).toBe(false);

		// Monday after fall-back (2026-11-02, EST = UTC-5)
		expect(isMarketWarmWindow(Date.parse('2026-11-02T13:59:59.999Z'))).toBe(false);
		expect(isMarketWarmWindow(Date.parse('2026-11-02T14:00:00.000Z'))).toBe(true);
		expect(isMarketWarmWindow(Date.parse('2026-11-02T21:59:59.999Z'))).toBe(true);
		expect(isMarketWarmWindow(Date.parse('2026-11-02T22:00:00.000Z'))).toBe(false);
	});
});

describe('nextSocialRunAt', () => {
	it('advances strictly to the next top-of-hour UTC across exact boundaries and day rollover', () => {
		expect(nextSocialRunAt(Date.parse('2026-05-10T14:00:00.000Z'))).toBe(
			Date.parse('2026-05-10T15:00:00.000Z')
		);
		expect(nextSocialRunAt(Date.parse('2026-05-10T14:00:00.001Z'))).toBe(
			Date.parse('2026-05-10T15:00:00.000Z')
		);
		expect(nextSocialRunAt(Date.parse('2026-05-10T13:59:59.999Z'))).toBe(
			Date.parse('2026-05-10T14:00:00.000Z')
		);
		expect(nextSocialRunAt(Date.parse('2026-12-31T23:30:00.000Z'))).toBe(
			Date.parse('2027-01-01T00:00:00.000Z')
		);
	});
});

describe('nextNewsRunAt', () => {
	it('advances strictly through :05, :20, :35, :50 UTC and rolls over to next hour :05', () => {
		expect(nextNewsRunAt(Date.parse('2026-05-10T14:00:00.000Z'))).toBe(
			Date.parse('2026-05-10T14:05:00.000Z')
		);
		expect(nextNewsRunAt(Date.parse('2026-05-10T14:04:59.999Z'))).toBe(
			Date.parse('2026-05-10T14:05:00.000Z')
		);
		expect(nextNewsRunAt(Date.parse('2026-05-10T14:05:00.000Z'))).toBe(
			Date.parse('2026-05-10T14:20:00.000Z')
		);
		expect(nextNewsRunAt(Date.parse('2026-05-10T14:20:00.000Z'))).toBe(
			Date.parse('2026-05-10T14:35:00.000Z')
		);
		expect(nextNewsRunAt(Date.parse('2026-05-10T14:35:00.000Z'))).toBe(
			Date.parse('2026-05-10T14:50:00.000Z')
		);
		expect(nextNewsRunAt(Date.parse('2026-05-10T14:50:00.000Z'))).toBe(
			Date.parse('2026-05-10T15:05:00.000Z')
		);
		expect(nextNewsRunAt(Date.parse('2026-05-10T23:55:00.000Z'))).toBe(
			Date.parse('2026-05-11T00:05:00.000Z')
		);
	});
});

describe('nextIntradayRunAt', () => {
	it('schedules 16:20 and 20:20 America/New_York on weekdays with strict > boundary', () => {
		// Thursday 2026-01-15 (EST = UTC-5)
		const at1620 = Date.parse('2026-01-15T21:20:00.000Z');
		const at2020 = Date.parse('2026-01-16T01:20:00.000Z');
		const fri1620 = Date.parse('2026-01-16T21:20:00.000Z');

		expect(nextIntradayRunAt(at1620 - 1)).toBe(at1620);
		expect(nextIntradayRunAt(at1620)).toBe(at2020);
		expect(nextIntradayRunAt(at2020 - 1)).toBe(at2020);
		expect(nextIntradayRunAt(at2020)).toBe(fri1620);
	});

	it('skips weekends from Friday 20:20 ET to Monday 16:20 ET', () => {
		const fri2020 = easternInstant('2026-01-16', 20 * 60 + 20);
		const mon1620 = easternInstant('2026-01-19', 16 * 60 + 20);

		expect(nextIntradayRunAt(fri2020)).toBe(mon1620);
		expect(nextIntradayRunAt(easternInstant('2026-01-17', 10 * 60))).toBe(mon1620);
		expect(nextIntradayRunAt(easternInstant('2026-01-18', 18 * 60))).toBe(mon1620);
	});

	it('follows America/New_York across spring-forward and fall-back DST weekends', () => {
		// Spring-forward: Sun 2026-03-08 switches EST (-5) -> EDT (-4)
		// Fri 2026-03-06 20:20 EST = 2026-03-07T01:20:00Z
		// Mon 2026-03-09 16:20 EDT = 2026-03-09T20:20:00Z (67h gap, not 68h)
		const friBeforeSpring = Date.parse('2026-03-07T01:20:00.000Z');
		const monAfterSpring = nextIntradayRunAt(friBeforeSpring);
		expect(monAfterSpring).toBe(Date.parse('2026-03-09T20:20:00.000Z'));
		expect(monAfterSpring - friBeforeSpring).toBe(67 * 3_600_000);
		expect(easternOf(monAfterSpring)).toEqual({ date: '2026-03-09', minutes: 16 * 60 + 20 });

		// Fall-back: Sun 2026-11-01 switches EDT (-4) -> EST (-5)
		// Fri 2026-10-30 20:20 EDT = 2026-10-31T00:20:00Z
		// Mon 2026-11-02 16:20 EST = 2026-11-02T21:20:00Z (69h gap, not 68h)
		const friBeforeFall = Date.parse('2026-10-31T00:20:00.000Z');
		const monAfterFall = nextIntradayRunAt(friBeforeFall);
		expect(monAfterFall).toBe(Date.parse('2026-11-02T21:20:00.000Z'));
		expect(monAfterFall - friBeforeFall).toBe(69 * 3_600_000);
		expect(easternOf(monAfterFall)).toEqual({ date: '2026-11-02', minutes: 16 * 60 + 20 });
	});
});

describe('nextPoliticiansRunAt', () => {
	it('schedules 08:20 and 20:20 America/New_York every day including weekends', () => {
		// Saturday 2026-01-17 (EST = UTC-5)
		const sat0820 = Date.parse('2026-01-17T13:20:00.000Z');
		const sat2020 = Date.parse('2026-01-18T01:20:00.000Z');
		const sun0820 = Date.parse('2026-01-18T13:20:00.000Z');

		expect(nextPoliticiansRunAt(sat0820 - 1)).toBe(sat0820);
		expect(nextPoliticiansRunAt(sat0820)).toBe(sat2020);
		expect(nextPoliticiansRunAt(sat2020)).toBe(sun0820);
	});

	it('handles 11h spring-forward and 13h fall-back overnight gaps in America/New_York', () => {
		// Spring-forward: Sat 2026-03-07 20:20 EST (01:20Z) -> Sun 2026-03-08 08:20 EDT (12:20Z) = 11h
		const satSpring = Date.parse('2026-03-08T01:20:00.000Z');
		const sunSpring = nextPoliticiansRunAt(satSpring);
		expect(sunSpring).toBe(Date.parse('2026-03-08T12:20:00.000Z'));
		expect(sunSpring - satSpring).toBe(11 * 3_600_000);
		expect(easternOf(sunSpring)).toEqual({ date: '2026-03-08', minutes: 8 * 60 + 20 });

		// Fall-back: Sat 2026-10-31 20:20 EDT (00:20Z) -> Sun 2026-11-01 08:20 EST (13:20Z) = 13h
		const satFall = Date.parse('2026-11-01T00:20:00.000Z');
		const sunFall = nextPoliticiansRunAt(satFall);
		expect(sunFall).toBe(Date.parse('2026-11-01T13:20:00.000Z'));
		expect(sunFall - satFall).toBe(13 * 3_600_000);
		expect(easternOf(sunFall)).toEqual({ date: '2026-11-01', minutes: 8 * 60 + 20 });
	});
});

describe('startup catch-up predicates', () => {
	it('socialHourKey and needsSocialCatchup detect missing vs already-collected UTC hours', () => {
		const now = Date.parse('2026-05-10T14:23:15.000Z');
		expect(socialHourKey(now)).toBe('2026-05-10T14');

		expect(needsSocialCatchup(null, now)).toBe(true);
		expect(needsSocialCatchup(undefined, now)).toBe(true);
		expect(needsSocialCatchup(Number.NaN, now)).toBe(true);
		expect(needsSocialCatchup(Date.parse('2026-05-10T13:00:00.000Z'), now)).toBe(true);
		expect(needsSocialCatchup(Date.parse('2026-05-10T13:59:59.999Z'), now)).toBe(true);

		expect(needsSocialCatchup(Date.parse('2026-05-10T14:00:00.000Z'), now)).toBe(false);
		expect(needsSocialCatchup(Date.parse('2026-05-10T14:15:00.000Z'), now)).toBe(false);
	});

	it('shouldCatchupIntraday triggers only on weekdays at or after 16:20 ET (before midnight ET)', () => {
		// Thursday 2026-01-15 (EST = UTC-5)
		expect(shouldCatchupIntraday(easternInstant('2026-01-15', 0))).toBe(false);
		expect(shouldCatchupIntraday(easternInstant('2026-01-15', 16 * 60 + 19))).toBe(false);
		expect(shouldCatchupIntraday(easternInstant('2026-01-15', 16 * 60 + 20))).toBe(true);
		expect(shouldCatchupIntraday(easternInstant('2026-01-15', 20 * 60 + 20))).toBe(true);
		expect(shouldCatchupIntraday(easternInstant('2026-01-15', 23 * 60 + 59))).toBe(true);

		// Saturday & Sunday after 16:20 ET must NOT catch up
		expect(shouldCatchupIntraday(easternInstant('2026-01-17', 17 * 60))).toBe(false);
		expect(shouldCatchupIntraday(easternInstant('2026-01-18', 17 * 60))).toBe(false);

		// DST summer weekday (2026-07-15 EDT = UTC-4): 16:20 EDT = 20:20Z
		expect(shouldCatchupIntraday(Date.parse('2026-07-15T20:19:59.999Z'))).toBe(false);
		expect(shouldCatchupIntraday(Date.parse('2026-07-15T20:20:00.000Z'))).toBe(true);
	});
});
