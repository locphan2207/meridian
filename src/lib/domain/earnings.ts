import type { ApiBar, ApiEarningsPrint } from '$lib/data/api';

/**
 * Earnings prints, and how the tape took them.
 *
 * Two halves. The accounting half — what was estimated, what was printed, and
 * the surprise between them — arrives from the upstream already settled. The
 * interesting half is computed here: the *move around each print*, measured off
 * the same daily bars the indicator checks read.
 *
 * ## The five windows, and what each one means
 *
 * Every window is **cumulative from the same anchor**: the last close before
 * the print could be traded. That single choice is what makes the row read as a
 * story rather than five unrelated returns — `+1d` includes the gap, `+1w`
 * includes everything, and the run-up columns measure the move *into* the
 * print rather than one arbitrary session's wobble three days earlier.
 *
 * With `a` the anchor session and `r = a + 1` the first session that could
 * trade on the news:
 *
 * | Column | Measured |
 * | --- | --- |
 * | `d3Before` | close `a−3` → close `a` — the three-session run-up |
 * | `d1Before` | close `a−1` → close `a` — the last session into it |
 * | `gap` | close `a` → **open** `r` — the only window that uses an open |
 * | `d1After` | close `a` → close `r` — the whole first session, gap included |
 * | `w1After` | close `a` → close `a+5` — a trading week from the anchor |
 *
 * ## Which session is the anchor, and the one inference in this file
 *
 * It depends on whether the company reported before the open or after the
 * close, and **no free upstream publishes that for a past print** — Nasdaq's
 * calendar knows `bmo`/`amc` for a *scheduled* report and answers
 * `time-not-supplied` for every date that has already passed.
 *
 * So `hour` here is the company's *standing* reporting slot, taken from its
 * next scheduled report, and it decides which session the reaction begins on.
 * That is an inference, and it is the only one in this module: it moves the
 * window by one session, it never invents a number, and the panel discloses it
 * in as many words. A blanket assumption would be an inference too, and a worse
 * one — Walmart has reported pre-market for decades and NVIDIA post-close, and
 * measuring both the same way would be wrong for one of them every quarter.
 *
 * **When no slot is scheduled, the bars decide, per print.** A company that has
 * just reported has no next date yet, and a date Zacks only projected carries
 * no hour — so the days right after a print, which are when the tab is read,
 * are exactly the days the schedule is silent. Reading that silence as `bmo`
 * put Intel's October 2026 print (after the close on the 29th, −26% on the
 * 30th) on the 29th's −3.6%. The reaction to a print is a volume spike, so the
 * reaction session is whichever of the report day and the session after it
 * traded more shares — 134M against 455M, for that print. Checked against
 * seventeen names with a known standing slot (October 2026), it agreed on 65
 * of 68 prints; the misses were near-ties. It is a second inference, backed by
 * data, and the caption says when it was used. Where it cannot be read — the
 * next session has not traded yet, or a bar carries no volume — the print is
 * read as `bmo`, the date on its face, and the caption says that too. See
 * `slotFor`.
 *
 * Absent when it cannot be computed, never zero and never shortened: a window
 * that runs off either end of the bars we hold has no value, and a row whose
 * print is newer than the newest bar has no reaction at all yet.
 */

/** The move around one print, in percent. Every window is absent-able. */
export interface Reaction {
	/** Three sessions of run-up, ending at the anchor close. */
	d3Before?: number;
	/** The single session into the print. */
	d1Before?: number;
	/** Anchor close to the reaction session's open. */
	gap?: number;
	/** Anchor close to the reaction session's close — the gap and the fade. */
	d1After?: number;
	/** Anchor close to the close five sessions on. */
	w1After?: number;
}

export type EarningsVerdict =
	| 'DOUBLE BEAT'
	| 'DOUBLE MISS'
	| 'MIXED'
	| 'BEAT'
	| 'MISS'
	| 'IN LINE'
	| 'ABSENT';

/** One row of the reaction table: the print, the surprise, and the move. */
export interface EarningsRow {
	period: string;
	reported: string;
	/** `bmo`/`amc` when the upstream carries one. It does not, today. */
	hour?: string;
	/** The slot the reaction windows were measured on, and where it came from. */
	slot: Slot;
	epsEstimate?: number;
	epsActual?: number;
	revenueEstimate?: number;
	revenueActual?: number;
	guidance?: string;
	/** Percent difference from the consensus. Absent when either side is. */
	epsSurprise?: number;
	revenueSurprise?: number;
	verdict: EarningsVerdict;
	reaction: Reaction;
}

