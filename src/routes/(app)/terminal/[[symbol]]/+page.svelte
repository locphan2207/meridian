<script lang="ts">
	import { terminalTitle } from '$lib/domain/pageHead';
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import { notesLinkOf, withoutNotesLink } from '$lib/domain/drawerTabs';
	import { noteStance } from '$lib/domain/notesTab';
	import { isRegularSession } from '$lib/domain/session';
	import { isLocked } from '$lib/data/api';
	import { emptyView } from '$lib/data/view';
	import { barReadout, closeBefore, closeOn, intradayDay, rangeSummary, trendLine, withExtendedPrint, withLatest, type HoverBar } from '$lib/domain/chart';
	import { fiveDay, fiveDaySpark } from '$lib/domain/fiveDay';
	import { dayNotBegun, overnightClose, overnightDay } from '$lib/domain/overnightDay';
	import { quoteView } from '$lib/domain/quote';
	import { readFor } from '$lib/domain/signalRead';
	import { cardRange, terminalUrl } from '$lib/domain/shareCard';
	import { signalsUrl } from '$lib/domain/signalsCard';
	import { MEAN_DAYS, chartPrints, drawsOverlays, meanChip, meanHistory, meanSeries, type MeanId } from '$lib/domain/chartOverlays';
	import { bars } from '$lib/state/bars.svelte';
	import { chain } from '$lib/state/chain.svelte';
	import { company } from '$lib/state/company.svelte';
	import { crowd } from '$lib/state/crowd.svelte';
	import { earningsHistory } from '$lib/state/earningsHistory.svelte';
	import { income } from '$lib/state/income.svelte';
	import { profile } from '$lib/state/profile.svelte';
	import { ownership } from '$lib/state/ownership.svelte';
	import { social } from '$lib/state/social.svelte';
	import { live, quoteOf } from '$lib/state/live.svelte';
	import { metrics } from '$lib/state/metrics.svelte';
	import { notes } from '$lib/state/notes.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { session } from '$lib/state/session.svelte';
	import { bandInputs, bandPending } from '$lib/state/signalReads.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import { viewport } from '$lib/state/viewport.svelte';

	import CondensedBar from '$lib/terminal/CondensedBar.svelte';
	import QuoteHeader from '$lib/terminal/QuoteHeader.svelte';
	import TheRead from '$lib/terminal/TheRead.svelte';
	import Toolbar from '$lib/terminal/Toolbar.svelte';
	import PriceChart from '$lib/terminal/chart/PriceChart.svelte';
	import TradingViewChart from '$lib/terminal/chart/TradingViewChart.svelte';
	import { tradingViewChart } from '$lib/terminal/chart/source';
	import Drawer from '$lib/terminal/drawer/Drawer.svelte';
	import SignalInspector from '$lib/terminal/SignalInspector.svelte';
	import NotesButton from '$lib/terminal/NotesButton.svelte';
	import { ShareButton } from '$lib/share';
	import CompanyCard from '$lib/share/CompanyCard.svelte';
	import SignalsCard from '$lib/share/SignalsCard.svelte';
	import EarningsShare from '$lib/share/EarningsShare.svelte';

	/** The grey line's re-read in an extended session: the server's hold of the chart read. */
	const EXTENDED_BARS_REFRESH_MS = 60_000;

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

	// Bare `/terminal` has no URL symbol until `/api/me` settles; emit its
	// `view.terminal` once resolved (deduplicated against `/terminal/<sym>`).
	$effect(() => {
		if (!page.params.symbol && symbol) {
			metrics.trackPageView('/terminal', symbol);
		}
	});

	// The open symbol joins the price feed's 4-second hot lane for as long as
	// this route holds it; switching symbols or leaving the terminal releases
	// the prior name so visited tickers never accumulate in the hot set. Its own
	// effect so chart range or option-expiry changes do not churn the hold.
	$effect(() => {
		if (!symbol) return;
		live.hold('terminal', [symbol], { hot: true });
		return () => live.release('terminal');
	});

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

		company.load(symbol);
		company.focus(symbol);
		crowd.load(symbol);
		social.load(symbol);
		// The Notes tab's count is on its label before it is opened, so the
		// name's notes are asked for with the rest. Reading `signedIn` reruns
		// this once the session resolves; signed out the store asks for nothing.
		if (session.signedIn) notes.load(symbol);
		bars.load(symbol, terminal.range);
		// The 200-day line across all of `6M` or `1Y` needs sessions from
		// before the checks' year; `5Y` is the same daily read, cached.
		if (terminal.showMean200 && (terminal.range === '6M' || terminal.range === '1Y')) {
			bars.load(symbol, '5Y');
		}
		// The nearest expiry's read decides whether the drawer draws the chain
		// tab at all, so it is asked for even when a dated one is open.
		chain.load(symbol);
		if (terminal.expiry) chain.load(symbol, terminal.expiry);
		// Six-hour TTL and two upstream reads, so it is started here with the
		// rest rather than gated on the tab being open — the same call this
		// effect makes for the chain, and for the same reason.
		earningsHistory.load(symbol);
		// Same call, same reasoning: an hour-long TTL over two upstream reads, so
		// it starts here rather than waiting for the tab to be opened.
		ownership.load(symbol);
		// The band's note count reads the index. Reading `signedIn` reruns this
		// when the session resolves, which can be after the first run.
		if (session.signedIn) notes.loadIndex();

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
	 * The filed statement behind the Earnings tab's income-statement section,
	 * started only while that tab is open — the section is drawn on opening
	 * it. Unlike the history above it is a read against the SEC — up to half
	 * a megabyte, under a published per-agent limit — and nothing outside the
	 * tab reads it, so browsing names does not spend it.
	 * Its own effect so a tab switch does not rerun the loads above.
	 *
	 * Meridian Plus (#360): the statement is the earnings feature, and the
	 * history's own answer says whether this reader has it — a locked answer
	 * means the route would refuse, so it is not asked. It waits for that
	 * answer (or its failure) rather than for `plus.features`, because the
	 * response is the authority: the poster's token draws the whole while
	 * signed out. Should a 402 come anyway, the section draws its lock.
	 */
	$effect(() => {
		if (!symbol || terminal.tab !== 'earnings' || !earningsHistory.settled(symbol)) return;
		if (!earningsLocked) income.load(symbol);
	});

	/** The Earnings tab is the lock card and a sample, so it offers no Share. */
	const earningsLocked = $derived.by(() => {
		const answer = symbol ? earningsHistory.answer(symbol) : undefined;
		return !!answer && isLocked(answer);
	});

	/*
	 * The `1D` chart's extended hours, asked for only on `1D`, the one range
	 * that draws them. Its own effect so a range change elsewhere does not
	 * rerun the loads above.
	 */
	$effect(() => {
		if (symbol && terminal.range === '1D') bars.loadExtended(symbol);
	});

	/*
	 * And re-read once a minute while an extended session is trading — the
	 * Night Session's included, whose minutes the line draws from 21:00 — so the
	 * grey line keeps up with the header's print. It used to be read once per
	 * opening and then held: after the close the line stopped wherever it was
	 * when the name was opened while the header moved on. A minute is how long
	 * the server holds the chart feed's read (`sources/nasdaq.ts`), so this
	 * puts no request on Nasdaq that the open name's `1D` does not already
	 * cost; between reads the header's print is folded onto the line below.
	 * Paused behind a hidden tab, as `company.focus` pauses its own timer.
	 */
	const extendedSession = $derived(company.get(symbol).extended?.session);
	$effect(() => {
		if (!symbol || terminal.range !== '1D') return;
		if (extendedSession !== 'pre' && extendedSession !== 'post' && extendedSession !== 'night') return;
		const timer = setInterval(() => {
			if (!document.hidden) bars.refreshExtended(symbol);
		}, EXTENDED_BARS_REFRESH_MS);
		return () => clearInterval(timer);
	});

	/*
	 * The company profile, started for every name opened, not only while
	 * Overview is open: Overview is the tab a name opens on, so most openings
	 * read it anyway, and the server holds a profile a day with the edge
	 * holding it too. (The quote header no longer draws the logo it names; the
	 * profile block does, on Overview alone.)
	 */
	$effect(() => {
		if (symbol) profile.load(symbol);
	});

	/*
	 * The chart's pins and the toolbar's chip (#319), from the name's notes
	 * loaded above for the Notes tab. The pins: only once the notes answered — not while loading, and not
	 * after a failure, which would claim there are none — and only while the
	 * toolbar's chip has them on. The chip itself is offered only when there
	 * are notes to show.
	 */
	const noteList = $derived(symbol && notes.status(symbol) === 'ready' ? notes.notes(symbol) : undefined);
	const noteChip = $derived(noteList?.length || undefined);
	// A name whose notes answered the Plus lock (#362) offers no composer on
	// the chart: a box that cannot save is drawn only in the Notes tab, disabled.
	const noteWrite = $derived(
		!symbol || !session.settled
			? undefined
			: !session.signedIn
				? ('signin' as const)
				: notes.status(symbol) === 'locked'
					? undefined
					: ('write' as const)
	);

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
	 * toolbar's readout (`rangeSummary`, below), so the line and the figures above it are the same
	 * numbers. The market status is Nasdaq's, the one the top bar shows.
	 */
	const marketOpen = $derived(isRegularSession(tape.overview?.status, tape.overview?.session));
	const shown = $derived(
		withLatest(bars.get(symbol, terminal.range), live.get(symbol), terminal.range, marketOpen)
	);
	/*
	 * The grey line's bars — `1D` alone — with the header's extended print
	 * folded in at the time it traded, as `shown` folds the live price into
	 * the session's line, so the grey line ends where the header's print says
	 * (`withExtendedPrint`; owner, 6 November 2026).
	 */
	const extendedShown = $derived(
		terminal.range === '1D' ? withExtendedPrint(bars.extended(symbol), record.extended) : undefined
	);
	/*
	 * `1D` overnight (`domain/overnightDay.ts`). From 21:00 Nasdaq's chart read
	 * rolls to the next trade date, which holds only night minutes, drawn as
	 * the grey line once the first arrives; until then it answers nothing `1D`
	 * draws. The day's bars are both reads
	 * together once both have come back — a session read that failed is the
	 * chart's error, not a quiet night — and while nothing in them is a regular,
	 * pre-market or night bar, `1D` draws the session that closed from the intraday
	 * store, or says it has none, over the dashed close.
	 */
	const dayBars = $derived(
		terminal.range === '1D' && shown !== undefined && bars.extendedSettled(symbol)
			? [...shown, ...(extendedShown ?? [])]
			: undefined
	);
	const quietDay = $derived(dayNotBegun(dayBars));
	/* The stored sessions, asked for on `1D` only on a quiet day — the read `5D` makes, TTL-gated. */
	$effect(() => {
		if (symbol && quietDay) bars.loadSessions(symbol);
	});
	const overnight = $derived(
		quietDay ? overnightDay(dayBars, bars.sessions(symbol), bars.daily(symbol)) : undefined
	);
	const overnightNote = $derived(
		quietDay && !overnight && bars.sessionsSettled(symbol) ? overnightClose(dayBars, bars.daily(symbol)) : undefined
	);
	/* A quiet day whose stored sessions or daily bars are still out: a skeleton, not "no history". */
	const overnightWaiting = $derived(
		quietDay &&
			!overnight &&
			(!bars.sessionsSettled(symbol) || (bars.daily(symbol) === undefined && !bars.settled(symbol, '1Y')))
	);
	/*
	 * The close `1D` is measured from and draws: the chart's, and the bar's.
	 * Read against the day the chart draws, which before the open is the
	 * pre-market's rather than a regular session's.
	 */
	const prevClose = $derived(
		terminal.range === '1D'
			? overnight
				? overnight.prevClose
				: closeBefore(bars.daily(symbol), intradayDay(shown, extendedShown).bars)
			: undefined
	);
	/* The official close after-hours moves on the chart are measured from. */
	const sessionClose = $derived(
		extendedShown?.length ? closeOn(bars.daily(symbol), shown) : undefined
	);
	/*
	 * `5D`: the stored sessions, today from the `1D` read with the same fold,
	 * and the daily bars above as the calendar and each session's close — or
	 * five daily closes and the reason (`domain/fiveDay.ts`). The readout
	 * summarises whichever of the two is drawn.
	 */
	const five = $derived(
		terminal.range === '5D'
			? fiveDay({
					history: bars.sessions(symbol),
					historyFailed: bars.sessionsFailed(symbol),
					today: withLatest(bars.get(symbol, '1D'), live.get(symbol), '1D', marketOpen),
					todayFailed: bars.failed(symbol, '1D'),
					daily: shown,
					marketOpen
				})
			: undefined
	);
	/*
	 * The toolbar's readout: what the range did over the window the chart
	 * draws, from the same baseline the line is coloured by — or, while the
	 * chart is hovered, the bar under the pointer (`domain/chart.ts`).
	 */
	const summary = $derived(rangeSummary({ range: terminal.range, bars: shown, prevClose, fiveDay: five, overnight }));
	let hoverBar = $state<HoverBar | null>(null);
	const hover = $derived(hoverBar ? barReadout(hoverBar.bar, hoverBar.range) : undefined);

	/*
	 * The chart's evidence (#205), from the checks' own bars: the daily read
	 * `checksFor` is given (`bandInputs`), extended back by the `5Y` read where
	 * it is held so a 200-day line can cross the window (`meanHistory`). Each
	 * chip is `meanChip` over those daily bars, the call the trend checks make,
	 * and each line is the same mean at every session, so the chip, the line's
	 * last point and the board row are one figure. Drawn on the daily ranges
	 * only, and only what the toolbar has on.
	 */
	const daily = $derived(bars.daily(symbol));
	const overlays = $derived(drawsOverlays(terminal.range));
	const meanBars = $derived(meanHistory(daily, bars.get(symbol, '5Y')));
	const meanChips = $derived({
		mean20: meanChip(daily, MEAN_DAYS.mean20),
		mean200: meanChip(daily, MEAN_DAYS.mean200)
	});
	const meansDrawn = $derived(
		overlays
			? (['mean20', 'mean200'] as MeanId[])
					.filter((id) => (id === 'mean20' ? terminal.showMean20 : terminal.showMean200))
					.map((id) => ({ id, series: meanSeries(meanBars, MEAN_DAYS[id]) }))
			: []
	);

	/*
	 * The share card (#269): the chart as the toolbar has it, on the five
	 * ranges a Performance row measures, else a year (`cardRange`). Its bars
	 * are the toolbar's own where the ranges agree, and the checks' year —
	 * held for every name — with the same fold where they do not. Its means
	 * are the toolbar's toggles over the same history, whatever the toolbar's
	 * range draws. All of it is computed only while the panel is open: the
	 * card is mounted then, and nothing else reads these.
	 */
	let shareOpen = $state(false);
	const shareRange = $derived(cardRange(terminal.range));
	const shareBars = $derived(
		shareRange === terminal.range
			? shown
			: withLatest(bars.get(symbol, shareRange), live.get(symbol), shareRange, marketOpen)
	);
	const shareMeans = $derived(
		(['mean20', 'mean200'] as MeanId[])
			.filter((id) => (id === 'mean20' ? terminal.showMean20 : terminal.showMean200))
			.map((id) => ({ id, series: meanSeries(meanBars, MEAN_DAYS[id]), chip: meanChips[id] }))
	);
	/*
	 * The card's 200-day line across a year, where the toolbar's range did
	 * not already ask for the `5Y` read it needs (`1D`, `5D`): only while the
	 * panel is open, so opening a name on `1D` costs nothing more.
	 */
	$effect(() => {
		if (shareOpen && symbol && terminal.showMean200 && (shareRange === '6M' || shareRange === '1Y')) {
			bars.load(symbol, '5Y');
		}
	});

	/* The chart's line at the bar's size — the same bars, window and baseline. */
	const trend = $derived(
		five?.kind === 'intraday' ? fiveDaySpark(five) : trendLine(overnight?.points ?? shown, terminal.range, prevClose)
	);

	/*
	 * The checks read *daily* bars regardless of the toolbar's range — "RSI 14"
	 * means fourteen days, and computing it over five-minute candles would be a
	 * different statistic under the same label.
	 *
	 * `readFor` is the one function both meters call: this band, and the
	 * watchlist rail's row for every name (`domain/signalRead.ts`). The inputs
	 * are the Ownership and Earnings tabs' own records, loaded above for every
	 * symbol, so the insider and earnings checks cost no request; each failure
	 * travels with its record (`bandInputs`).
	 */
	const theRead = $derived(readFor(view, bandInputs(symbol)));
	const checks = $derived(theRead.checks);

	/*
	 * Whether the checks are still waiting on their inputs.
	 *
	 * Computed here, once, and passed to both consumers rather than worked out
	 * again inside each — two copies of the condition would be two things to
	 * keep in step. Without it an `ABSENT` that has not loaded yet is
	 * indistinguishable from a thinly-covered name's, and the meter printed a
	 * confident `0%` with `0 for 0 against 0 flat`. The condition itself is
	 * `bandPending`, beside the inputs it watches.
	 */
	const readPending = $derived(bandPending(symbol));

	/*
	 * The condensing header.
	 *
	 * Once the drawer's tab bar reaches the top of the column — `--condensed-h`
	 * below it, where the bar is drawn — the quote, the read and the chart fold
	 * into the bar and the tab bar sticks under it (`CondensedBar.svelte`,
	 * `.sticky` in `Drawer.svelte`). Measured on the column's own scroll event,
	 * so there is no effect here at all: nothing is synchronised, a handler
	 * answers the reader's scroll.
	 *
	 * Two thresholds. The bar shows when the drawer's top is at the bar's
	 * height and the gap under it (the bar is an island of its own from 768
	 * up, `--island-gap` above the drawer's; 0 below 768), and goes only once it is `RELEASE` further down, so a scroll that
	 * hovers on the boundary, or a trackpad's settle, cannot flip it frame to
	 * frame. Showing it moves nothing (the bar is drawn over the chart, not in
	 * the flow), so the state cannot feed back into the position it reads.
	 */
	const RELEASE = 40;

	let centre = $state<HTMLElement>();
	let drawer = $state<HTMLElement>();
	let condensed = $state(false);

	/** How far the drawer's top is below the column's, and where it sticks: the bar's height and the gap. */
	function measure(): { top: number; bar: number } | undefined {
		if (!centre || !drawer) return undefined;
		const style = getComputedStyle(centre);
		const bar =
			parseFloat(style.getPropertyValue('--condensed-h')) +
			parseFloat(style.getPropertyValue('--island-gap'));
		const top = drawer.getBoundingClientRect().top - centre.getBoundingClientRect().top;
		return { top, bar };
	}

	function onscroll() {
		const m = measure();
		if (!m) return;
		// Half a pixel of slack: the floor puts the furthest scroll exactly on
		// the boundary, and fractional layout can land it a hair beyond.
		condensed = condensed ? m.top <= m.bar + RELEASE : m.top <= m.bar + 0.5;
	}

	/*
	 * A tab chosen while condensed opens at its own top, under the tab bar: the
	 * reader stays in the drawer rather than being returned to the chart, and
	 * does not land partway down the new tab at the old one's offset.
	 */
	function ontab() {
		const m = measure();
		if (!condensed || !m || !centre) return;
		centre.scrollTop += m.top - m.bar;
	}

	/*
	 * `?tab=notes&note=<id>` (`notesHref`): the link from search, the account
	 * page and a chart pin into a name's Notes tab. Syncing the URL into state
	 * — the selection effect's pattern, and the first of `$effect`'s two jobs:
	 * the tab is selected, the drawer brought under the bar's place (instant,
	 * as every move the reader asked for is), the note named kept to mark in
	 * the timeline, and the two parameters taken back out of the address, so
	 * a reload lands on the name and not on the mark again.
	 */
	let noteMark = $state<{ symbol: string; id: string } | undefined>(undefined);

	$effect(() => {
		const link = notesLinkOf(page.url.searchParams);
		const target = page.params.symbol?.toUpperCase();
		if (!link || !target) return;
		terminal.selectTab('notes');
		noteMark = link.note ? { symbol: target, id: link.note } : undefined;
		const rest = withoutNotesLink(page.url);
		void tick().then(() => {
			replaceState(rest, page.state);
			revealDrawer();
		});
	});

	/*
	 * The drawer's tab bar under the condensed bar's place, at once, and the
	 * Notes tab inside it: on a phone the bar scrolls sideways and Notes is
	 * past its right edge, so the tab chosen would otherwise be out of sight.
	 */
	function revealDrawer() {
		const m = measure();
		if (m && centre) centre.scrollTop += m.top - m.bar;
		document.getElementById('drawer-tab-notes')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	/*
	 * The band's Notes button (#316): the Notes tab, and the drawer brought
	 * under the condensed bar's place. Instant, like every click-driven move.
	 */
	async function openNotes() {
		metrics.track('notes.open');
		terminal.selectTab('notes');
		await tick();
		revealDrawer();
	}

	/* Instant, as every click-driven move is: the design animates no click. */
	function back() {
		centre?.scrollTo({ top: 0 });
	}
</script>

<!-- The tab follows the header: the same snapshot, the header's formatters,
     the symbol alone while the price is pending or the move absent (#423). -->
<svelte:head><title>{terminalTitle(symbol, view?.px, view?.pct)}</title></svelte:head>

<svelte:window onresize={onscroll} />

{#snippet cornerAction()}
	{#if symbol}
		<span class="corner">
			<NotesButton {symbol} onopen={openNotes} />
			<ShareButton
				title="Share {symbol}"
				link={terminalUrl(symbol)}
				ready={!readPending && !q.pricePending && record.settled && shareBars !== undefined && (shareRange !== '1D' || daily !== undefined)}
				bind:open={shareOpen}
			>
				{#snippet card()}
					<CompanyCard
						{symbol}
						{view}
						quote={q}
						read={theRead}
						logo={!!profile.get(symbol)?.logo}
						range={shareRange}
						bars={shareBars}
						{daily}
						means={shareMeans}
						prints={chartPrints(earningsHistory.answer(symbol))}
						history={meanBars}
						hour={view?.company?.earnings?.hour}
						url={terminalUrl(symbol)}
					/>
				{/snippet}
			</ShareButton>
		</span>
	{/if}
{/snippet}

<div class="terminal">
	<div class="centre" bind:this={centre} {onscroll}>
		<QuoteHeader
			{symbol}
			{view}
			quote={q}
			companyPending={!record.settled}
			tick={live.tick(symbol)}
			afterTick={record.extendedTick}
			afterPollMs={
				live.status === 'streaming' &&
				record.extended?.refreshMs !== undefined &&
				record.extended.refreshMs < company.extendedPollMs
					? undefined
					: company.extendedPollMs
			}
			action={cornerAction}
		/>
		{#if !viewport.inspectorDock}
			<TheRead read={theRead} pending={readPending} />
		{/if}
		<!-- The range chips, the readout and the chart are one island: the
		     chips choose what the line draws. -->
		<section class="chart-island island" aria-label="Price chart">
		<Toolbar
			{summary}
			{hover}
			pending={!symbol || bars.pending(symbol, terminal.range) || (terminal.range === '5D' && shown !== undefined && !five)}
			means={meanChips}
			meansPending={!symbol || (daily === undefined && !bars.settled(symbol, '1Y'))}
			{overlays}
			offerMeans={!tradingViewChart}
			notes={noteChip}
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
				extended={extendedShown}
				fiveDay={five}
				{overnight}
				{overnightNote}
				{overnightWaiting}
				{prevClose}
				{sessionClose}
				settled={bars.settled(symbol, terminal.range)}
				pending={bars.pending(symbol, terminal.range)}
				error={bars.failure(symbol, terminal.range)?.message}
				onretry={() => bars.retry(symbol, terminal.range)}
				onhover={(bar) => (hoverBar = bar)}
				means={meansDrawn}
				prints={chartPrints(earningsHistory.answer(symbol))}
				history={meanBars}
				hour={view?.company?.earnings?.hour}
				notes={terminal.showNotes ? noteList : undefined}
				{noteWrite}
				headerBasis={live.get(symbol)?.basis}
				stance={noteStance(theRead.stance, readPending)}
				headline={live.get(symbol)?.px}
			/>
		{/if}
		</section>
		<Drawer
			{symbol}
			{view}
			{record}
			quote={q}
			{checks}
			read={theRead}
			boardPending={readPending}
			railCollapsed={viewport.railCollapsed}
			stuck={condensed}
			noteHeadline={{ price: view?.px, basis: view?.basis, closeDate: view?.closeDate }}
			noteStance={noteStance(theRead.stance, readPending)}
			noteHighlight={noteMark?.symbol === symbol ? noteMark.id : undefined}
			{ontab}
			bind:element={drawer}
		>
			{#snippet earningsAction()}
				{#if symbol && !earningsLocked}
					<EarningsShare {symbol} />
				{/if}
			{/snippet}
			{#snippet signalsAction()}
				<!-- The read the band and the board draw, never `checks()` again; off while it is pending (#294). -->
				{#if symbol}
					<ShareButton
						title="Share {symbol}’s signals"
						link={signalsUrl(symbol)}
						ready={!q.pricePending && record.settled}
						disabled={readPending}
					>
						{#snippet card()}
							<SignalsCard
								{symbol}
								{view}
								quote={q}
								read={theRead}
								logo={!!profile.get(symbol)?.logo}
								url={signalsUrl(symbol)}
							/>
						{/snippet}
					</ShareButton>
				{/if}
			{/snippet}
			{#snippet bar()}
				<CondensedBar
					quote={q}
					read={theRead}
					pending={readPending}
					{trend}
					{condensed}
					onback={back}
				/>
			{/snippet}
		</Drawer>
	</div>

	{#if viewport.inspectorDock && !viewport.inspectorCollapsed}
		<SignalInspector {symbol} read={theRead} pending={readPending} />
	{/if}
</div>

<style>
	/* Notes beside Share in the band's corner. */
	.corner {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	/* Two 44px hit areas side by side need their centres 44px apart. */
	@media (max-width: 1023px) {
		.corner {
			gap: 19px;
		}
	}

	.terminal {
		flex: 1;
		display: flex;
		gap: var(--island-gap);
		min-height: 0;
		min-width: 0;
		background: var(--panel);
	}

	/*
	 * The column is one scroller at every width, desk and phone alike.
	 *
	 * The terminal is one column in the design's stated order — quote -> read
	 * (below 1024; promoted to SignalInspector on the right from 1024) ->
	 * range chips -> chart -> drawer — and the drawer takes the height its
	 * content needs, never less than the column minus the condensed bar
	 * (`.drawer` in `Drawer.svelte`). Scrolling down reaches the drawer, the
	 * header folds into the bar, and the panel has the screen.
	 */
	.centre {
		flex: 1;
		display: flex;
		flex-direction: column;
		/* Islands on the desk from 768 up divided by 1px seams (#484, #485),
		 * and one column of regions below 768. */
		gap: var(--island-gap);
		min-width: 0;
		min-height: 0;
		overflow-y: auto;
		background: var(--panel);
	}

	@media (min-width: 768px) {
		.terminal,
		.centre {
			background: var(--seam);
		}
	}

	/* The floating tab bar's room, so the drawer's last row scrolls clear of
	   it (#209). The drawer's floor is a share of the content box, so it
	   gives the same room back and the tab bar still reaches the top. */
	@media (max-width: 767px) {
		.centre {
			padding-bottom: var(--dock-clear);
		}
	}

	.chart-island {
		flex: none;
		display: flex;
		flex-direction: column;
	}

	@media (min-width: 768px) {
		.chart-island {
			position: relative;
		}

		/* Subtle cyan blueprint corner registration ticks (#485): 8px × 1px
		   L-shaped hairlines at the four corners of the chart pane. Purely
		   decorative and pointer-transparent so chart interactions stay untouched. */
		.chart-island::after {
			content: '';
			position: absolute;
			inset: 0;
			pointer-events: none;
			z-index: 1;
			--tick: rgb(var(--accent-rgb) / 0.35);
			background:
				linear-gradient(var(--tick), var(--tick)) 0 0 / 8px 1px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 0 0 / 1px 8px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 100% 0 / 8px 1px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 100% 0 / 1px 8px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 0 100% / 8px 1px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 0 100% / 1px 8px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 100% 100% / 8px 1px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 100% 100% / 1px 8px no-repeat;
		}
	}
</style>
