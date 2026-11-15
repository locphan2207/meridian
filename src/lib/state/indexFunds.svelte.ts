import { closeBefore, withLatest } from '$lib/domain/chart';
import { INDEX_FUNDS, contextTag, sparkline } from '$lib/domain/relative';
import { isExtended, moveBasis } from '$lib/domain/session';
import { bars } from './bars.svelte';
import { live } from './live.svelte';
import { tape } from './tape.svelte';

/**
 * The four index funds — SPY, QQQ, DIA, IWM — as every place that draws them
 * reads them: the price poll's quote, the `1D` session as a sparkline over the
 * previous close, and whether the block has anything to draw at all.
 *
 * One module so two places cannot word or price the four funds two ways: the
 * context block (`terminal/rail/IndexFundsBlock.svelte`, in the right rail from
 * 1600 and under the watchlist below it) and the top bar's strip (#203) both
 * read `indexFunds.rows`. Nothing here fetches on its own; a component that
 * draws the funds calls `load()` from an effect and holds `symbols` on the
 * price poll for as long as it is mounted (`live.hold`), under an owner of its
 * own so two mounts letting go cannot drop each other's funds.
 */
class IndexFundsState {
	/** The four funds' symbols, in the order they are drawn. */
	readonly symbols: string[] = INDEX_FUNDS.map((f) => f.symbol);

	// Nasdaq's own market status, the gate the price chart folds the live price
	// in under — so a sparkline and the chart of the same fund agree.
	#marketOpen = $derived(tape.overview?.status?.toLowerCase() === 'open');

	/** "Today" during the session, else the session's word — see `contextTag`. */
	tag = $derived(contextTag(tape.overview?.session));

	/**
	 * Outside the session a quote's move runs from the last close and the `1D`
	 * line is the regular session alone, as on the chart — so the caption says
	 * both, in the screener's words for the move.
	 */
	basis = $derived.by(() => {
		const session = tape.overview?.session;
		if (!session || session === 'regular') return undefined;
		const move = isExtended(session) ? 'the move since the last close' : moveBasis(session);
		return `Chg % is ${move}; the lines are the regular session only.`;
	});

	rows = $derived(
		INDEX_FUNDS.map((f) => {
			const snap = live.get(f.symbol);
			const intraday = withLatest(bars.get(f.symbol, '1D'), snap, '1D', this.#marketOpen);
			return {
				...f,
				px: snap?.px,
				pct: snap?.pct,
				pending: live.pending(f.symbol),
				tick: live.tick(f.symbol),
				spark: sparkline(intraday, closeBefore(bars.daily(f.symbol), intraday)),
				sparkPending: !bars.settled(f.symbol, '1D')
			};
		})
	);

	/**
	 * Fails only when there is nothing at all to draw. A fund the feed has no
	 * price for is a dash in its own row.
	 */
	failed = $derived(
		live.status === 'error' && INDEX_FUNDS.every((f) => live.get(f.symbol) === undefined)
	);

	/**
	 * Kicking off fetches, from an effect. Idempotent and TTL-gated. Reading the
	 * tape's stamp re-asks for the sparklines on each tape poll, so they follow
	 * the session the way the map does — once a minute per fund at most, which
	 * is the `1D` bars' own TTL. They are not held back for the tape: that
	 * would make each line a second round trip behind it.
	 */
	load(): void {
		void tape.overview?.at;
		for (const symbol of this.symbols) bars.load(symbol, '1D');
	}
}

export const indexFunds = new IndexFundsState();
