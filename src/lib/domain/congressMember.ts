/**
 * The member page, `/politicians/{bioguide}`: one sitting member's six
 * months of trades, the filings behind them and the latest annual report's
 * holdings — as wire shapes, as a sentence, as a timeline.
 *
 * `congressArchive.ts` keeps the documents and `congressFeed.ts` turns pack
 * rows into trades; this is what the member page adds over them. Pure, so
 * each reduction the page draws — the sentence, the tiles, the most-traded
 * list, where a bar sits on the timeline — is a decision with a test.
 *
 * ## Six months, by filing date
 *
 * The page covers what is kept: filings dated from `retentionCutoff(today)`
 * to today (decision 4). The rows live in member-year packs, keyed by the
 * **trade** year, so a filing from the window can hold a trade from the year
 * before it — a late filer's December — and the page reads the trade years
 * from the year before the cut-off's to today's (`memberYearsOf`): two or
 * three documents.
 *
 * ## No dollar total, ever
 *
 * The issue's rule: an amount is the range the filer ticked, never a midpoint
 * and never a sum. The design board drew "Value as filed" as one low–high
 * figure, which is a sum of ranges; that tile is not built, and the sentence
 * says how many trades and which way, never how much. The timeline already
 * draws every band where it was traded, which is the distribution a tile
 * could only have summarised.
 *
 * ## Paper is a line, not a count
 *
 * A scanned report is not itemised (decision 2): it is in the filings list
 * with its link, and in one line under the record — "3 reports filed on
 * paper, not itemised — view PDFs". The sentence counts rows, and mentions
 * paper only when paper is all there is, so a member who files on paper is
 * not described as having made no trades.
 */

import type {
	ApiCongressFiling,
	ApiCongressHolding,
	ApiCongressHoldings,
	ApiCongressMember,
	ApiCongressTrade
} from '$lib/data/api';
import { ownerOf } from './congress';
import { isShown, monthOf, type FilingEntry, type MemberYearPack } from './congressArchive';
import { assetName, bandSteps, isSale, longDate, tradeOf } from './congressFeed';
import type { StoredHoldings } from './congressHoldings';
import { VALUE_BANDS } from './houseAnnual';

/* ---- What to read ---------------------------------------------------------- */

/** The trade years whose member-year packs can hold a row filed from `since` to `today`. */
export function memberYearsOf(since: string, today: string): number[] {
	const out: number[] = [];
	for (let y = Number(since.slice(0, 4)) - 1; y <= Number(today.slice(0, 4)); y++) out.push(y);
	return out;
}

/* ---- Wire shapes ------------------------------------------------------------ */

/** `Pelosi, Nancy`, the index's order — what a filing entry carries for the filer. */
const asFiled = (m: ApiCongressMember) => {
	const words = m.name.split(/\s+/);
	return words.length > 1 ? `${words.at(-1)}, ${words.slice(0, -1).join(' ')}` : m.name;
};

/** `CA11`, the index's seat, for a member's own rows. */
const seatOf = (m: ApiCongressMember) => `${m.state}${String(m.district ?? 0).padStart(2, '0')}`;

/**
 * A member's trades from their member-year packs: rows filed from `since` to
 * `today` that the amendment rule leaves standing, newest filing first as the
 * feed orders them. `entries` is the member document's filing list, for each
 * PDF's link; a row whose filing it does not list — the member document
 * failed, or lags a run — takes a link built from its filing year, which is
 * the index the Clerk files nearly every report under. Paper has no rows.
 */
export function memberTradesOf(
	packs: readonly (MemberYearPack | null)[],
	member: ApiCongressMember,
	entries: ReadonlyMap<string, FilingEntry>,
	since: string,
	today: string,
	urlOf: (entry: FilingEntry) => string
): ApiCongressTrade[] {
	const out: ApiCongressTrade[] = [];
	const seen = new Set<string>();
	for (const pack of packs) {
		if (!pack || pack.member !== member.id) continue;
		for (const row of pack.rows) {
			if (row.filed < since || row.filed > today || !isShown(row)) continue;
			const entry: FilingEntry = entries.get(row.filing) ?? {
				id: row.filing,
				filed: row.filed,
				state: 'read',
				year: Number(row.filed.slice(0, 4)),
				member: member.id,
				name: asFiled(member),
				seat: seatOf(member)
			};
			if (entry.state === 'paper') continue;
			const t = tradeOf(row, entry, urlOf(entry));
			if (seen.has(t.id)) continue;
			seen.add(t.id);
			out.push(t);
		}
	}
	return out.sort((a, b) => {
		if (a.filed !== b.filed) return a.filed < b.filed ? 1 : -1;
		if (a.filing !== b.filing) return a.filing < b.filing ? 1 : -1;
		return Number(a.id.split('#')[1]) - Number(b.id.split('#')[1]);
	});
}

