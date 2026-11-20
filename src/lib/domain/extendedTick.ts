/**
 * The extended print's tick flash: whether an answer is a new price.
 *
 * The header flashes the pre- or after-hours price when an answer carries a
 * different price from the one on screen, in the same session — the
 * headline's own treatment (`state/live.svelte.ts` `Tick`). Anything else
 * keeps the tick it had: the first print of a page, a session that changed,
 * an answer with no price, and **the same answer written twice**.
 *
 * That last case is why this is a function of its own. `state/company.svelte.ts`
 * lands the print the moment `/api/extended` answers, rather than holding it
 * until the company record and the news have answered too — on a cold server
 * that held the one moving price on the page for six seconds behind an
 * unrelated read (`check:ui` dayMove, 20 November 2026). The pass then writes
 * the record whole, the print again with it, and that second write must not
 * flash a price that did not move.
 *
 * Pure. The shape is `Tick`'s, restated: the domain does not import state.
 */

export interface PrintTick {
	dir: 'up' | 'down';
	seq: number;
}

interface Print {
	session: string;
	px?: number;
}

export function extendedTick(
	was: Print | undefined,
	next: Print | undefined,
	prev: PrintTick | undefined
): PrintTick | undefined {
	if (next?.px === undefined || was?.px === undefined) return prev;
	if (next.session !== was.session || next.px === was.px) return prev;
	return { dir: next.px > was.px ? 'up' : 'down', seq: (prev?.seq ?? 0) + 1 };
}
