<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import ViewScroll from '$lib/ui/ViewScroll.svelte';
	import FilterBar from '$lib/screener/FilterBar.svelte';
	import ScreenerTable from '$lib/screener/ScreenerTable.svelte';
	import NoMatches from '$lib/screener/NoMatches.svelte';
	import { COLUMNS } from '$lib/domain/marketScreen';
	import { sessionDay } from '$lib/domain/session';
	import { screener } from '$lib/state/screener.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/*
	 * The URL is the screener's state: every filter, the sort and the page are
	 * in it, so a reload or a pasted link reruns the search at the current
	 * price. This effect is the first of the two jobs an effect has here —
	 * syncing an outside system (the address) into state — and the second
	 * kicks off the fetch, which `load` gates per query.
	 */
	$effect(() => {
		const params = page.url.searchParams;
		// Tracks the address alone: `fromUrl` and `load` read the state they write.
		untrack(() => {
			screener.fromUrl(params);
			screener.load();
		});
	});

	// The page is re-asked as the store reprices: its fast tier is twenty seconds.
	$effect(() => {
		const timer = setInterval(() => screener.load(), 20_000);
		return () => clearInterval(timer);
	});

	const nav = (href: string) => goto(href, { keepFocus: true, noScroll: true });
	const n = (x: number) => x.toLocaleString('en-US');

	/*
	 * The count, over every listing, then what it could not say: names a
	 * filter could not check (no value in its column), and a sort over a
	 * column only some of the matches have.
	 */
	const sentence = $derived.by(() => {
		const r = screener.result;
		if (!r) return screener.invalid ? 'This link’s screen does not parse.' : 'Searching every listing…';

		const head = r.filters.length
			? `${n(r.total)} of ${n(r.universe)} listings ${r.total === 1 ? 'matches' : 'match'}.`
			: `All ${n(r.universe)} US common-stock listings.`;

		const unchecked = screener.pills
			.filter((p) => p.unchecked)
			.map((p) => `${p.label} could not check ${n(p.unchecked)}`);
		const sorted =
			r.sortedOver !== undefined
				? `Sorted by ${COLUMNS[r.sort].label} across the ${n(r.sortedOver)} that have one.`
				: '';

		return [head, unchecked.length ? `${unchecked.join('; ')}.` : '', sorted].filter(Boolean).join(' ');
	});

	/*
	 * Outside the session the prices are the last regular close and its move,
	 * as the store holds them; the eyebrow dates it. In the session nothing
	 * is added: a move is a day's move.
	 */
	const prices = $derived(screener.result?.prices);
	const closeDay = $derived(prices?.basis === 'close' && prices.closeDate ? sessionDay(prices.closeDate) : undefined);
	const tag = $derived(prices?.basis === 'close' ? (closeDay ? `Close · ${closeDay}` : 'Last close') : undefined);

	const first = $derived(screener.result ? (screener.result.page - 1) * screener.result.pageSize + 1 : 0);
	const last = $derived(screener.result ? Math.min(screener.result.total, first + screener.result.rows.length - 1) : 0);

	// Cross-view rule: picking a name here sets the symbol *and* returns to
	// the terminal.
	function onopen(symbol: string) {
		selection.select(symbol);
		goto(`/terminal/${symbol}`);
	}
</script>

<!--
	On a phone the whole view is one scroller (`ViewScroll`): the header and
	the filters scroll away, the table's column heads stay stuck to its top,
	and the pager and the footnote are the end of the scroll.