/** A filing entry as the member page lists it. */
export function filingOf(e: FilingEntry, url: string): ApiCongressFiling {
	const f: ApiCongressFiling = { id: e.id, filed: e.filed, url, state: e.state };
	if (e.pages !== undefined) f.pages = e.pages;
	if (e.expected !== undefined && e.read !== undefined) f.rows = { expected: e.expected, read: e.read };
	return f;
}

/** The stored annual report as the wire carries it. */
export function holdingsOf(h: StoredHoldings): ApiCongressHoldings {
	const out: ApiCongressHoldings = { id: h.id, year: h.year, filed: h.filed, url: h.url, kind: h.kind, state: h.state };
	if (h.scheduleA) out.scheduleA = h.scheduleA;
	if (h.expected !== undefined && h.read !== undefined) out.rows = { expected: h.expected, read: h.read };
	if (h.assets) {
		out.assets = h.assets.map((a) => {
			const row: ApiCongressHolding = { asset: a.asset, value: a.value };
			if (a.subholding) row.account = a.subholding;
			const owner = ownerOf(a.owner);
			if (owner) row.owner = owner;
			if (a.assetType) row.assetType = a.assetType;
			if (a.symbol) row.symbol = a.symbol;
			if (a.valueBand !== undefined) row.band = a.valueBand;
			if (a.unread?.length) row.unread = [...a.unread];
			return row;
		});
	}
	return out;
}

/* ---- Cells ------------------------------------------------------------------- */

const SHORT_VALUES = [
	'None', '$1–$1K', '$1K–$15K', '$15K–$50K', '$50K–$100K', '$100K–$250K', '$250K–$500K',
	'$500K–$1M', '$1M–$5M', '$5M–$25M', '$25M–$50M', 'Over $50M', 'Spouse/DC over $1M'
];

// One label per step on the form.
if (SHORT_VALUES.length !== VALUE_BANDS.length) throw new Error('SHORT_VALUES is out of step with VALUE_BANDS');

/** A Schedule A value as the Holdings list prints it; an exact figure or `Undetermined` as filed. */
export function valueLabel(h: Pick<ApiCongressHolding, 'band' | 'value'>): string {
	return h.band !== undefined && h.band < SHORT_VALUES.length ? SHORT_VALUES[h.band] : h.value || '—';
}

/** "Filed on paper — view PDF" and the rest of the Holdings view's one-line states. */
export function holdingsLine(h: ApiCongressHoldings): string {
	const report = `${h.year} annual report${h.kind === 'amendment' ? ' (amended)' : ''}`;
	const filed = `filed ${longDate(h.filed)}, ${h.filed.slice(0, 4)}`;
	switch (h.state) {
		case 'paper':
			return `The ${report}, ${filed}, is on paper and not transcribed.`;
		case 'missing':
			return `The ${report}, ${filed}, is listed by the Clerk but its PDF could not be found.`;
		default:
			return `From the ${report}, ${filed}. It is a year behind, and trades filed since are not added to it.`;
	}
}

/* ---- Issuers ------------------------------------------------------------------- */

/** One issuer, however many rows name it: the symbol when it resolved, else the asset's name. */
export const issuerKey = (t: Pick<ApiCongressTrade, 'symbol' | 'asset'>) =>
	t.symbol ? `$${t.symbol}` : assetName(t.asset).toLowerCase();

export interface Issuer {
	key: string;
	symbol?: string;
	name: string;
	trades: number;
}

