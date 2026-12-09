/**
 * The macro view, composed from four upstreams that each know one thing.
 *
 * | Source | Answers |
 * | --- | --- |
 * | `fed.ts` | when the Committee meets, for this year and next |
 * | `nyfed.ts` | where the target range is set, and what cash trades at |
 * | `nasdaq.ts` | the scheduled releases, and the projection medians |
 * | `treasury.ts` | the par yield curve, today and a month ago |
 *
 * They are settled independently and a failure in one is not a failure of the
 * view: with no release feed the schedule, the band and the curve are all still
 * current, and the panel draws a scoped error where the calendar would be. That
 * is the "degrade honestly" rule, and this composition is where it is kept —
 * `Promise.allSettled`, never `Promise.all`.
 *
 * ## The one rule about who is authoritative
 *
 * The schedule comes from the Federal Reserve and the figures come from Nasdaq,
 * and the two are never allowed to swap jobs. Nasdaq's feed carries its own
 * `Fed Interest Rate Decision` row, so this module reads the feed for
 * *numbers* and reads the Board for *dates*, and the decision day a reader
 * sees is always the Board's. (The feed's `date=` answers for the day before,
 * which once read as the feed dating the decision a day late; `sources/nasdaq.ts`
 * now corrects that at the read, and `domain/macro.ts` has the evidence.)
 */

import {
	dayString,
	dayValue,
	latestRound,
	macroSentence,
	nextMeeting,
	rangeSince,
	sessionsUntil,
	type CurvePoint,
	type FomcMeeting
} from '$lib/domain/macro';
import { marketToday } from '$lib/domain/intraday';
import { fomcCalendar } from './sources/fed';
import { economicEventsOn, type EconomicEvent } from './sources/nasdaq';
import { policyRates, rangeHistory, type PolicyRates } from './sources/nyfed';
import { yieldCurve, type CurveDay } from './sources/treasury';

const DAY_MS = 86_400_000;

/**
 * How far either side of today the release calendar is drawn.
 *
 * Each day is one upstream read, so the window is a request budget as much as a
 * design choice. Three sessions back is enough to keep the most recent prints
 * on screen with their actuals; a fortnight forward is enough that the next
 * headline release is always visible. Every day is cached for twelve hours and
 * single-flighted, so the cost is paid once per process per day rather than per
 * viewer.
 */
const BACK_DAYS = 3;
const FORWARD_DAYS = 14;

/**
 * Weekdays in the window, as release days. Weekends carry no US releases and
 * are not asked for. `economicEventsOn` asks the feed for the day after each,
 * which is the `date=` that answers for it — a Friday's releases are read
 * from Saturday's.
 */
function windowDates(today: string): string[] {
	const start = dayValue(today) - BACK_DAYS * DAY_MS;
	const out: string[] = [];
	for (let i = 0; i <= BACK_DAYS + FORWARD_DAYS; i++) {
		const date = dayString(start + i * DAY_MS);
		const dow = new Date(dayValue(date)).getUTCDay();
		if (dow !== 0 && dow !== 6) out.push(date);
	}
	return out;
}

/** One median from the Committee's Summary of Economic Projections. */
export interface RateProjection {
	/** The feed's own horizon label — `Current`, `1st Yr`, `Longer`. */
	horizon: string;
	percent: number;
	/**
	 * Whether this round has published, as opposed to being the previous round
	 * carried forward. A projection that has not been made yet is not a
	 * forecast anybody has given, and the panel labels which it is showing.
	 */
	reported: boolean;
}

export interface MacroView {
	/** `YYYY-MM-DD`, the server's day. Everything else is relative to it. */
	today: string;
	sentence: string;
	rates?: PolicyRates;
	meetings: FomcMeeting[];
	next?: FomcMeeting;
	/** Sessions until the next decision day. Absent when there is no next meeting. */
	sessions?: number;
	releases: EconomicEvent[];
	/**
	 * The SEP medians in force, ascending by horizon: the latest round that has
	 * decided, or the next one once it reports. Empty only when the schedule
	 * carries no projections meeting before today — early January, when the
	 * Board's page has rolled over to the new year.
	 */
	projections: RateProjection[];
	curve?: { latest?: CurveDay; comparison?: CurveDay };
	/** Which upstreams failed, so the client can scope an error rather than blank the view. */
	partial: string[];
	at: number;
}

/** The order the Committee publishes its horizons in — not alphabetical. */
const HORIZONS = ['Current', '1st Yr', '2nd Yr', '3rd Yr', 'Longer'];

const PROJECTION = /^interest rate projection\s*-\s*(.+)$/i;

/**
 * Pulls the projection medians out of the release rows.
 *
 * They arrive as five separate `Interest Rate Projection - <horizon>` rows on
 * the decision day rather than as a table, so they are gathered here and
 * ordered by the Committee's own sequence. Before the meeting publishes, only
 * the `previous` column carries a figure — that is the prior round's median,
 * and `reported` is what says so.
 *
 * Note the name: these are *medians*, not the dot plot. The real thing is
 * nineteen participants' dots and the spread between them is most of what it is
 * read for; the feed carries the middle value alone. Calling it a dot plot would
 * promise a distribution that is not here.
 */