-->
<ViewScroll>
	<!-- Two islands (#193): the query — the sentence and the filters that
	     make it — and the results. -->
	<section class="island query" aria-label="Query">
	<ViewHeader eyebrow={tag ? `Screener · ${tag}` : 'Screener'} {sentence}>
		{#snippet action()}
			<button class="reset" onclick={() => nav(screener.resetHref())}>Reset filters</button>
		{/snippet}
	</ViewHeader>

	<FilterBar />
	</section>

	<section class="island results" aria-label="Results">

	{#if screener.invalid}
		<ErrorPanel title="This screen’s link is malformed" detail={screener.invalid} onretry={() => nav(screener.resetHref())} />
	{:else if screener.error && !screener.result}
		<ErrorPanel title="The screener is unavailable" detail={screener.error} onretry={() => screener.load(true)} />
	{:else if !screener.result}
		<div class="loading">
			{#each Array(12) as _, i (i)}
				<Skeleton height="34px" />
			{/each}
		</div>
	{:else if screener.result.total === 0}
		<NoMatches />
	{:else}
		<ScreenerTable {onopen} />
		<nav class="pager" aria-label="Pages">
			<button
				class="step"
				disabled={screener.result.page <= 1}
				onclick={() => nav(screener.pageHref(screener.result!.page - 1))}>‹ Prev</button
			>
			<span class="where">
				{#if screener.result.rows.length}
					{n(first)}–{n(last)} of {n(screener.result.total)}
				{:else}
					Past the last page
				{/if}
				<span class="of">· page {screener.result.page} of {screener.result.pages}</span>
			</span>
			<button
				class="step"
				disabled={screener.result.page >= screener.result.pages}
				onclick={() => nav(screener.pageHref(Math.min(screener.result!.page + 1, screener.result!.pages)))}
				>Next ›</button
			>
		</nav>
	{/if}

	<!--
		Two clauses describe columns the phone layout does not show, so they are
		marked and dropped there. Outside the session one leads, at every width,
		saying what `Last` and `Chg %` are.
	-->
	<div class="footnote">
		{#if closeDay}<span>Last and Chg % are the {closeDay} close and its move{' · '}</span>{/if}<span
			class="desk-only">click a column head to sort{' · '}</span
		>click a row to load it in the terminal · + adds to the watchlist<span class="desk-only"
			>{' · '}P/E, yield, RSI, IV rank and consensus are read for listings over {screener.result
				? `$${screener.result.columns.floor / 1e9}B (${n(screener.result.columns.warmed)} of ${n(screener.result.columns.eligible)} so far)`
				: '$2B'}</span
		>
	</div>
	</section>
</ViewScroll>

<style>
	.query {
		flex: none;
	}

	.results {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow: clip;
	}

	@media (max-width: 767px) {
		.results {
			flex: none;
			overflow: visible;
		}
	}

	.reset {
		min-height: var(--target);
		font-size: var(--text-row);
		padding: 5px 11px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-border-soft);
		color: var(--ink-value);
		margin-bottom: 3px;
		white-space: nowrap;
		transition: background var(--dur-hover) var(--ease);
	}

	.reset:hover {
		background: var(--surface-hover);
	}

	.footnote {
		flex: none;
		padding: 9px 16px 11px;
		border-top: 1px solid var(--ink-rule-soft);
		font-size: var(--text-caption);
		color: var(--ink-caption-dim);
	}

	/* Whichever clause opens the sentence — see the comment on the markup. */
	.footnote::first-letter {
		text-transform: uppercase;
	}

	.pager {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 7px 16px;
		border-top: 1px solid var(--ink-rule-soft);
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.where {
		text-align: center;
		min-width: 0;
	}

	.of {
		color: var(--ink-caption-dim);
	}

	/* Prev and Next, and Reset above: the target's height (#189). */
	.step {
		min-height: var(--target);
		font-size: var(--text-row);
		padding: 4px 10px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-border-soft);
		color: var(--ink-value);
		white-space: nowrap;
	}

	.step:hover:not(:disabled) {
		background: var(--surface-hover);
	}

	.step:disabled {
		opacity: 0.35;
		cursor: default;
	}

	.loading {
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 0 16px;
	}

	@media (max-width: 767px) {
		.footnote {
			padding: 8px 12px 10px;
		}

		.pager {
			padding: 7px 12px;
		}

		.of {
			display: none;
		}

		.desk-only {
			display: none;
		}
	}
</style>