/** Issuers by trades, most first, then by name. Unread assets are not an issuer. */
export function issuersOf(trades: readonly ApiCongressTrade[]): Issuer[] {
	const by = new Map<string, Issuer>();
	for (const t of trades) {
		if (t.unread?.includes('asset')) continue;
		const key = issuerKey(t);
		const i = by.get(key) ?? { key, name: assetName(t.asset), trades: 0 };
		if (t.symbol) i.symbol = t.symbol;
		i.trades++;
		by.set(key, i);
	}
	return [...by.values()].sort((a, b) => b.trades - a.trades || a.name.localeCompare(b.name));
}

export interface MostTraded {
	top: Issuer[];
	/** What the list leaves out: trades and issuers. Zero when it shows them all. */
	rest: { trades: number; issuers: number };
}

/** The side panel's most-traded list, and the line under it. */
export function mostTraded(trades: readonly ApiCongressTrade[], limit = 5): MostTraded {
	const all = issuersOf(trades);
	const top = all.slice(0, limit);
	const rest = all.slice(limit);
	return { top, rest: { trades: rest.reduce((n, i) => n + i.trades, 0), issuers: rest.length } };
}

/* ---- The tiles ----------------------------------------------------------------- */

export interface MemberStats {
	trades: number;
	/** Every report in the six months, paper and missing included. */
	filings: number;
	issuers: number;
	/** The newest trade date read; absent when no row has one. */
	lastTraded?: string;
}

export function memberStats(trades: readonly ApiCongressTrade[], filings: readonly ApiCongressFiling[]): MemberStats {
	const out: MemberStats = { trades: trades.length, filings: filings.length, issuers: issuersOf(trades).length };
	const last = trades.reduce((d, t) => (t.traded && t.traded > d ? t.traded : d), '');
	if (last) out.lastTraded = last;
	return out;
}

/* ---- Words ------------------------------------------------------------------------ */

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const spell = (n: number) => WORDS[n] ?? String(n);
const plural = (n: number, word: string) => `${word}${n === 1 ? '' : 's'}`;
const stop = (s: string) => (s.endsWith('.') ? s : `${s}.`);

/** `2026-07-23` → `July 23`, with the year when it is not `today`'s. */
const dated = (iso: string, today: string) =>
	iso.slice(0, 4) === today.slice(0, 4) ? longDate(iso) : `${longDate(iso)}, ${iso.slice(0, 4)}`;

/**
 * The header's sentence, in the views' voice: how many trades, which way,
 * over which dates, the issuer most of them were in, and whose name they were
 * in when the form says so for every one —
 *
 * > Nancy Pelosi disclosed eight trades in the last six months, all of them
 * > purchases made between July 23 and September 7 — four in Bloom Energy,
 * > every one in a spouse’s name.
 *
 * No amount: ranges are not summed (module docblock). The issuer is named
 * only when it has at least two trades and strictly more than any other, as
 * the feed names its most active member. Paper is mentioned only when it is
 * all there is. A read that failed says so rather than "no trades".
 */
