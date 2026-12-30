/**
 * Pure schedule math for the six in-process background jobs (`server/jobs.ts`).
 *
 * Replaces the six self-calling Cloud Scheduler HTTP jobs that previously hit
 * this same VM (`warm-overview`, `warm-universe`, `collect-social`,
 * `collect-news`, `collect-intraday`, `collect-politicians`). Keeps zero
 * Svelte or Node imports so every UTC boundary, `America/New_York` DST
 * transition, weekend skip, and startup catch-up predicate is unit-tested
 * directly under Vitest.
 *
 * ## Schedules (matching the original Cloud Scheduler cron specs)
 *
 * - **Market warmers** (`warm-overview`, `warm-universe`): every 60s on
 *   weekdays `09:00–16:59 America/New_York` (`*\/1 9-16 * * 1-5`).
 * - **Social chatter** (`collect-social`): top of every UTC hour (`0 * * * *`).
 * - **GDELT news** (`collect-news`): quarter-hourly UTC (`5,20,35,50 * * * *`).
 * - **Intraday 5D archive** (`collect-intraday`): `16:20` and `20:20`
 *   `America/New_York`, Mon–Fri (`20 16,20 * * 1-5`).
 * - **House PTR politicians** (`collect-politicians`): `08:20` and `20:20`
 *   `America/New_York`, daily (`20 8,20 * * *`).
 */

import { easternInstant, easternOf } from './intraday';
import { HOUR_MS, hourBucket, hourKey } from './social';

const MINUTE_MS = 60_000;

/** Cadence of the in-process market cache warmers. */
export const WARM_INTERVAL_MS = 60_000;

/** Market warmer window in `America/New_York` wall minutes (`09:00` inclusive, `17:00` exclusive). */
export const WARM_OPEN_MINUTE_ET = 9 * 60;
export const WARM_END_MINUTE_ET = 17 * 60;

/** Quarter-hour UTC minutes when GDELT news ingest runs (`5,20,35,50 * * * *`). */
export const NEWS_MINUTES_UTC = [5, 20, 35, 50] as const;

/** `America/New_York` wall minutes for weekday intraday 5D archive runs (`16:20`, `20:20`). */
export const INTRADAY_MINUTES_ET = [16 * 60 + 20, 20 * 60 + 20] as const;

/** Startup catch-up threshold for `collect-intraday`: at or after `16:20 ET` on a weekday. */
export const INTRADAY_CATCHUP_MINUTE_ET = 16 * 60 + 20;

/** `America/New_York` wall minutes for daily House PTR runs (`08:20`, `20:20`). */
export const POLITICIANS_MINUTES_ET = [8 * 60 + 20, 20 * 60 + 20] as const;

