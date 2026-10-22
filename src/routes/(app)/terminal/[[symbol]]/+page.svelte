<script lang="ts">
	import { page } from '$app/state';
	import { emptyView } from '$lib/data/view';
	import { chartReadout, closeBefore, withLatest } from '$lib/domain/chart';
	import { checksFor } from '$lib/domain/checks';
	import { quoteView } from '$lib/domain/quote';
	import { read } from '$lib/domain/theRead';
	import { bars } from '$lib/state/bars.svelte';
	import { chain } from '$lib/state/chain.svelte';
	import { company } from '$lib/state/company.svelte';
	import { crowd } from '$lib/state/crowd.svelte';
	import { earningsHistory } from '$lib/state/earningsHistory.svelte';
	import { ownership } from '$lib/state/ownership.svelte';
	import { social } from '$lib/state/social.svelte';
	import { live, quoteOf } from '$lib/state/live.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { session } from '$lib/state/session.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import { viewport } from '$lib/state/viewport.svelte';

	import QuoteHeader from '$lib/terminal/QuoteHeader.svelte';
	import TheRead from '$lib/terminal/TheRead.svelte';
	import Toolbar from '$lib/terminal/Toolbar.svelte';
	import PriceChart from '$lib/terminal/chart/PriceChart.svelte';
	import TradingViewChart from '$lib/terminal/chart/TradingViewChart.svelte';
	import { tradingViewChart } from '$lib/terminal/chart/source';
	import Drawer from '$lib/terminal/drawer/Drawer.svelte';
	import RightRail from '$lib/terminal/RightRail.svelte';

	/*
	 * Syncing an outside system (the URL) into local state — a legitimate use of
	 * `$effect`. Do NOT reach for it to compute values from other state; that is
	 * what `$derived` is for.
	 *
	 * The coverage check that used to guard this is gone. It read
	 * `isCovered(symbol)` against a thirteen-name fixture, so navigating to
	 * `/terminal/NFLX` silently kept whatever was already open — the URL said one
	 * thing and the screen showed another. Every listed symbol is fetched the
	 * same way now, so any ticker is one the terminal can open.
	 */
	$effect(() => {
		const symbol = page.params.symbol?.toUpperCase();
		// `select` even when it is already open, so a URL naming the default
		// still counts as a choice the account's opening symbol must not undo.
		if (symbol) selection.select(symbol);
	});

	/*
	 * With no symbol in the URL, a signed-in reader opens on their own list's
	 * top — which is not known until `/api/me` answers. Waiting for it, rather
	 * than drawing NVDA and swapping, costs one same-origin round trip on a bare
	 * `/terminal` and nothing anywhere else: a URL symbol or a click is drawn
	 * at once, and a signed-out visit settles on the same request. Empty means
	 * "not yet": the workspace draws its own loading state — every panel's
	 * skeleton — and names and fetches nothing, rather than loading a name it is
	 * about to drop.
	 */
	const symbol = $derived(
		page.params.symbol || selection.chosen || session.settled ? selection.symbol : ''
	);

	/*
	 * The page is where fetching is kicked off, and the only place it is.
	 *
	 * Every one of these is idempotent and TTL-gated, so this effect reruns
	 * freely and the wire stays quiet. Reading a store is pure — the loads live
	 * here precisely so that no `$derived` below ever triggers a request while
	 * Svelte is computing it.
	 */
	$effect(() => {
		if (!symbol) return;

		// The open symbol joins the price poll for as long as it is open. The
		// watchlist's symbols are tracked by the shell, and the right rail holds
		// its own funds while it is mounted.
		live.track([symbol]);

		company.load(symbol);
		company.focus(symbol);
		crowd.load(symbol);
		social.load(symbol);
		bars.load(symbol, terminal.range);
		chain.load(symbol, terminal.expiry);
		// Six-hour TTL and two upstream reads, so it is started here with the
		// rest rather than gated on the tab being open — the same call this
		// effect makes for the chain, and for the same reason.
		earningsHistory.load(symbol);
		// Same call, same reasoning: an hour-long TTL over two upstream reads, so
		// it starts here rather than waiting for the tab to be opened.
		ownership.load(symbol);

		// Fear & greed is market-wide, and the drawer shows it. Cheap to ask for
		// here because the store is reference-counted and the shell already
		// started it.
		tape.load();

		/*
		 * The per-symbol view positions — the news index and the chosen expiry —
		 * used to be reset here. They are reset in `selection.select()` now (the
		 * news index has since gone, with the reading pane it selected for), and
		 * both halves of that move matter:
		 *
		 * This effect reruns on `terminal.range` and `terminal.expiry` too, so
		 * resetting `newsIndex` here meant changing the chart range scrolled the
		 * news list back to the top. And `terminal.expiry` is *read* three lines
		 * up by `chain.load` — writing it here would both self-invalidate the
		 * effect and wipe the expiry the user had just clicked.
		 *
		 * `selection.select()` is the one place every symbol change goes through
		 * — the rail, the map, the screener, search and this route's URL sync all
		 * call it — which makes it the only place the reset is both complete and
		 * triggered by nothing else.
		 */

		return () => company.blur();
	});

	/*
	 * While the symbol is unknown the header is handed a view that is only
	 * pending, which is what it draws its skeletons from. `quoteOf('')` is
	 * `undefined`, and the header reads that as an answer: dashes, not a wait.
	 */
	const view = $derived(symbol ? quoteOf(symbol) : emptyView(''));
	const record = $derived(company.get(symbol));

	const q = $derived(quoteView(view));

	/*
	 * The range's bars with the 20-second price folded into the last bar, while
	 * the market is open. Computed once and handed to both the chart and the
	 * toolbar's readout, so the line and the figures above it are the same
	 * numbers. The market status is Nasdaq's, the one the top bar shows.
	 */
	const marketOpen = $derived(tape.overview?.status?.toLowerCase() === 'open');
	const shown = $derived(
		withLatest(bars.get(symbol, terminal.range), live.get(symbol), terminal.range, marketOpen)
	);
	const geometry = $derived(chartReadout(shown));

	/*
	 * The checks read *daily* bars regardless of the toolbar's range — "RSI 14"
	 * means fourteen days, and computing it over five-minute candles would be a
	 * different statistic under the same label.
	 */
	const checks = $derived(
		checksFor({
			view,
			daily: bars.daily(symbol),
			positioning: view?.company?.positioning,
			volatility: view?.company?.volatility,
			targets: view?.company?.targets,
			crowd: crowd.get(symbol),
			// The Ownership and Earnings tabs' own records, loaded above for every
			// symbol, so the insider and earnings checks cost no request. Each
			// failure travels with its record so a feed that is down is never
			// read as a name with no filings or no prints.
			ownership: ownership.get(symbol),
			ownershipFailure: ownership.failure(symbol),
			earnings: earningsHistory.get(symbol),
			earningsFailure: earningsHistory.failure(symbol)
		})
	);

	const theRead = $derived(read(checks, view));

	/*
	 * Whether the checks are still waiting on their inputs.
	 *
	 * Computed here, once, and passed to both consumers rather than worked out
	 * again inside each. The condition is "any of the five reads `checksFor`
	 * draws on is still out", and two copies of that would be two things to keep
	 * in step — the same drift that put different P/E figures on the screener and
	 * the drawer at the same instant.
	 *
	 * It matters because `checksFor` returns `ABSENT` for a missing input, which
	 * is a real verdict for a thinly-covered name and indistinguishable from one
	 * that simply has not loaded. Signal Read's *sentence* already handled that
	 * ("has nothing to read yet"); the meter beside it did not, and printed a
	 * confident `0%` with `0 for 0 against 0 flat`.
	 *
	 * Pure reads — `pending`/`settled` never start a request, so this is safe in
	 * a `$derived`. The effect above owns the loading.
	 */
	const readPending = $derived(
		bars.dailyPending(symbol) ||
			!record.settled ||
			!crowd.settled(symbol) ||
			!ownership.settled(symbol) ||
			!earningsHistory.settled(symbol)
	);