/** The closing row of the table. Medians, not means — one blow-out quarter
 * should not decide what a typical print looks like. */
export interface EarningsMedian {
	epsSurprise?: number;
	revenueSurprise?: number;
	reaction: Reaction;
}

export interface EarningsSummary {
	rows: EarningsRow[];
	/** How many quarters the upstream had. The panel labels itself from this. */
	quarters: number;
	median: EarningsMedian;
	/** Prints whose EPS beat, over prints with an EPS verdict at all. */
	epsBeats?: Tally;
	/** Beats on both lines. Absent while no revenue consensus exists to beat. */
	doubleBeats?: Tally;
	/** Prints that gapped up, over prints with a measurable gap. */
	gapUps?: Tally;
	/** The panel's one-sentence read. */
	sentence: string;
}

/** A count over the prints that could answer, rather than over all of them. */
export interface Tally {
	count: number;
	of: number;
}

/* ---- The windows -------------------------------------------------------- */

/** Where a print's slot came from, which the caption discloses. */
export type SlotSource =
	/** The next scheduled report's `bmo`/`amc` — the company's standing slot. */
	| 'schedule'
	/** None scheduled: the busier of the report day and the session after it. */
	| 'volume'
	/** None scheduled and the bars cannot tell yet; read as `bmo`. */
	| 'unread';

export interface Slot {
	hour: 'bmo' | 'amc';
	from: SlotSource;
}

/**
 * Which session a print reacted on, as `bmo` or `amc`, and how that was known.
 *
 * In order: the scheduled `hour` when it names a slot; otherwise the volume of
 * the report day against the session after it — the larger is the reaction, so
 * a busier next session is `amc`; otherwise `bmo`. Volume is only compared when
 * both sessions are in the bars and both carry a volume, and the report day is
 * itself a session: a report dated on a holiday reacts on the next session
 * either way, so there is nothing to read.
 */
export function slotFor(bars: ApiBar[], reported: string, hour?: string): Slot {
	const scheduled = (hour ?? '').trim().toLowerCase();
	if (scheduled.startsWith('amc')) return { hour: 'amc', from: 'schedule' };
	if (scheduled.startsWith('bmo')) return { hour: 'bmo', from: 'schedule' };

	const i = bars.findIndex((b) => b.date >= reported);
	const day = i >= 0 && bars[i].date === reported ? bars[i] : undefined;
	const next = day ? bars[i + 1] : undefined;
	const [v0, v1] = [day?.volume, next?.volume];

	if (!v0 || !v1 || !Number.isFinite(v0) || !Number.isFinite(v1)) {
		return { hour: 'bmo', from: 'unread' };
	}
	return { hour: v1 > v0 ? 'amc' : 'bmo', from: 'volume' };
}

/**
 * The index of the last session that closed before the print could be traded.
 *
 * `bmo` reports land before the open, so the reported date *is* the reaction
 * session and the anchor is the session before it. `amc` reports land after the
 * close, so the reported date is the last quiet session and is itself the
 * anchor. Which one a print is comes from `slotFor`.
 *
 * Returns `-1` when there is no anchor in the bars we hold — a print older than
 * the window, or newer than the newest bar.
 */
function anchorIndex(bars: ApiBar[], reported: string, hour: 'bmo' | 'amc'): number {
	const reaction =
		hour === 'amc'
			? bars.findIndex((b) => b.date > reported)
			: bars.findIndex((b) => b.date >= reported);

	return reaction <= 0 ? -1 : reaction - 1;
}

/** Percent change between two prices. Absent rather than infinite at zero. */
function change(from: number | undefined, to: number | undefined): number | undefined {
	if (from === undefined || to === undefined) return undefined;
	if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0) return undefined;
	return ((to - from) / from) * 100;
}

/**
 * The five windows around one print.
 *
 * `bars` must be daily and oldest-first, which is what `/api/bars` answers and
 * what `bars.daily()` holds. Handing it an intraday series would produce five
 * numbers under labels that mean days — the same class of error as computing a
 * fourteen-*bar* RSI and calling it RSI 14.
 */
