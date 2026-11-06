/**
 * The market map, replayed: a stored session as frames of every member's move.
 *
 * The design is `design/heatmap-replay.md` (approved 6 November 2026). The
 * frames come from the sessions `5D` already stores (`domain/intraday.ts`):
 * one packed document a session, each name's 26 fifteen-minute closes. No new
 * upstream and no new read — the server derives a replay from the newest six
 * session documents it already holds for `5D`.
 *
 * ## A frame
 *
 * Bucket *i* starts at 09:30 + 15*i* and holds the last print before it ends,
 * so it is the price **as of 09:45 + 15*i***, and that is the frame's stamp:
 * 09:45, 10:00 … 15:45, and the close — 26 frames, or 14 on an early close
 * (09:45 … 13:00). A frame is the move from the **previous session's official
 * close** (decision 1), the basis of the live map and every day move on
 * screen, and **the last frame is the official close's move**, not the last
 * bucket's, so replay ends on the map the reader already has after the close.
 *
 * The previous close and the close are the session's `bases`, stamped at
 * ingest from the price store. A session stored without them is not offered:
 * measured from the previous session's last bucket instead, the last frame
 * disagrees with the map by up to half a point (ABNB, 5 November).
 *
 * ## A bucket with no print
 *
 * Shows the last print before it **within the session** (decision 6) — the
 * price as of that frame is the last trade, which is what the live map shows
 * for a name that has not traded for a minute. Never across sessions, and
 * never before the session's first print: `null` until then, drawn uncoloured.
 * Storage keeps its `null`; this is a display rule.
 *
 * ## Missing
 *
 * A member is counted missing against **today's membership** — the map's
 * layout is today's (decision 5) — never trusted from the stored `gaps`: a
 * session stored while State Street was down holds no members and lists none
 * of them as gaps. A member with no row, a row of the wrong width, or no base
 * has no moves at all and is drawn with an em dash.
 */

import type { ApiMapReplay, ApiMapSessionEntry } from '$lib/data/api';
import { readerClock } from './format';
import {
	INTERVAL_MINUTES,
	SESSION_CLOSE_MINUTE,
	SESSION_OPEN_MINUTE,
	bucketCount,
	easternInstant,
	easternStamp
} from './intraday';

/** One frame a 600 ms beat: a session in about sixteen seconds, no speed control (decision 4). */
export const FRAME_MS = 600;

/** The previous official close and the official close of one name for one session. */
export interface SessionBase {
	previous: number;
	close: number;
}

/** What a replay is derived from: a stored session and its bases. */
export interface ReplaySource {
	/** `YYYY-MM-DD`, the exchange's calendar. */
	date: string;
	/** 960, or 780 on an early close. */
	closeMinute: number;
	/** Each stored name's closes, one per bucket, `null` for a bucket with no print. */
	rows: Record<string, (number | null)[]>;
	bases: Record<string, SessionBase>;
	collectedAt: number;
}

/* ---- Dates ------------------------------------------------------------- */

/** A real calendar date written `YYYY-MM-DD`; anything else is a 404, not a guess. */
export function isSessionDate(value: string): boolean {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!m) return false;
	const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const t = new Date(Date.UTC(y, mo - 1, d));
	return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

const shiftDays = (date: string, days: number) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The weekday before a date: Friday for a Monday. */
export function previousWeekday(date: string): string {
	let d = shiftDays(date, -1);
	while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) d = shiftDays(d, -1);
	return d;
}

/**
 * The exchange's date as a chip says it: "Thu, Nov 5". A calendar date, not an
 * instant, so no reader's zone can move it.
 */
