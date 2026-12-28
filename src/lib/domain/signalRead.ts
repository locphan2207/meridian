import type {
	ApiBar,
	ApiCheckFinding,
	ApiCrowd,
	ApiEarningsHistory,
	ApiEarningsLocked,
	ApiOwnership,
	ApiSignalRead
} from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { checksFor } from './checks';
import type { Failure } from './failure';
import { read, type Read } from './theRead';

/**
 * One symbol's read from its inputs — the one function both the terminal and
 * `/api/read` call.
 *
 * The terminal page assembles the band's read with this, from its stores; the
 * server assembles `/api/read` with it too, from the same compositions the
 * page's routes answer from (`lib/server/read.ts`), for the sign-in live card
 * and social posts. So there is one place the inputs become a `CheckInput`.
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
	/** The insider finding a locked ownership answer carries — see `CheckInput.insider`. */
	insider?: ApiCheckFinding;
	ownershipFailure?: Failure;
	earnings: ApiEarningsHistory | ApiEarningsLocked | undefined;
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

/** A read reduced to the meter and counts, without the sentence or wire metadata. */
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