export function reactionFor(bars: ApiBar[], reported: string, hour?: string): Reaction {
	if (!bars.length || !reported) return {};

	const a = anchorIndex(bars, reported, slotFor(bars, reported, hour).hour);
	if (a < 0) return {};

	const at = (i: number): ApiBar | undefined => (i >= 0 && i < bars.length ? bars[i] : undefined);
	const anchor = bars[a].close;
	const reaction = at(a + 1);

	return {
		d3Before: change(at(a - 3)?.close, anchor),
		d1Before: change(at(a - 1)?.close, anchor),
		gap: change(anchor, reaction?.open),
		d1After: change(anchor, reaction?.close),
		w1After: change(anchor, at(a + 5)?.close)
	};
}

/* ---- The accounting ----------------------------------------------------- */

/**
 * The newest reported print — by report date, newest first — or `undefined`.
 *
 * The Earnings check's choice, and the Earnings tab's: a locked answer from
 * `/api/earnings` carries every print as a mark and the check picks from it
 * here exactly as from a whole history, so the verdict is the same by plan.
 */
export function newestPrint<P extends { reported: string }>(prints: readonly P[]): P | undefined {
	return [...prints].sort((a, b) => b.reported.localeCompare(a.reported))[0];
}

/**
 * Percent difference from consensus.
 *
 * Divided by the *magnitude* of the estimate, so a loss that came in smaller
 * than feared reads as a beat rather than a miss. A zero consensus has no
 * percentage to express — beating nothing by a cent is not an infinite
 * surprise — so it answers absent.
 */
export function surpriseOf(estimate?: number, actual?: number): number | undefined {
	if (estimate === undefined || actual === undefined) return undefined;
	if (!Number.isFinite(estimate) || !Number.isFinite(actual) || estimate === 0) return undefined;
	return ((actual - estimate) / Math.abs(estimate)) * 100;
}

/**
 * The pill at the end of the accounting columns.
 *
 * Two lines when both have a consensus, one when only EPS does — which is every
 * print today, because no keyless upstream publishes a revenue consensus. The
 * two-line vocabulary is kept rather than deleted: the column is on screen, and
 * if a source for it ever appears the verdict already knows what to say.
 */
export function verdictFor(epsSurprise?: number, revenueSurprise?: number): EarningsVerdict {
	const eps = side(epsSurprise);
	const revenue = side(revenueSurprise);

	if (eps === undefined) return 'ABSENT';

	if (revenue !== undefined) {
		if (eps > 0 && revenue > 0) return 'DOUBLE BEAT';
		if (eps < 0 && revenue < 0) return 'DOUBLE MISS';
		return 'MIXED';
	}

	return eps > 0 ? 'BEAT' : eps < 0 ? 'MISS' : 'IN LINE';
}

function side(surprise?: number): number | undefined {
	return surprise === undefined ? undefined : Math.sign(surprise);
}

/* ---- Medians ------------------------------------------------------------ */

/**
 * The middle value, or the mean of the two middle ones.
 *
 * Absent values are dropped rather than treated as zero: a median over four
 * quarters where one has no gap is the median of the three that do, and saying
 * so is the difference between a typical move and a diluted one.
 */
export function median(values: (number | undefined)[]): number | undefined {
	const present = values
		.filter((v): v is number => v !== undefined && Number.isFinite(v))
		.sort((a, b) => a - b);

	if (!present.length) return undefined;

	const mid = Math.floor(present.length / 2);
	return present.length % 2 ? present[mid] : (present[mid - 1] + present[mid]) / 2;
}

/* ---- The sentence ------------------------------------------------------- */

const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/**
 * "three" up to eight, the numeral beyond it.
 *
 * Exported because the panel's own labels spell the same count the sentence
 * does — "Across four prints" above a sentence saying "four" reads as one
 * voice, and two spellings of the same number reads as two.
 */
export function countWord(n: number): string {
	return WORDS[n] ?? String(n);
}

/**
 * One English sentence over the prints, in the voice Signal Read uses.
 *
 * It states only what it counted. Every clause is guarded on having something
 * to count, because a name with one reported quarter and a name with four are
 * different claims and the sentence has to be able to make the smaller one.
 */