export function memberSentence(input: {
	name: string;
	trades: readonly ApiCongressTrade[];
	paper: number;
	today: string;
	/** The transactions could not be read: say so, never "no trades". */
	failed?: boolean;
}): string {
	const { name, trades, paper, today, failed } = input;
	if (failed) return `${name}’s trades could not be read; the filings and holdings below stand on their own.`;
	const n = trades.length;
	if (!n) {
		if (paper) {
			return `${name} filed ${spell(paper)} ${plural(paper, 'report')} in the last six months, ${paper === 1 ? 'on paper' : 'all on paper'}, so none of the trades are itemised.`;
		}
		return `No trades disclosed by ${name} in the last six months.`;
	}

	const buys = trades.filter((t) => t.kind === 'purchase').length;
	const sales = trades.filter((t) => isSale(t.kind)).length;
	const dates = trades.map((t) => t.traded).filter((d): d is string => !!d).sort();
	const span =
		dates.length === 0
			? ''
			: dates[0] === dates.at(-1)
				? ` made on ${dated(dates[0], today)}`
				: ` made between ${dated(dates[0], today)} and ${dated(dates.at(-1)!, today)}`;

	let head = `${name} disclosed ${spell(n)} ${plural(n, 'trade')} in the last six months`;
	if (n === 1) {
		head += `, ${buys ? 'a purchase' : sales ? 'a sale' : 'a trade'}${span}`;
	} else if (buys === n || sales === n) {
		head += `, all of them ${buys === n ? 'purchases' : 'sales'}${span}`;
	} else if (buys || sales) {
		head += `, ${spell(buys)} ${plural(buys, 'purchase')} and ${spell(sales)} ${plural(sales, 'sale')}`;
	}

	const tails: string[] = [];
	const issuers = issuersOf(trades);
	if (n > 1 && issuers.length === 1) tails.push(`all in ${issuers[0].name}`);
	else if (issuers.length > 1 && issuers[0].trades >= 2 && issuers[0].trades > issuers[1].trades) {
		tails.push(`${spell(issuers[0].trades)} in ${issuers[0].name}`);
	}
	const owner = trades[0].owner;
	if (owner && trades.every((t) => t.owner === owner)) {
		const whose = owner === 'spouse' ? 'a spouse’s name' : owner === 'child' ? 'a dependent child’s name' : 'joint names';
		tails.push(`${n === 1 ? 'in' : 'every one in'} ${whose}`);
	}
	return stop(tails.length ? `${head} — ${tails.join(', ')}` : head);
}

/** "3 reports filed on paper, not itemised" — the one line paper gets. Empty for none. */
export function paperLine(filings: readonly ApiCongressFiling[]): string {
	const n = filings.filter((f) => f.state === 'paper').length;
	if (!n) return '';
	return `${n === 1 ? 'One report' : `${n} reports`} filed on paper, not itemised`;
}

/* ---- The timeline ------------------------------------------------------------------- */

export interface TimelineMark {
	id: string;
	/** 0–1 across the axis. */
	x: number;
	/** The bar's height in the form's steps, 1–11; an exact figure or unread amount draws one. */
	steps: number;
	/** Above the line for a purchase, below for a sale; an exchange or unread type sits above in ink. */
	side: 'up' | 'down' | 'none';
	/** Which of the day's bars on its side this is, from 0, so a day's trades stand side by side. */
	slot: number;
	traded: string;
}

export interface Timeline {
	from: string;
	to: string;
	marks: TimelineMark[];
	/** Month starts inside the axis, for its labels. */
	months: { x: number; month: string }[];
}

const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/**
 * Where each trade sits: by date traded, from the window's first day — or
 * the oldest trade, when a late filing reaches back further — to today. A
 * trade with no readable date is not drawn (the table still lists it).
 */
export function timelineOf(trades: readonly ApiCongressTrade[], since: string, today: string): Timeline {
	const dated = trades.filter((t): t is ApiCongressTrade & { traded: string } => !!t.traded);
	const from = dated.reduce((d, t) => (t.traded < d ? t.traded : d), since);
	const to = dated.reduce((d, t) => (t.traded > d ? t.traded : d), today);
	const span = Math.max(1, dayMs(to) - dayMs(from));
	const at = (iso: string) => (dayMs(iso) - dayMs(from)) / span;

	const slots = new Map<string, number>();
	const marks = [...dated]
		.sort((a, b) => (a.traded < b.traded ? -1 : a.traded > b.traded ? 1 : a.id < b.id ? -1 : 1))
		.map((t): TimelineMark => {
			const side = t.kind === 'purchase' ? 'up' : isSale(t.kind) ? 'down' : 'none';
			const key = `${t.traded}:${side === 'down' ? 'down' : 'up'}`;
			const slot = slots.get(key) ?? 0;
			slots.set(key, slot + 1);
			return { id: t.id, x: at(t.traded), steps: Math.max(1, bandSteps(t.band)), side, slot, traded: t.traded };
		});

	const months: Timeline['months'] = [];
	let [y, m] = monthOf(from).split('-').map(Number);
	for (;;) {
		if (++m > 12) {
			m = 1;
			y++;
		}
		const month = `${y}-${String(m).padStart(2, '0')}`;
		const first = `${month}-01`;
		if (first > to) break;
		months.push({ x: at(first), month });
	}
	return { from, to, marks, months };
}
