import type {
	ApiBar,
	ApiCheckFinding,
	ApiCrowd,
	ApiEarningsHistory,
	ApiEarningsPreview,
	ApiOwnership,
	ApiSignalRead
} from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { checksFor } from './checks';
import type { Failure } from './failure';
import { read, type Read } from './theRead';

/**
 * One symbol's read from its inputs — the one function both meters call.
 *
 * The terminal page assembles the band's read with this, from its stores; the
 * server assembles the watchlist rail's with it too, from the same compositions
 * the page's routes answer from (`lib/server/read.ts`). So the rail cannot run
 * a subset of the checks, or a reimplementation of one: there is one place the
 * inputs become a `CheckInput`, and the rail's row is this function's `meter`
 * after `meterOf` copies it.
 *
 * The view supplies the symbol and the company record, and nothing else here
 * reads it — the checks take positioning, targets, returns, short
 * interest and the reporting slot all from `view.company`. That is what lets the
 * server build a view out of the record alone and still get the band's answer;
 * `signalRead.test.ts` pins it against a view carrying a live price.
 */
export interface ReadInputs {
	/** A year of daily bars, as `bars.daily` holds them. */
	daily: ApiBar[] | undefined;
	crowd: ApiCrowd | undefined;
	ownership: ApiOwnership | undefined;
	/** The insider finding a free slice of the ownership record carries — see `CheckInput.insider`. */
	insider?: ApiCheckFinding;
	ownershipFailure?: Failure;
	earnings: ApiEarningsHistory | ApiEarningsPreview | undefined;
	earningsFailure?: Failure;
	/** For the windows the insider and earnings checks count back over. Tests pin it. */
	now?: number;
}

export function readFor(view: SymbolView | undefined, inputs: ReadInputs): Read {
	const company = view?.company;
	const checks = checksFor({
		view,
		daily: inputs.daily,
		positioning: company?.positioning,
		targets: company?.targets,
		crowd: inputs.crowd,
		ownership: inputs.ownership,
		insider: inputs.insider,
		ownershipFailure: inputs.ownershipFailure,
		earnings: inputs.earnings,
		earningsFailure: inputs.earningsFailure,
		now: inputs.now
	});
	return read(checks, view);
}

/**
 * How many cells a meter has, for a skeleton drawn before any read is in hand.
 * Counted off `readFor` itself over no inputs, so a twelfth check adds a cell.
 */
export const CHECK_COUNT = readFor(undefined, {
	daily: undefined,
	crowd: undefined,
	ownership: undefined,
	earnings: undefined
}).meter.length;

/** What the rail draws of a read: the cells and the counts, no sentence. */
export type MeterRead = Omit<ApiSignalRead, 'symbol' | 'partial' | 'at'>;

/** A `Read` reduced to the meter. Copies; computes nothing. */
export function meterOf(r: Read): MeterRead {
	return {
		meter: [...r.meter],
		bullish: r.bullishCount,
		bearish: r.bearishCount,
		neutral: r.neutralCount,
		absent: r.absentCount,
		stance: r.stance
	};
}

/**
 * The meter in words, for its hover title and its accessible name:
 * "NVDA signals: 7 bullish, 2 bearish, 2 neutral".
 *
 * In the band's vocabulary and order. "No data" is counted only when some
 * check had none, as the band's tally does; with nothing answered the three
 * zeros would be a measurement of nothing, so only the absence is said.
 */
export function tallyOf(symbol: string, m: MeterRead): string {
	const answered = m.bullish + m.bearish + m.neutral;
	const parts = answered
		? [`${m.bullish} bullish`, `${m.bearish} bearish`, `${m.neutral} neutral`]
		: [];
	if (m.absent) parts.push(`${m.absent} no data`);
	return `${symbol} signals: ${parts.join(', ')}`;
}