function sentenceFor(symbol: string, rows: EarningsRow[]): string {
	const name = symbol || 'This name';

	if (!rows.length) return `${name} has no reported quarters on file.`;

	const judged = rows.filter((r) => r.epsSurprise !== undefined);
	const gapped = rows.filter((r) => r.reaction.gap !== undefined);

	if (!judged.length) {
		return `${name} has ${countWord(rows.length)} reported ${plural(rows.length, 'quarter')} on file, with no consensus to measure them against.`;
	}

	const beats = judged.filter((r) => (r.epsSurprise ?? 0) > 0).length;
	const opening =
		beats === judged.length
			? `${name} has beaten on EPS in all ${countWord(judged.length)} of its last ${plural(judged.length, 'print')}`
			: beats === 0
				? `${name} has missed on EPS in all ${countWord(judged.length)} of its last ${plural(judged.length, 'print')}`
				: `${name} has beaten on EPS in ${countWord(beats)} of its last ${countWord(judged.length)} prints`;

	// Nothing to say about the tape yet — the bars behind the reaction have not
	// landed, or the prints predate them. The accounting half still reads.
	if (!gapped.length) return `${opening}.`;

	const ups = gapped.filter((r) => (r.reaction.gap ?? 0) > 0).length;
	const downs = gapped.length - ups;

	// The interesting case, and the one the design's own sentence is built on:
	// the beats and the tape disagree. "Still" is doing real work — it only
	// belongs when the two halves point opposite ways.
	if (beats > judged.length / 2 && downs >= ups) {
		return `${opening}, and the tape has still gapped it down on ${countWord(downs)} — the follow-through, not the beat, is the question.`;
	}

	if (beats < judged.length / 2 && ups > downs) {
		return `${opening}, and the tape has bid it up on ${countWord(ups)} regardless — the reaction is not tracking the print.`;
	}

	return `${opening}, and the tape gapped it up on ${countWord(ups)} of ${countWord(gapped.length)}.`;
}

function plural(n: number, noun: string): string {
	return n === 1 ? noun : `${noun}s`;
}

/* ---- Composition -------------------------------------------------------- */

/**
 * Everything the Earnings tab draws, from the two reads it has.
 *
 * One computation with several consumers, which is the pattern the drawer
 * already keeps: the table, the bar cards, the three tiles and the sentence are
 * all reductions of this one result, so none of them can disagree with another
 * about how many prints beat or which way the tape took them.
 *
 * `bars` may be empty while they are still loading, and that is not an error
 * state — the accounting columns render and the reaction columns are absent,
 * which is exactly what they are at that moment.
 */
export function summarise(
	symbol: string,
	prints: ApiEarningsPrint[],
	bars: ApiBar[],
	hour?: string
): EarningsSummary {
	const rows = prints.map((p): EarningsRow => {
		const epsSurprise = surpriseOf(p.epsEstimate, p.epsActual);
		const revenueSurprise = surpriseOf(p.revenueEstimate, p.revenueActual);

		return {
			period: p.period,
			reported: p.reported,
			hour: p.hour,
			slot: slotFor(bars, p.reported, hour),
			epsEstimate: p.epsEstimate,
			epsActual: p.epsActual,
			revenueEstimate: p.revenueEstimate,
			revenueActual: p.revenueActual,
			guidance: p.guidance,
			epsSurprise,
			revenueSurprise,
			verdict: verdictFor(epsSurprise, revenueSurprise),
			reaction: reactionFor(bars, p.reported, hour)
		};
	});

	const judged = rows.filter((r) => r.epsSurprise !== undefined);
	const onBothLines = rows.filter(
		(r) => r.epsSurprise !== undefined && r.revenueSurprise !== undefined
	);
	const gapped = rows.filter((r) => r.reaction.gap !== undefined);

	return {
		rows,
		quarters: rows.length,
		median: {
			epsSurprise: median(rows.map((r) => r.epsSurprise)),
			revenueSurprise: median(rows.map((r) => r.revenueSurprise)),
			reaction: {
				d3Before: median(rows.map((r) => r.reaction.d3Before)),
				d1Before: median(rows.map((r) => r.reaction.d1Before)),
				gap: median(rows.map((r) => r.reaction.gap)),
				d1After: median(rows.map((r) => r.reaction.d1After)),
				w1After: median(rows.map((r) => r.reaction.w1After))
			}
		},
		// A tally over nothing is absent rather than `0 / 0`, so the tile draws a
		// dash instead of asserting that no print beat.
		epsBeats: judged.length
			? { count: judged.filter((r) => (r.epsSurprise ?? 0) > 0).length, of: judged.length }
			: undefined,
		doubleBeats: onBothLines.length
			? {
					count: onBothLines.filter((r) => r.verdict === 'DOUBLE BEAT').length,
					of: onBothLines.length
				}
			: undefined,
		gapUps: gapped.length
			? { count: gapped.filter((r) => (r.reaction.gap ?? 0) > 0).length, of: gapped.length }
			: undefined,
		sentence: sentenceFor(symbol, rows)
	};
}

