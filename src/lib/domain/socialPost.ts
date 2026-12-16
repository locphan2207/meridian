import type { ApiEarningsHistory, ApiIncome, ApiMarketSocial, ApiOverview, ApiReportDay, ApiSignalRead, ApiSnapshot } from '$lib/data/api';
import { CHECK_GROUPS, CHECK_NAMES } from './checkNames';
import { longDate } from './congressFeed';
import { epsText } from './earnings';
import { epsFor, samePeriod } from './flowCard';
import { pct, usd } from './format';
import { buildGraph } from './incomeFlow';
import { SITE } from './shareCard';

/**
 * Meridian's posts to X: what the poster (`scripts/post/run.mjs`) posts, when,
 * and in which words. Three kinds, each a figure the app already shows and a
 * card the app already draws:
 *
 * - **map** — the S&P 500 map at the close, once a session, with breadth,
 *   the best and worst sector and CNN's Fear & Greed;
 * - **flow** — a large company's income statement once its 10-Q for the
 *   quarter it just reported is filed, as the Earnings tab's flow card;
 * - **signals** — every Signal Read check, by side, on the stock Reddit
 *   mentions most, as the Signals card.
 *
 * Everything here is pure: the poster reads the public API, hands the answers
 * in, and gets back a `Post` or the reason there is none. Nothing is worded
 * that the app does not print: the sentence is `/api/read`'s, the statement
 * lines are the filing's.
 * Absent stays absent: a figure the read did not carry is left out of the
 * sentence, never filled in, and a read that came back `partial` posts nothing.
 *
 * House trades are not posted any more (owner, 4 December 2026: "I think House
 * trades are late reports, and it's not driving attention. Earnings do."). Old
 * `congress:` records in the state are still read, and still count.
 *
 * ## The rules a post must pass
 *
 * - **Today's, or nothing.** The map and the signals post only on a session
 *   day, after its close (`closedToday`: a holiday posts nothing); a flow only
 *   when its 10-Q was filed in the last five days and is the quarter the
 *   latest print reported.
 * - **Large companies only** for flow and signals (`FLOW_MIN_CAP`,
 *   `SIGNALS_MIN_CAP`), so the account never amplifies a thinly traded name
 *   Reddit happens to be pushing.
 * - **Never twice.** Each post has a key (`map:2026-12-03`,
 *   `flow:NVDA:Oct 2026`, `signals:2026-12-03`), the state remembers it, and a
 *   key already posted is never posted again. No name's signals twice in a week.
 * - **At most `DAILY_CAP` posts a day** (one, with its reply; owner, 4 December
 *   2026), across every kind.
 * - **Earnings first, then the day's fallback at the close** (owner, 4 December
 *   2026; `mayPost`). A flow posts whenever one is there, in any weekday run in
 *   its hours, and is tried first in a run that could post either. With nothing
 *   posted by the close, the run after it (16:05–19:30) posts the day's
 *   fallback: the map on a big day — SPY ±1.5% or QQQ ±2.0% (`indexDay`) —
 *   else the signals (`fallbackKind`). Before `FALLBACK_SETTLED` (16:40) a
 *   run waits until both funds' moves are today's, so a run just after the
 *   close never takes a big day it cannot see yet for a small one. A fallback with nothing to post posts
 *   nothing; the other kind is never put in its place. Weekends post nothing.
 */

/* ---- Posts ----------------------------------------------------------------- */

export type PostKind = 'map' | 'flow' | 'signals';

/** Which share card a post carries; the poster knows each one's page and button. */
export type CardKind = 'map' | 'flow' | 'signals';

export interface Post {
	/** Never posted twice: see the module's docblock. */
	key: string;
	kind: PostKind;
	/** The post's own text, with no link: X shows a post with a link to fewer people. */
	text: string;
	/** The first reply, which carries the link. */
	reply: string;
	/** The card to attach, from this page of the site; a post without one is text alone. */
	card?: { kind: CardKind; path: string };
	/** The NY date the post is for. */
	date: string;
	symbol?: string;
}

/** Why a kind posts nothing this run, in words for the run's log. */
export interface Skip {
	skip: string;
}

export const isSkip = (p: Post | Skip): p is Skip => 'skip' in p;

/* ---- When ------------------------------------------------------------------ */