export function projectionsFrom(releases: EconomicEvent[]): RateProjection[] {
	const found = new Map<string, RateProjection>();

	for (const r of releases) {
		const horizon = r.eventName.match(PROJECTION)?.[1]?.trim();
		if (!horizon) continue;

		const reported = r.actual !== undefined;
		const raw = r.actual ?? r.previous;
		const percent = raw === undefined ? undefined : Number(raw.replace(/[%\s]/g, ''));
		if (percent === undefined || !Number.isFinite(percent)) continue;

		// A later day supersedes an earlier one only when it actually reported.
		const held = found.get(horizon);
		if (held && held.reported && !reported) continue;
		found.set(horizon, { horizon, percent, reported });
	}

	return [...found.values()].sort((a, b) => {
		const ai = HORIZONS.indexOf(a.horizon);
		const bi = HORIZONS.indexOf(b.horizon);
		// An unrecognised horizon sorts last rather than to the front, which is
		// what `indexOf` returning −1 would otherwise do.
		return (ai === -1 ? HORIZONS.length : ai) - (bi === -1 ? HORIZONS.length : bi);
	});
}

const byTime = (a: EconomicEvent, b: EconomicEvent): number =>
	a.date.localeCompare(b.date) || a.time.localeCompare(b.time);

function settled<T>(result: PromiseSettledResult<T>): T | undefined {
	return result.status === 'fulfilled' ? result.value : undefined;
}

/**
 * The whole macro view in one response.
 *
 * One route rather than four, because the four reads answer one question
 * between them and the panel has nothing to draw until it has the schedule and
 * the band together. The per-source caches underneath mean this is cheap to
 * recompose — the expensive part is the first call after a deploy.
 */
export async function macro(): Promise<MacroView> {
	const today = marketToday(Date.now());
	const partial: string[] = [];

	const [calendarRes, ratesRes, curveRes, historyRes] = await Promise.allSettled([
		fomcCalendar(),
		policyRates(),
		yieldCurve(),
		rangeHistory()
	]);

	const meetings = settled(calendarRes) ?? [];
	const latest = settled(ratesRes);
	/*
	 * When the range was set, from the desk's own history (#361). Settled
	 * apart: a history that failed or cannot date the range leaves
	 * `rangeSince` absent and the band itself untouched — it is not a
	 * source the view lost, so it is not in `partial`.
	 */
	const since = latest
		? rangeSince(settled(historyRes) ?? [], latest.targetLow, latest.targetHigh)
		: undefined;
	const rates: PolicyRates | undefined = latest && since ? { ...latest, rangeSince: since } : latest;
	const curve = settled(curveRes);

	if (calendarRes.status === 'rejected') partial.push('fed/fomc-calendar');
	if (ratesRes.status === 'rejected') partial.push('nyfed/rates');
	if (curveRes.status === 'rejected') partial.push('treasury/yield-curve');

	const next = nextMeeting(meetings, today);

	/*
	 * The next decision day is fetched even when it falls outside the window.
	 *
	 * It is the one row on the whole calendar a reader came for. Its row is
	 * dated the Board's decision day now that the source reads the feed's
	 * offset, so that one day is enough.
	 */
	const dates = new Set(windowDates(today));
	if (next) dates.add(next.end);

	/*
	 * The round in force is fetched as well, and kept off the calendar.
	 *
	 * The medians arrive only on the day a projections meeting decides, and
	 * only every other meeting is one. With the next meeting unmarked, the
	 * window and the next decision day hold no projection rows at all, and the
	 * path went blank for the six weeks between rounds — the Committee had a
	 * path, it was simply published before the window opened. Its decision
	 * day alone, for the same reason as above. These rows feed the
	 * medians and nothing else: a release from five weeks ago does not belong
	 * on a calendar drawn three days back.
	 */
	const round = latestRound(meetings, today);
	const roundDates = round && !dates.has(round.end) ? [round.end] : [];

	const [days, roundDays] = await Promise.all([
		Promise.allSettled([...dates].sort().map((d) => economicEventsOn(d))),
		Promise.allSettled(roundDates.map((d) => economicEventsOn(d)))
	]);
	const releases = days.flatMap((d) => settled(d) ?? []);
	const published = roundDays.flatMap((d) => settled(d) ?? []);

	// One failed day is a gap; every day failing is a dead upstream, and only
	// the second is worth telling the client its calendar is broken.
	if (days.length && days.every((d) => d.status === 'rejected')) {
		partial.push('nasdaq/economic');
	}

	const sessions = next ? sessionsUntil(today, next.end) : undefined;

	return {
		today,
		sentence: macroSentence({
			targetLow: rates?.targetLow,
			targetHigh: rates?.targetHigh,
			next,
			sessions,
			today
		}),
		rates,
		meetings,
		next,
		sessions,
		releases: releases.sort(byTime),
		// Oldest first, so a round that reported later supersedes an earlier one.
		projections: projectionsFrom([...published, ...releases].sort(byTime)),
		curve,
		partial,
		at: Date.now()
	};
}

export type { CurvePoint, CurveDay, EconomicEvent, FomcMeeting, PolicyRates };