</script>

<div class="terminal">
	<div class="centre">
		<QuoteHeader
			{symbol}
			{view}
			quote={q}
			companyPending={!record.settled}
			tick={live.tick(symbol)}
		/>
		<TheRead read={theRead} pending={readPending} />
		<Toolbar
			{geometry}
			changePct={q.changePct}
			dir={q.dir}
			pending={!symbol || bars.pending(symbol, terminal.range)}
		/>
		<!-- With no symbol yet, the embed has nothing to draw; our own chart's
		     skeleton stands in for it, at the same height. -->
		{#if tradingViewChart && symbol}
			<TradingViewChart {symbol} range={terminal.range} />
		{:else}
			<PriceChart
				{symbol}
				range={terminal.range}
				bars={shown}
				prevClose={terminal.range === '1D' ? closeBefore(bars.daily(symbol), shown) : undefined}
				settled={bars.settled(symbol, terminal.range)}
				pending={bars.pending(symbol, terminal.range)}
				error={bars.failure(symbol, terminal.range)?.message}
				onretry={() => bars.retry(symbol, terminal.range)}
			/>
		{/if}
		<Drawer
			{symbol}
			{view}
			{record}
			quote={q}
			{checks}
			read={theRead}
			boardPending={readPending}
			railCollapsed={viewport.railCollapsed}
		/>
	</div>

	{#if !viewport.railCollapsed}
		<RightRail {symbol} {view} />
	{/if}
</div>

<style>
	.terminal {
		flex: 1;
		display: flex;
		min-height: 0;
		min-width: 0;
	}

	/*
	 * The column scrolls at every width, not only below 768.
	 *
	 * Below 768 the terminal is one scrolling column in the design's stated
	 * order: quote -> read -> range chips -> chart -> board -> news, and the
	 * drawer takes the height its content needs.
	 *
	 * From 768 up the drawer shares what the quote, the read, the chips and the
	 * chart leave over, and it has a floor (`.drawer` in `Drawer.svelte`). While
	 * the leftover is above that floor nothing overflows, so `auto` draws no
	 * scrollbar and the desk is laid out exactly as it was. On a short viewport
	 * the floor wins and the column scrolls down to the drawer. Before this, the
	 * column was `visible` inside a frame that clips: a phone held sideways gave
	 * the drawer one pixel and its panel none, with nothing to scroll to reach
	 * them.
	 */
	.centre {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow-y: auto;
	}
</style>