/**
 * The hours each kind posts in, New York time, in minutes after midnight, and
 * whether weekends count. The scheduler runs at fixed UTC times on both sides
 * of daylight saving; a run outside every window posts nothing, so the run an
 * hour off is a no-op rather than a post at the wrong hour.
 *
 * - flow: the working day, weekdays; filings land overnight and through it.
 * - map and signals, the fallbacks: from just after the close (16:05) to the
 *   evening, weekdays. Whether today's figures are in yet is not the window's
 *   to guess: `closedToday` and `mayPost`'s wait for the index moves decide,
 *   and a run too early posts nothing and leaves the day to the next run
 *   (owner, 8 December 2026: the fallback "right after market closes").
 */
export const WINDOWS: Record<PostKind, { from: number; to: number; weekends: boolean }[]> = {
	map: [{ from: 16 * 60 + 5, to: 19 * 60 + 30, weekends: false }],
	flow: [{ from: 8 * 60, to: 20 * 60, weekends: false }],
	signals: [{ from: 16 * 60 + 5, to: 19 * 60 + 30, weekends: false }]
};

/** The order a run tries the kinds in: earnings first. */
export const ORDER: readonly PostKind[] = ['flow', 'map', 'signals'];

/** 0 Sunday … 6 Saturday, for a `YYYY-MM-DD` — split, never parsed in a zone. */
export function weekday(date: string): number {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Whether `kind` posts at this New York date and minute. */
export function inWindow(kind: PostKind, at: { date: string; minutes: number }): boolean {
	const day = weekday(at.date);
	const weekend = day === 0 || day === 6;
	return WINDOWS[kind].some((w) => (w.weekends || !weekend) && at.minutes >= w.from && at.minutes < w.to);
}

/**
 * A big day, by which the map is the day's fallback (owner, 4 December 2026:
 * "we should post market map when the SP500 or NASDAQ has a very big move
 * day. If not, we check stock signal."): the S&P 500's fund moved at least
 * `MAP_SPY_MOVE` percent either way, or the Nasdaq-100's at least
 * `MAP_QQQ_MOVE` — the two funds the map card's header prints
 * (`HEADER_FUNDS` in `domain/mapCard.ts`). Percent, and reaching it counts.
 */
export const MAP_SPY_MOVE = 1.5;
/** See `MAP_SPY_MOVE`. */
export const MAP_QQQ_MOVE = 2.0;

/** A fund's move as `/api/snapshots` answers it: the price store's, the card header's own. */
type FundSnapshot = Pick<ApiSnapshot, 'symbol' | 'pct' | 'basis' | 'closeDate'>;

export interface IndexDay {
	/** Today's session moves, percent, where the store dated them to today's close; absent otherwise. */
	spy?: number;
	qqq?: number;
	big: boolean;
}

/**
 * Whether today's session was a big one, from SPY's and QQQ's snapshots: each
 * move counts only once it is the close's (`basis: 'close'`) and that close is
 * today's. A move that cannot be read, or belongs to another session, is not
 * a big day — so the fallback is the signals, which a holiday then stops
 * (`closedToday`).
 */
export function indexDay(snaps: readonly FundSnapshot[], today: string): IndexDay {
	const move = (symbol: string) => {
		const s = snaps.find((x) => x.symbol === symbol);
		return s && s.basis === 'close' && s.closeDate === today && s.pct !== undefined && Number.isFinite(s.pct) ? s.pct : undefined;
	};
	const spy = move('SPY');
	const qqq = move('QQQ');
	const big = (spy !== undefined && Math.abs(spy) >= MAP_SPY_MOVE) || (qqq !== undefined && Math.abs(qqq) >= MAP_QQQ_MOVE);
	return { ...(spy !== undefined ? { spy } : {}), ...(qqq !== undefined ? { qqq } : {}), big };
}

/**
 * From this minute, New York time, a fallback no longer waits for the index
 * moves: a fund still unread is not a big day, as it always was. Before it, a
 * run that has not read both moves as today's posts no fallback, because a big
 * day not dated yet would read as a small one and spend the day's one post on
 * the signals. The 16:45 run is after it and is the day's backstop.
 */
export const FALLBACK_SETTLED = 16 * 60 + 40;

/** The day's fallback at the close: the map on a big day, else the signals. */
export const fallbackKind = (day: Pick<IndexDay, 'big'> | undefined): 'map' | 'signals' => (day?.big ? 'map' : 'signals');

/**
 * Whether `kind` may post now, New York time, given what was posted, or why
 * not — the run's whole choice of kind. Nothing at weekends (a flow forced
 * by `force` aside); nothing once
 * `DAILY_CAP` posts were made today; a flow in its hours; the day's fallback
 * (`fallbackKind` of `day`, the index moves; none read is not a big day) in
 * its hours. `force` ignores the hours, weekends included, but not which
 * fallback the day has; `named` — the kind asked for by name (`--only`) —
 * ignores that too, so either can be drafted on any day. `manual` (a
 * manually started run, `--manual`) is not stopped by how many were posted
 * today — one post a day is the schedule's rule, and each manual run posts one
 * more — so it counts only `madeInRun`, the posts this run has made so far,
 * which stops it after one; every other rule holds. The schedule still counts
 * a manual post made today. Whether today was a
 * session at all is the post's own check (`closedToday`), on the site's read.
 */
export function mayPost(
	kind: PostKind,
	at: { date: string; minutes: number },
	state: PostState,
	opts: { day?: Partial<IndexDay> & Pick<IndexDay, 'big'>; force?: boolean; named?: boolean; manual?: boolean; madeInRun?: number } = {}
): true | Skip {
	const n = opts.manual ? (opts.madeInRun ?? 0) : postedOn(state, at.date);
	if (n >= DAILY_CAP) return { skip: `${n} ${n === 1 ? 'post' : 'posts'} ${opts.manual ? 'this run' : 'today'} already` };
	if (kind !== 'flow' && !opts.named) {
		const day = weekday(at.date);
		if (day === 0 || day === 6) return { skip: 'no fallback at a weekend' };
		// Just after the close, a small day is only known once both moves are in.
		const unread = opts.day?.spy === undefined || opts.day?.qqq === undefined;
		if (!opts.force && !opts.day?.big && unread && at.minutes < FALLBACK_SETTLED) {
			return { skip: 'the index moves are not today’s yet' };
		}
		const fallback = fallbackKind(opts.day);
		if (fallback !== kind) return { skip: `today's fallback is the ${fallback}${opts.day?.big ? ' (a big day)' : ' (not a big day)'}` };
	}
	if (!opts.force && !inWindow(kind, at)) return { skip: 'outside its hours' };
	return true;
}

/** `YYYY-MM-DD` plus `days`, on the calendar alone. */
export function addDays(date: string, days: number): string {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Calendar days from `a` to `b`. */
export function daysBetween(a: string, b: string): number {
	const t = (s: string) => {
		const [y, m, d] = s.split('-').map(Number);
		return Date.UTC(y, m - 1, d);
	};
	return Math.round((t(b) - t(a)) / 86_400_000);
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date, `YYYY-MM-DD`. */
export function isIsoDate(s: string): boolean {
	if (!ISO.test(s)) return false;
	return addDays(s, 0) === s;
}

/** How far back and ahead `/api/reports/[date]` answers, in days from today. */
export const REPORT_DAYS_BACK = 120;
export const REPORT_DAYS_AHEAD = 30;

/** Whether `/api/reports/[date]` answers for `date`: a real date in its range. */
export function reportDayInRange(date: string, today: string): boolean {
	if (!isIsoDate(date)) return false;
	const d = daysBetween(today, date);
	return d >= -REPORT_DAYS_BACK && d <= REPORT_DAYS_AHEAD;
}

/* ---- What has been posted ------------------------------------------------------ */

export interface PostRecord {
	key: string;
	/** `congress` on records from before House trades stopped being posted. */
	kind: PostKind | 'congress';
	date: string;
	/** When it was posted, epoch ms. */
	at: number;
	/** The post's id on X; absent for a draft sent to Discord. A dry run is never recorded. */
	id?: string;
	/** Where it went: posted to X, or sent to Discord as a draft to post by hand. */
	via?: 'x' | 'discord';
	symbol?: string;
	/** On a House trade's record, from before House trades stopped being posted. */
	member?: string;
	filing?: string;
}

export interface PostState {
	posts: PostRecord[];
}

/** Posts a day on the schedule, across every kind; its reply is part of the post. Earnings first: `mayPost`. */
export const DAILY_CAP = 1;
/** How long a record is kept: past every rule that reads one. */
export const KEEP_DAYS = 60;
/** No name's signals twice inside this many days. */
export const SIGNALS_REPEAT_DAYS = 7;

/** A state file's contents, or an empty state for anything that is not one. */
export function parseState(text: string | undefined): PostState {
	try {
		const v = JSON.parse(text ?? '');
		if (v && Array.isArray(v.posts)) {
			return { posts: v.posts.filter((p: PostRecord) => p && typeof p.key === 'string' && typeof p.date === 'string') };
		}
	} catch {
		/* no state yet */
	}
	return { posts: [] };
}

/** The state with `record` added and anything older than `KEEP_DAYS` dropped. */
export function recorded(state: PostState, record: PostRecord, today: string): PostState {
	const since = addDays(today, -KEEP_DAYS);
	return { posts: [...state.posts.filter((p) => p.date >= since), record] };
}

export const posted = (state: PostState, key: string) => state.posts.some((p) => p.key === key);
export const postedOn = (state: PostState, date: string) => state.posts.filter((p) => p.date === date).length;

/* ---- Length ---------------------------------------------------------------------- */

/** X's limit for a post, in its weighted characters. */
export const POST_LIMIT = 280;
/** A link counts as this many, whatever its length (X's t.co wrapping). */
const LINK_WEIGHT = 23;

/** A post's length as X counts it: each link 23, everything else by code point. */
export function postLength(text: string): number {
	let n = 0;
	const rest = text.replace(/https?:\/\/\S+/g, () => {
		n += LINK_WEIGHT;
		return '';
	});
	return n + [...rest].length;
}

const fits = (p: Post): Post | Skip =>
	postLength(p.text) <= POST_LIMIT && postLength(p.reply) <= POST_LIMIT
		? p
		: { skip: `${p.key} is longer than ${POST_LIMIT} characters` };

/* ---- The map ----------------------------------------------------------------------- */

/**
 * Whether today was a session and it has closed, by the map's own read: the
 * overview's moves dated to today, and the tape out of the regular session.
 * On a holiday they are the last session's, so neither fallback posts. The
 * map reads it of its overview, and the signals of the same read, made for it.
 */
export function closedToday(o: Pick<ApiOverview, 'session' | 'lastSession'>, today: string): Skip | undefined {
	if (o.session === 'regular') return { skip: 'the session is still open' };
	if (o.lastSession !== today) return { skip: `the last session is ${o.lastSession ?? 'undated'}, not ${today}` };
	return undefined;
}

/**
 * The map at the close: once a session, only when the overview's moves are
 * dated to today's session — never during it, and never on a holiday, when
 * they are the last session's (`closedToday`).
 *
 * "S&P 500 at the December 3 close: 190 names up, 312 down." then the best
 * and worst sector by the map's own averages, then Fear & Greed's score and
 * rating where CNN answered. A sector without an average is not ranked.
 */
export function mapPost(o: ApiOverview, today: string): Post | Skip {
	const closed = closedToday(o, today);
	if (closed) return closed;
	if (o.mapError) return { skip: `the map failed: ${o.mapError.error}` };
	if (o.advancing + o.declining === 0) return { skip: 'the map has no moves' };

	const ranked = o.sectors.filter((s) => s.pct !== undefined && Number.isFinite(s.pct)).sort((a, b) => b.pct! - a.pct!);
	const lines = [`S&P 500 at the ${longDate(today)} close: ${o.advancing} names up, ${o.declining} down.`];
	if (ranked.length >= 2) {
		const best = ranked[0];
		const worst = ranked[ranked.length - 1];
		lines.push('', `Best sector: ${best.name} ${pct(best.pct!)}`, `Worst: ${worst.name} ${pct(worst.pct!)}`);
	}
	if (o.fearGreed && Number.isFinite(o.fearGreed.score)) {
		lines.push('', `CNN Fear & Greed: ${Math.round(o.fearGreed.score)}, ${o.fearGreed.rating}`);
	}

	return fits({
		key: `map:${today}`,
		kind: 'map',
		date: today,
		text: lines.join('\n'),
		reply: `The live map: ${SITE}/map`,
		card: { kind: 'map', path: '/map' }
	});
}

/* ---- Earnings flow ------------------------------------------------------------------ */

/** The smallest company whose statement is posted. */
export const FLOW_MIN_CAP = 50e9;
/** How many days of the earnings calendar are searched for reporters. */
export const FLOW_CALENDAR_DAYS = 45;
/** How recently the 10-Q must have been filed, in days. */
export const FLOW_FRESH_DAYS = 5;

export interface FlowCandidate {
	symbol: string;
	/** The quarter the print reported, as the calendar words it: `Oct 2026`. */
	period: string;
	reported: string;
	cap: number;
}

/**
 * The large companies that reported in the calendar days given — a print
 * with an actual EPS — largest first, less the quarters already posted.
 */
export function flowCandidates(days: readonly ApiReportDay[], caps: ReadonlyMap<string, number>, state: PostState): FlowCandidate[] {
	const seen = new Map<string, FlowCandidate>();
	for (const day of days) {
		for (const p of day.prints) {
			const cap = caps.get(p.symbol);
			if (cap === undefined || cap < FLOW_MIN_CAP || p.epsActual === undefined) continue;
			if (posted(state, flowKey(p.symbol, p.period))) continue;
			const was = seen.get(p.symbol);
			if (!was || day.date > was.reported) seen.set(p.symbol, { symbol: p.symbol, period: p.period, reported: day.date, cap });
		}
	}
	return [...seen.values()].sort((a, b) => b.cap - a.cap);
}

/** EPS in dollars, the minus before the sign: `$1.30`, `−$0.12`. */
const epsDollars = (v: number) => (v < 0 ? `−$${epsText(-v)}` : `$${epsText(v)}`);

export const flowKey = (symbol: string, period: string) => `flow:${symbol}:${period}`;

/**
 * A company's income statement as the Earnings tab's flow card, once the 10-Q
 * for the quarter it just reported is filed — the statement's quarter is the
 * print's (`samePeriod`, the card's own test), filed in the last
 * `FLOW_FRESH_DAYS`. Until then the tab draws the quarter before, and a post
 * of last quarter's flow under this quarter's print would be the wrong one.
 * A statement whose lines the section will not draw (`buildGraph` refuses
 * it: ORCL's 10-Q of 15 December 2026, net income short of operating income
 * less tax) is skipped with the section's reason, since its Share button
 * stays disabled and there is no card to post.
 *
 * "NVIDIA Corporation ($NVDA), the quarter to October 26, 2026, as filed
 * with the SEC: revenue $57.0B, net income $31.9B." and, where the print is
 * the statement's quarter, "EPS $1.30 against $1.25 expected." The card
 * draws the verdict beside it.
 */
export function flowPost(c: FlowCandidate, name: string | undefined, income: ApiIncome, history: ApiEarningsHistory, today: string): Post | Skip {
	const s = income.statement;
	if (!s) return { skip: `${c.symbol} has no statement (${income.absent ?? 'none'})` };
	if (!samePeriod(s.period, c.period)) return { skip: `${c.symbol}'s 10-Q for ${c.period} is not filed yet (the statement is to ${s.period})` };
	const age = daysBetween(s.filed, today);
	if (age < 0 || age > FLOW_FRESH_DAYS) return { skip: `${c.symbol}'s 10-Q was filed ${s.filed}` };
	const { revenue, netIncome } = s.lines;
	if (revenue === undefined || netIncome === undefined) return { skip: `${c.symbol}'s statement has no revenue or net income` };
	// The card is the Flow section's graph: where the section draws none, its
	// Share button stays disabled, so there is no card and no post.
	const flow = buildGraph(s, income.segments);
	if (flow.refused !== undefined) return { skip: `${c.symbol}'s flow is not drawn: ${flow.refused}` };

	const [y] = s.period.split('-');
	const who = name ? `${name} ($${c.symbol})` : `$${c.symbol}`;
	const bottom = netIncome < 0 ? `net loss ${usd(-netIncome)}` : `net income ${usd(netIncome)}`;
	const lines = [`${who}, the quarter to ${longDate(s.period)}, ${y}, as filed with the SEC: revenue ${usd(revenue)}, ${bottom}.`];
	const eps = epsFor(s, history.prints);
	if (eps?.actual !== undefined && eps.estimate !== undefined) {
		lines.push('', `EPS ${epsDollars(eps.actual)} against ${epsDollars(eps.estimate)} expected.`);
	}

	return fits({
		key: flowKey(c.symbol, c.period),
		kind: 'flow',
		date: today,
		symbol: c.symbol,
		text: lines.join('\n'),
		reply: `The statement, as filed: ${SITE}/terminal/${c.symbol}/earnings`,
		card: { kind: 'flow', path: `/terminal/${c.symbol}/earnings` }
	});
}

/* ---- Signals --------------------------------------------------------------------------- */

/** The smallest company whose signals are posted. */
export const SIGNALS_MIN_CAP = 10e9;
/** How many of the eleven checks must have answered. */
export const SIGNALS_MIN_CHECKS = 8;

/**
 * The stocks Reddit mentions most, most first, that may be posted today: a
 * listed company (the screener's population, so no fund) of at least
 * `SIGNALS_MIN_CAP`, whose signals were not posted in the last
 * `SIGNALS_REPEAT_DAYS`. Empty once today's has been posted.
 */
export function signalsCandidates(social: ApiMarketSocial, caps: ReadonlyMap<string, number>, state: PostState, today: string): ApiMarketSocial['rows'] {
	if (posted(state, `signals:${today}`)) return [];
	const since = addDays(today, -SIGNALS_REPEAT_DAYS);
	const recent = new Set(state.posts.filter((p) => p.kind === 'signals' && p.date > since).map((p) => p.symbol));
	return social.rows
		.filter((r) => (caps.get(r.symbol) ?? 0) >= SIGNALS_MIN_CAP && !recent.has(r.symbol))
		.sort((a, b) => b.mentions - a.mentions);
}

/** The order the meter's cells come in: the groups' checks, read in order. */
const METER_ORDER: readonly string[] = CHECK_GROUPS.flatMap((g) => g.checks);

const SIDES: readonly { verdict: ApiSignalRead['meter'][number]; label: string }[] = [
	{ verdict: 'BULLISH', label: 'Bullish' },
	{ verdict: 'BEARISH', label: 'Bearish' },
	{ verdict: 'NEUTRAL', label: 'Neutral' },
	{ verdict: 'ABSENT', label: 'No data' }
];

/**
 * The Signal Read on a stock Reddit is talking about, as all of its checks
 * (owner, 3 December 2026: Reddit's count chooses the name and is not in the
 * post; the content is the signals). The stance, then every check by side, each
 * by the name the Signals card beside it prints (`CHECK_NAMES[…].card`):
 *
 *   $NVDA's signals are evenly split (on 10 of 11 checks).
 *
 *   Bullish: MACD, Analysts, Retail
 *   Bearish: Trend (20-day), vs S&P (5 days), 200-day trend
 *   Neutral: RSI, Earnings, Options, Insiders
 *   No data: Short interest
 *
 * A side with no checks is left out. A read with a failed input (`partial`),
 * fewer than `SIGNALS_MIN_CHECKS` answers, or a meter that is not one cell a
 * check posts nothing.
 */
export function signalsPost(row: ApiMarketSocial['rows'][number], read: ApiSignalRead, today: string): Post | Skip {
	if (read.partial.length) return { skip: `${row.symbol}'s read is partial: ${read.partial.join(', ')}` };
	if (read.meter.length !== METER_ORDER.length) return { skip: `${row.symbol}'s meter has ${read.meter.length} cells` };
	const answered = read.bullish + read.bearish + read.neutral;
	if (answered < SIGNALS_MIN_CHECKS) return { skip: `${row.symbol}'s read answered ${answered} checks` };

	const lines = SIDES.flatMap(({ verdict, label }) => {
		const names = METER_ORDER.filter((_, i) => read.meter[i] === verdict).map((n) => CHECK_NAMES[n]?.card ?? n);
		return names.length ? [`${label}: ${names.join(', ')}`] : [];
	});
	const head = `$${row.symbol}'s signals ${read.stance} (on ${answered} of ${METER_ORDER.length} checks).`;
	return fits({
		key: `signals:${today}`,
		kind: 'signals',
		date: today,
		symbol: row.symbol,
		text: `${head}\n\n${lines.join('\n')}`,
		reply: `All eleven checks: ${SITE}/terminal/${row.symbol}/signals`,
		card: { kind: 'signals', path: `/terminal/${row.symbol}/signals` }
	});
}