/** Shifts a Gregorian `YYYY-MM-DD` calendar date by `deltaDays`. */
function shiftCalendarDay(date: string, deltaDays: number): string {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

/** Whether a Gregorian `YYYY-MM-DD` calendar date falls on Monday through Friday. */
function isWeekdayDate(date: string): boolean {
	const [y, m, d] = date.split('-').map(Number);
	const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
	return dow >= 1 && dow <= 5;
}

/** Whether `nowMs` falls on a weekday (Mon–Fri) on the `America/New_York` calendar. */
export function isEasternWeekday(nowMs: number): boolean {
	return isWeekdayDate(easternOf(nowMs).date);
}

/**
 * Whether `nowMs` is inside the market cache-warming window:
 * weekdays `09:00–16:59 America/New_York` (inclusive of `09:00:00.000`,
 * exclusive of `17:00:00.000`, matching `*\/1 9-16 * * 1-5`).
 */
export function isMarketWarmWindow(nowMs: number): boolean {
	const et = easternOf(nowMs);
	if (!isWeekdayDate(et.date)) return false;
	return et.minutes >= WARM_OPEN_MINUTE_ET && et.minutes < WARM_END_MINUTE_ET;
}

/**
 * Epoch ms of the next top-of-hour UTC tick (`0 * * * *`) strictly `> nowMs`.
 */
export function nextSocialRunAt(nowMs: number): number {
	return hourBucket(nowMs) + HOUR_MS;
}

/**
 * Epoch ms of the next quarter-hourly GDELT news tick (`5,20,35,50 * * * *` UTC)
 * strictly `> nowMs`.
 */
export function nextNewsRunAt(nowMs: number): number {
	const hourStart = hourBucket(nowMs);
	for (const minute of NEWS_MINUTES_UTC) {
		const candidate = hourStart + minute * MINUTE_MS;
		if (candidate > nowMs) return candidate;
	}
	return hourStart + HOUR_MS + NEWS_MINUTES_UTC[0] * MINUTE_MS;
}

/**
 * Epoch ms of the next `collect-intraday` run (`16:20` or `20:20 America/New_York`,
 * Mon–Fri) strictly `> nowMs`.
 *
 * Follows Eastern wall time across spring-forward and fall-back transitions and
 * skips Saturday and Sunday.
 */
export function nextIntradayRunAt(nowMs: number): number {
	const today = easternOf(nowMs).date;
	for (let offset = 0; offset <= 7; offset++) {
		const date = shiftCalendarDay(today, offset);
		if (!isWeekdayDate(date)) continue;
		for (const minute of INTRADAY_MINUTES_ET) {
			const candidate = easternInstant(date, minute);
			if (candidate > nowMs) return candidate;
		}
	}
	// Unreachable: every 7-day window contains 5 weekdays.
	return easternInstant(shiftCalendarDay(today, 1), INTRADAY_MINUTES_ET[0]);
}

/**
 * Epoch ms of the next `collect-politicians` run (`08:20` or `20:20 America/New_York`,
 * daily) strictly `> nowMs`.
 *
 * Follows Eastern wall time across spring-forward (11h overnight gap) and
 * fall-back (13h overnight gap) transitions.
 */
export function nextPoliticiansRunAt(nowMs: number): number {
	const today = easternOf(nowMs).date;
	for (let offset = 0; offset <= 2; offset++) {
		const date = shiftCalendarDay(today, offset);
		for (const minute of POLITICIANS_MINUTES_ET) {
			const candidate = easternInstant(date, minute);
			if (candidate > nowMs) return candidate;
		}
	}
	return easternInstant(shiftCalendarDay(today, 1), POLITICIANS_MINUTES_ET[0]);
}

/**
 * UTC hour key (`YYYY-MM-DDTHH`) for `nowMs`, matching `socialSnapshots` doc ids.
 */
export function socialHourKey(nowMs: number): string {
	return hourKey(nowMs);
}

/**
 * Whether `collect-social` should run a startup catch-up for the current UTC hour.
 *
 * Returns `true` when no snapshot exists yet or the newest stored snapshot is
 * from an earlier UTC hour than `nowMs`; returns `false` when the current UTC
 * hour has already been collected so a restart or deploy within the hour does
 * not make redundant upstream requests.
 */
export function needsSocialCatchup(latestSnapshotAt: number | null | undefined, nowMs: number): boolean {
	if (latestSnapshotAt === null || latestSnapshotAt === undefined || !Number.isFinite(latestSnapshotAt)) {
		return true;
	}
	return hourBucket(latestSnapshotAt) < hourBucket(nowMs);
}

/**
 * Whether `collect-intraday` should run a startup catch-up check.
 *
 * Returns `true` when the server boots on a weekday (Mon–Fri) at or after
 * `16:20 America/New_York` (and before midnight ET). Because `intraday.ingest()`
 * probes once and skips sessions already in the store, running a single
 * catch-up check after a late-afternoon deploy costs one Nasdaq request when
 * already up to date and recovers a missed `16:20` run otherwise.
 */
export function shouldCatchupIntraday(nowMs: number): boolean {
	const et = easternOf(nowMs);
	if (!isWeekdayDate(et.date)) return false;
	return et.minutes >= INTRADAY_CATCHUP_MINUTE_ET;
}
