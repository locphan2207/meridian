import { INDEX_FUNDS } from '$lib/domain/relative';
import { live } from './live.svelte';

/**
 * The four index funds — SPY, QQQ, DIA, IWM — as every column that draws them
 * reads them: the top bar's strip from 1280 (#203) and the right rail's index
 * block from 1600.
 *
 * One module so the two cannot disagree, with each other or with a terminal
 * opened on SPY: each row is `live`'s snapshot of that fund — the price
 * store's, `/api/snapshots`, all four in its fast tier — and nothing here
 * reads anything of its own. Outside the session the move is the last
 * close's, by the store's own basis.
 *
 * What a row carries is the price and the move, whether the poll has answered
 * yet, and the tick; the sparkline and the caption stay with the rail, which
 * alone draws them. `hold` and `release` put the four on the poll for as long
 * as a column that draws them is mounted (see `live.hold`): each column holds
 * under its own owner, so the rail collapsing does not take the bar's funds
 * off the poll, nor the bar the rail's.
 */
export interface IndexFundRow {
	symbol: string;
	/** The index the fund tracks, "S&P 500". */
	index: string;
	px?: number;
	/** The day move in percent. Absent when the store could not establish it. */
	pct?: number;
	/** Up or down by the move's sign; absent with it. */
	dir?: 'up' | 'down';
	/** Still waiting on the poll's first answer for this fund. */
	pending: boolean;
	tick: ReturnType<typeof live.tick>;
}

export const INDEX_SYMBOLS: string[] = INDEX_FUNDS.map((f) => f.symbol);

class IndexFundsState {
	rows = $derived<IndexFundRow[]>(
		INDEX_FUNDS.map((f) => {
			const snap = live.get(f.symbol);
			const pct = snap?.pct;
			return {
				symbol: f.symbol,
				index: f.index,
				px: snap?.px,
				pct,
				dir: pct === undefined ? undefined : pct >= 0 ? 'up' : 'down',
				pending: live.pending(f.symbol),
				tick: live.tick(f.symbol)
			};
		})
	);

	/** The section has nothing at all to draw: the poll failed and no fund is priced. */
	failed = $derived(live.status === 'error' && INDEX_FUNDS.every((f) => live.get(f.symbol) === undefined));

	/**
	 * Puts the four index funds on the feed under `owner`, with `extra` symbols
	 * beside them. When `options.hot` is set, only the four index funds join the
	 * server's 4-second hot lane; `extra` stays subscribed for push without
	 * spending hot-lane slots.
	 */
	hold(owner: string, extra: string[] = [], options?: { hot?: boolean }): void {
		if (options?.hot && extra.length) {
			live.hold(owner, INDEX_SYMBOLS, { hot: true });
			live.hold(`${owner}:extra`, extra);
			return;
		}
		live.release(`${owner}:extra`);
		live.hold(owner, [...INDEX_SYMBOLS, ...extra], options);
	}

	release(owner: string): void {
		live.release(owner);
		live.release(`${owner}:extra`);
	}
}

export const indexFunds = new IndexFundsState();
