import type { ApiBar, ApiEarningsPreview } from '$lib/data/api';
import { alignmentText, summarise, type EarningsRow, type Slot } from './earnings';
import { monthDayYear } from './format';

/**
 * The Earnings tab's free slice (Meridian Plus, #360): the newest print as one
 * card, and the rest of the tab as locked tiles.
 *
 * The card is a row of the tab's own `summarise`, over the one print the
 * server kept and the daily bars the terminal already holds, so its surprise,
 * revenue and five windows are the figures the whole tab would draw for that
 * print — never a second computation that could disagree with it.
 *
 * The tiles are counted, not assumed: a name with two prints on file is
 * offered "Print 2", not a "Print 4" it does not have. A name with none gets
 * no card at all, and the tab keeps its own empty state — the lock never
 * stands in for "none".
 */
export interface PrintCard {
	row: EarningsRow;
	/** "Reported Nov 19 2026 · after the close" — the slot only where it is scheduled. */
	when: string;
	/** Which session the windows start from, in the caveat's words. */
	aligned: string;
	/** "Print 2" … one per print the slice withheld, then "Income flow". */
	locked: string[];
}

/**
 * The slot in words, only where the company scheduled it. One read off the
 * volume is an inference, and one the bars cannot place yet is a default;
 * the card's note says how the windows were aligned instead of stating
 * either as when the company reported.
 */
export function slotWords(slot: Slot): string | undefined {
	if (slot.from !== 'schedule') return undefined;
	return slot.hour === 'amc' ? 'after the close' : 'before the open';
}

/** Undefined when the slice has no print — the tab's empty state, not a lock. */
export function printCard(
	slice: Pick<ApiEarningsPreview, 'symbol' | 'prints' | 'earlier'>,
	daily: ApiBar[] | undefined,
	hour: string | undefined
): PrintCard | undefined {
	const [row] = summarise(slice.symbol, slice.prints.slice(0, 1), daily ?? [], hour).rows;
	if (!row) return undefined;
	const slot = slotWords(row.slot);
	return {
		row,
		when: `Reported ${monthDayYear(row.reported)}${slot ? ` · ${slot}` : ''}`,
		aligned: alignmentText(row.slot.from === 'volume', row.slot.from === 'unread'),
		locked: [...slice.earlier.map((_, i) => `Print ${i + 2}`), 'Income flow']
	};
}