export function sessionChip(date: string, weekday = true): string {
	const [y, m, d] = date.split('-').map(Number);
	return new Intl.DateTimeFormat('en-US', {
		timeZone: 'UTC',
		...(weekday ? { weekday: 'short' as const } : {}),
		month: 'short',
		day: 'numeric'
	}).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

/* ---- Frames ------------------------------------------------------------ */

/** Each frame's minute on the exchange's clock: 585 (09:45) … the close. */
export function frameMinutes(closeMinute: number): number[] {
	return Array.from({ length: bucketCount(closeMinute) }, (_, i) =>
		Math.min(SESSION_OPEN_MINUTE + (i + 1) * INTERVAL_MINUTES, closeMinute)
	);
}

/** Each frame's instant with the exchange's offset: `2026-11-05T09:45:00-05:00`. */
export function frameStamps(date: string, closeMinute: number): string[] {
	return frameMinutes(closeMinute).map((m) => easternStamp(easternInstant(date, m)));
}

/** A frame stamp's minute on the exchange's clock, read off its own wall time. */
export function stampMinute(stamp: string): number | undefined {
	const m = /T(\d{2}):(\d{2})/.exec(stamp);
	return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const move = (price: number, base: number) => round2((price / base - 1) * 100);

/**
 * One name's move at each frame, or `undefined` when it has none to give: no
 * row, a row of another width, or no usable base. The last frame is the
 * official close's move; the others are the bucket's, carried within the
 * session past a bucket with no print and `null` before the first.
 */
export function memberMoves(
	closes: readonly (number | null)[] | undefined,
	base: SessionBase | undefined,
	closeMinute: number
): (number | null)[] | undefined {
	const width = bucketCount(closeMinute);
	if (!closes || closes.length !== width || !base) return undefined;
	if (!(base.previous > 0) || !(base.close > 0)) return undefined;

	let last: number | null = null;
	const out = closes.map((c) => {
		if (c !== null) last = c;
		return last === null ? null : move(last, base.previous);
	});
	out[width - 1] = move(base.close, base.previous);
	return out;
}

/** Whether a stored session can be replayed: only one stored with its bases. */
export const replayable = (s: Pick<ReplaySource, 'bases'>): boolean => Object.keys(s.bases).length > 0;

/** One session as the wire's frames, over today's membership. */
export function replayOf(source: ReplaySource, members: readonly string[], durable: boolean): ApiMapReplay {
	const moves: Record<string, (number | null)[]> = {};
	const missing: string[] = [];
	for (const symbol of members) {
		const m = memberMoves(source.rows[symbol], source.bases[symbol], source.closeMinute);
		if (m) moves[symbol] = m;
		else missing.push(symbol);
	}
	return {
		date: source.date,
		durable,
		origin: 'stored',
		interval: INTERVAL_MINUTES,
		frames: frameStamps(source.date, source.closeMinute),
		moves,
		missing,
		collectedAt: source.collectedAt
	};
}

/**
 * The picker's sessions, newest first, replayable ones only. `previous` is
 * named only where the list proves it — the stored session just before, with
 * no weekday between — so a session whose predecessor was never collected
 * says "the previous close" rather than a wrong date. A holiday between two
 * stored sessions also leaves it unnamed; that costs a date, never states a
 * wrong one.
 */
export function sessionEntries(sources: readonly Pick<ReplaySource, 'date' | 'closeMinute' | 'bases'>[]): ApiMapSessionEntry[] {
	const newestFirst = [...sources].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
	const dates = new Set(newestFirst.map((s) => s.date));
	return newestFirst.filter(replayable).map((s) => {
		const prior = previousWeekday(s.date);
		return {
			date: s.date,
			closeAt: easternStamp(easternInstant(s.date, s.closeMinute)),
			frames: bucketCount(s.closeMinute),
			...(dates.has(prior) ? { previous: prior } : {})
		};
	});
}

/* ---- The page's reading of a replay ------------------------------------ */

/** `?at=1045` → 645, the exchange minute; anything not `HHMM` is `undefined`. */
export function parseAt(raw: string | null | undefined): number | undefined {
	const m = /^(\d{2})(\d{2})$/.exec(raw ?? '');
	if (!m) return undefined;
	const h = Number(m[1]);
	const min = Number(m[2]);
	return h < 24 && min < 60 ? h * 60 + min : undefined;
}

/** 645 → `1045`. */
export const formatAt = (minute: number): string =>
	`${String(Math.floor(minute / 60)).padStart(2, '0')}${String(minute % 60).padStart(2, '0')}`;

/**
 * Which frame an exchange minute names: that frame, or the last frame when it
 * names none (absent, or a minute between frames). Opening replay lands on
 * the last frame — the map the reader just left.
 */
export function frameIndex(frames: readonly string[], at: number | undefined): number {
	if (!frames.length) return 0;
	if (at === undefined) return frames.length - 1;
	const i = frames.findIndex((f) => stampMinute(f) === at);
	return i === -1 ? frames.length - 1 : i;
}

/** A frame's move per member, for `overlayMoves`: `undefined` is uncoloured. */
export function movesAt(replay: Pick<ApiMapReplay, 'moves'>, index: number): (symbol: string) => number | undefined {
	return (symbol) => replay.moves[symbol]?.[index] ?? undefined;
}

/**
 * A frame's time as the reader's clock says it, with its zone: "10:45 AM PST".
 * When that instant is another day for the reader the time takes their date
 * ("6:00 AM GMT+9, Fri, Nov 6") — the session's own date is the chip's and is
 * never shifted. The last frame is the close: "Close · 1:00 PM PST", or
 * "Early close · 10:00 AM PST".
 */
export function frameTime(
	stamp: string,
	session: string,
	opts: { last?: boolean; early?: boolean; timeZone?: string } = {}
): string {
	const ms = Date.parse(stamp);
	if (!Number.isFinite(ms)) return '';
	const time = new Intl.DateTimeFormat('en-US', {
		timeZone: opts.timeZone,
		hour: 'numeric',
		minute: '2-digit',
		timeZoneName: 'short'
	}).format(new Date(ms));
	const readerDate = readerClock(ms, opts.timeZone).date;
	const dated = readerDate === session ? time : `${time}, ${sessionChip(readerDate)}`;
	if (!opts.last) return dated;
	return `${opts.early ? 'Early close' : 'Close'} · ${dated}`;
}

/** Whether a session closed early, from its frames' last stamp. */
export function earlyClose(frames: readonly string[]): boolean {
	const last = frames.length ? stampMinute(frames[frames.length - 1]) : undefined;
	return last !== undefined && last < SESSION_CLOSE_MINUTE;
}

/** The sentence's one line while a session plays (decision 8). */
export const playingSentence = (date: string): string => `Replaying ${sessionChip(date)}, open to close.`;

/** The eyebrow's tag: "Replay · Thu, Nov 5". */
export const replayTag = (date: string): string => `Replay · ${sessionChip(date)}`;

/** The caption's basis, ending "colour by …". */
export function replayBasis(previous: string | undefined): string {
	return previous && isSessionDate(previous)
		? `the move from the ${sessionChip(previous, false)} close at each frame`
		: 'the move from the previous close at each frame';
}