/* ---- The next report ---------------------------------------------------- */

/**
 * Whole days from now to a scheduled date. Negative once it is past.
 *
 * Both sides are reduced to a calendar day before subtracting, so "tomorrow" is
 * 1 whether it is asked at nine in the morning or eleven at night. Subtracting
 * the raw instants instead would answer 0 for most of today and make the
 * countdown flicker between two numbers over the course of an afternoon.
 *
 * The local calendar day is the right one here: a report scheduled for the 20th
 * is "in two days" to a reader whose Tuesday it is, whatever UTC thinks.
 */
export function daysUntil(isoDate: string, now: number = Date.now()): number | undefined {
	const [y, m, d] = (isoDate ?? '').split('-').map(Number);
	if (!y || !m || !d || m < 1 || m > 12) return undefined;

	const today = new Date(now);
	const from = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
	return Math.round((Date.UTC(y, m - 1, d) - from) / 86_400_000);
}

/* ---- The bar cards' words ------------------------------------------------ */

/**
 * Which way a print's verdict points, for its mark (#242): a beat points up, a
 * miss down, a split or an in-line print is level, and a print with no EPS
 * surprise to judge has no mark at all — absent draws nothing.
 */
export function verdictLean(verdict: EarningsVerdict): 'up' | 'down' | 'level' | undefined {
	if (verdict === 'DOUBLE BEAT' || verdict === 'BEAT') return 'up';
	if (verdict === 'DOUBLE MISS' || verdict === 'MISS') return 'down';
	if (verdict === 'MIXED' || verdict === 'IN LINE') return 'level';
	return undefined;
}

/** The verdict as the word beside its mark, in sentence case: "Double beat". */
export function verdictWord(verdict: EarningsVerdict): string {
	if (verdict === 'ABSENT') return 'No verdict';
	const lower = verdict.toLowerCase();
	return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * "EPS 2.05 vs 1.98 est" — the print against its consensus, on the card under
 * the verdict. A side that is missing is a dash, never a zero; with neither
 * there is no line.
 */
export function epsAgainst(actual?: number, estimate?: number): string | undefined {
	if (epsText(actual) === '—' && epsText(estimate) === '—') return undefined;
	return `EPS ${epsText(actual)} vs ${epsText(estimate)} est`;
}

/** One EPS figure as the cards print it — `2.05`, `−0.43` — or a dash. */
export function epsText(v?: number): string {
	return v === undefined || !Number.isFinite(v) ? '—' : `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`;
}

/**
 * Which session the reactions were measured from, as the caveat words it:
 * the company's standing slot, or — with none scheduled — the busier of the
 * two sessions by volume, or the report day itself.
 */
export function alignmentText(fromVolume: boolean, unread: boolean): string {
	if (fromVolume)
		return `the busier of the report day and the next session, by volume, since none is scheduled.${unread ? ' A print whose next session has not traded yet is read as before the open.' : ''}`;
	if (unread) return 'the report day, as for a report before the open, since none is scheduled.';
	return "this company's usual one.";
}

/**
 * The tab's caveats, one sentence or two each: what a move is, which session
 * it is measured from (and, while Nasdaq's surprise table is silent, where
 * the report days came from), why there is no revenue consensus, and where
 * the market's price for a move lives. The tab sets them as one paragraph
 * under the whole strip (#446), since every one is about all four quarters.
 * The last pointed at "each expiry's expected move" until the chain lost its
 * implied vol (26 November 2026); the chain tab now shows the at-the-money
 * straddle in its place, and the note names that.
 */
export function earningsCaveats(alignment: string, fromCalendar: boolean): string[] {
	return [
		'Moves are closing prices around the print, measured from the last close before it. A gap is that close to the next open.',
		`Past reports carry no published session, so the windows are aligned to ${alignment}`,
		...(fromCalendar
			? ["Report days are read off Nasdaq's earnings calendar, because its surprise table is not answering."]
			: []),
		'No keyless source publishes a revenue consensus, so the next print shows its EPS estimate only.',
		'What the options market charges for a move, the at-the-money straddle, is on the Option chain tab.'
	];
}
