<script lang="ts">
	import { viewTitle } from '$lib/domain/pageHead';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import ViewScroll from '$lib/ui/ViewScroll.svelte';
	import SidebarSimple from 'phosphor-svelte/lib/SidebarSimple';
	import FilterBar from '$lib/screener/FilterBar.svelte';
	import ScreenerTable from '$lib/screener/ScreenerTable.svelte';
	import PreviewDrawer from '$lib/screener/PreviewDrawer.svelte';
	import NoMatches from '$lib/screener/NoMatches.svelte';
	import { COLUMNS, usesLegacySpelling } from '$lib/domain/marketScreen';
	import type { ScreenerName } from '$lib/domain/screenerQuery';
	import { sessionDay } from '$lib/domain/session';
	import { screener } from '$lib/state/screener.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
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
			// A bookmark from before #417 spells Today as `verdict`: same screen, new address.
			if (!screener.invalid && usesLegacySpelling(params)) {
				void goto(screener.href(screener.query), { replaceState: true, keepFocus: true, noScroll: true });
			}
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
	 * The count, over every listing (#208): "14 names match your filters.",
	 * with the universe beside it in label type, or the universe alone with
	 * no filter. What a filter could not check is on its token ("· 4,402
	 * unchecked"); a sort over a column only some matches have says so in
	 * the note.
	 */
	const sentence = $derived.by(() => {
		const r = screener.result;
		if (!r) return screener.invalid ? 'This link’s screen does not parse.' : 'Searching every listing…';
		if (!r.filters.length) return `All ${n(r.universe)} US common-stock listings.`;
		const yours = r.filters.length === 1 ? 'your filter' : 'your filters';
		return `${n(r.total)} ${r.total === 1 ? 'name matches' : 'names match'} ${yours}.`;
	});

	const note = $derived.by(() => {
		const r = screener.result;
		if (!r) return undefined;
		const of = r.filters.length ? `of ${n(r.universe)} US common-stock listings` : '';
		const sorted =
			r.sortedOver !== undefined
				? `sorted by ${COLUMNS[r.sort].label} across the ${n(r.sortedOver)} that have one`
				: '';
		return [of, sorted].filter(Boolean).join(' · ') || undefined;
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

	/*
	 * Desktop Quick-Preview Drawer state (#492): clicking a row at `>= 1280px`
	 * previews its Signal Read, 3M sparkline, and metrics in place without
	 * navigating away or disturbing filters, sort, page, or scroll position.
	 * `activeRow` reads the freshest matching row from `screener.rows` so 20s
	 * reprices update the preview, falling back to the selected snapshot if
	 * filters or paging move that symbol off the current page.
	 */
	let previewOpen = $state(true);
	let selectedRow = $state<ScreenerName | null>(null);
	const activeRow = $derived(
		selectedRow ? (screener.rows.find((r) => r.sym === selectedRow!.sym) ?? selectedRow) : null
	);

	function onselect(row: ScreenerName) {
		selectedRow = row;
		previewOpen = true;
	}

	// Cross-view rule: opening a name (double-click, CTA, or narrow viewport tap)
	// sets the symbol *and* navigates to the terminal.
	function onopen(symbol: string) {
		selection.select(symbol);
		goto(`/terminal/${symbol}`);
	}
</script>

<svelte:head><title>{viewTitle('screener')}</title></svelte:head>

<!--
	On a phone the whole view is one scroller (`ViewScroll`): the header and
	the filters scroll away, the table's column heads stay stuck to its top,
	and the pager and the footnote are the end of the scroll.
-->
{#snippet previewToggle()}
	{#if viewport.inspectorDock}
		<button
			type="button"
			class="preview-toggle"
			aria-pressed={previewOpen}
			aria-label={previewOpen ? 'Hide quick preview' : 'Show quick preview'}
			onclick={() => (previewOpen = !previewOpen)}
		>
			<SidebarSimple size={15} aria-hidden="true" />
			<span>{previewOpen ? 'Hide preview' : 'Preview'}</span>
		</button>
	{/if}
{/snippet}

<ViewScroll>
	<!-- Query header & filters across the top, then the split body below (#492). -->
	<section class="island query" aria-label="Query">
		<ViewHeader
			eyebrow={tag ? `Screener · ${tag}` : 'Screener'}
			{sentence}
			{note}
			action={viewport.inspectorDock ? previewToggle : undefined}
		/>

		<FilterBar />
	</section>

	<div class="body-split">
		<section class="island results" aria-label="Results">

		{#if screener.invalid}
			<ErrorPanel title="This screen’s link is malformed" detail={screener.invalid} onretry={() => nav(screener.resetHref())} />
		{:else if screener.error && !screener.result}
			<ErrorPanel title="The screener is unavailable" detail={screener.error} onretry={() => screener.load(true)} />
		{:else if !screener.result}
			<div class="loading">
				{#each Array(12) as _, i (i)}
					<Skeleton height="44px" />
				{/each}
			</div>
		{:else if screener.result.total === 0}
			<NoMatches />
		{:else}
			<ScreenerTable
				selectedSymbol={viewport.inspectorDock && previewOpen ? activeRow?.sym : undefined}
				onselect={viewport.inspectorDock ? onselect : undefined}
				{onopen}
			/>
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
		One line (#208): which columns the warmer reads, over what floor, and how
		far it has got — desk only, since the phone draws none of them. Outside
		the session a clause leads, at every width, saying what Last and Chg %
		are.
	-->
	{#if closeDay || screener.result}
		<p class="footnote" class:desk-only={!closeDay}>
			{#if closeDay}<span>Last and Chg % are the {closeDay} close and its move</span>{/if}{#if screener.result}<span
					class="desk-only"
					>{closeDay ? ' · ' : ''}P/E, yield, RSI and consensus are read for listings over ${screener.result
						.columns.floor / 1e9}B · {n(screener.result.columns.warmed)} of {n(screener.result.columns.eligible)} read so
					far</span
				>{/if}
		</p>
	{/if}
		</section>

		{#if viewport.inspectorDock && previewOpen}
			<PreviewDrawer row={activeRow} onclose={() => (previewOpen = false)} />
		{/if}
	</div>
</ViewScroll>

<style>
	.query {
		flex: none;
	}

	.preview-toggle {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: max(28px, var(--target));
		padding: 0 10px;
		border-radius: var(--r-control);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line-faint);
		font-size: var(--text-small);
		color: var(--ink-secondary);
		white-space: nowrap;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease),
			box-shadow var(--dur-hover) var(--ease);
	}

	.preview-toggle:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
		box-shadow: inset 0 0 0 1px var(--ink-line);
	}

	.preview-toggle[aria-pressed='true'] {
		background: var(--surface-active);
		color: var(--ink-body);
		box-shadow: inset 0 0 0 1px var(--ink-line);
	}

	.body-split {
		flex: 1;
		display: flex;
		gap: var(--island-gap);
		min-width: 0;
		min-height: 0;
		background: var(--seam);
	}

	.results {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow: clip;
	}

	@media (max-width: 767px) {
		.body-split {
			flex: none;
			display: block;
			background: var(--panel);
			overflow: visible;
		}

		.results {
			flex: none;
			overflow: visible;
		}
	}

	.footnote {
		flex: none;
		margin: 0;
		padding: 10px 16px 12px;
		border-top: 1px solid var(--ink-line);
		font-size: var(--text-caption);
		color: var(--ink-label);
	}


	.pager {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 8px 16px;
		border-top: 1px solid var(--ink-line);
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.where {
		text-align: center;
		min-width: 0;
	}

	.of {
		color: var(--ink-label);
	}

	/* Prev and Next: the target's height (#189). */
	.step {
		min-height: var(--target);
		font-size: var(--text-row);
		padding: 4px 10px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-line-strong);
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
			padding: 8px 12px;
		}

		.of {
			display: none;
		}

		.desk-only {
			display: none;
		}
	}
</style>
