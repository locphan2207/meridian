<script lang="ts">
	import ArrowUp from 'phosphor-svelte/lib/ArrowUp';
	import type { Spark } from '$lib/domain/relative';
	import type { QuoteView } from '$lib/domain/quote';
	import type { Read } from '$lib/domain/theRead';
	import Sparkline from '$lib/terminal/rail/Sparkline.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		/** The header's formatted quote — the same object, not a second formatting. */
		quote: QuoteView;
		/** The band's read, which the meter above draws too. */
		read: Read;
		/** The checks are still waiting on their inputs — see the terminal page. */
		pending: boolean;
		/** The chart's own line at this size (`trendLine`); absent with no bars. */
		trend: Spark | undefined;
		/** The drawer's tab bar has reached the top of the column. */
		condensed: boolean;
		onback: () => void;
	}

	let { quote: q, read, pending, trend, condensed, onback }: Props = $props();

	/*
	 * The quote, Signal Read and the chart, folded into one row for as long as
	 * the reader is in the drawer.
	 *
	 * Everything here is handed down from the page — the header's `QuoteView`,
	 * the band's `Read`, the chart's bars reduced by `trendLine` — and nothing
	 * is fetched or worked out again, so the bar cannot disagree with the
	 * header it stands in for (CLAUDE.md, "One computation, two consumers").
	 *
	 * It is a convenience and nothing more: every figure on it is on the page
	 * above, and its one control does what scrolling up does. So while it is
	 * collapsed it is hidden from assistive tech and its button is disabled,
	 * and tabbing never lands on a control nobody can see.
	 */
	const tally = $derived(
		read.answeredCount
			? `Signals ${read.stance} · ${read.bullishCount} for, ${read.bearishCount} against`
			: 'No signal has an input yet'
	);
</script>

<div class="bar" class:condensed aria-hidden={!condensed} data-condensed-bar>
	<div class="pane">
	<span class="symbol">{q.symbol}</span>

	{#if q.pricePending}
		<Skeleton width="112px" height="12px" />
	{:else}
		<span class="price">
			<span class="last">{q.last}</span>
			<!-- The percentage first and the points in brackets, as the header
			     reads; below 768 the bracket is what gives way. -->
			<span class="change" data-dir={q.dir}>
				{q.changePct}<span class="abs">&nbsp;({q.change})</span>
			</span>
		</span>
	{/if}

	<span class="trend">
		{#if trend}
			<Sparkline spark={trend} />
		{/if}
	</span>

	{#if pending}
		<Skeleton width="160px" height="10px" />
	{:else}
		<span class="read">
			<span class="meter" aria-hidden="true">
				{#each read.meter as verdict, i (i)}
					<span class="cell" data-verdict={verdict}></span>
				{/each}
			</span>
			<span class="stance">{tally}</span>
		</span>
	{/if}

	<span class="spacer"></span>

	<button type="button" class="back" disabled={!condensed} onclick={onback}>
		<ArrowUp size="1em" weight="bold" aria-hidden="true" />
		<span class="long">Back to chart</span>
		<span class="short">Chart</span>
	</button>
	</div>
</div>

<style>
	/*
	 * Drawn above the tab bar rather than in the flow before it.
	 *
	 * The bar sits on the bottom edge of the sticky block that holds the tab
	 * bar (`Drawer.svelte`), over the last 44px of the chart, so showing it
	 * moves nothing: the panel's rows stay exactly where the reader's scroll
	 * put them. A bar that grew in the flow would push the panel 44px down at
	 * the instant it appeared — the jolt the two thresholds exist to keep off
	 * the boundary, and here it never happens at all.
	 */
	.bar {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 100%;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	/*
	 * The row itself. Below 768 it is the bar, flat on the panel with a rule
	 * under it. From 768 up it is an island of its own (#193), `--island-gap`
	 * above the drawer's: the bar's box is the pane and the gap under it, on
	 * the desk, so the panel's rows that pass beneath the stuck tab bar are
	 * not seen between the two islands or round the pane's corners.
	 */
	.pane {
		flex: none;
		height: var(--condensed-h);
		margin-bottom: var(--island-gap);
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 0 8px 0 14px;
		background: var(--panel);
		border-bottom: 1px solid var(--ink-rule-soft);
		overflow: hidden;
	}

	@media (min-width: 768px) {
		.bar {
			background: var(--desk);
		}

		.pane {
			border-bottom: none;
			border-radius: var(--r-frame);
			box-shadow: var(--island-ring);
		}
	}

	/*
	 * It slides: 220ms of height and opacity on the view's own curve, growing
	 * up from the tab bar — the one exception to motion's rule 1 besides the
	 * route change (design/README.md, Motion; owner's choice, October 2026).
	 * It answers a scroll the reader chose and never moves on a data refresh,
	 * which is the bar rule 1 sets. Visibility flips at once on the way in and
	 * after the slide on the way out, so the collapsed bar is hidden — and its
	 * button unreachable — only once it has finished leaving.
	 */
	.bar {
		height: 0;
		opacity: 0;
		visibility: hidden;
		transition:
			height var(--dur-view) var(--ease),
			opacity var(--dur-view) var(--ease),
			visibility 0s linear var(--dur-view);
	}

	.bar.condensed {
		height: calc(var(--condensed-h) + var(--island-gap));
		opacity: 1;
		visibility: visible;
		transition:
			height var(--dur-view) var(--ease),
			opacity var(--dur-view) var(--ease),
			visibility 0s;
	}

	/* Under reduced motion it snaps, as everything else that moves does. */
	@media (prefers-reduced-motion: reduce) {
		.bar,
		.bar.condensed {
			transition: none;
		}
	}

	.symbol {
		flex: none;
		font-family: var(--font-display);
		font-size: var(--text-hero-stat);
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.price {
		flex: none;
		display: flex;
		align-items: baseline;
		gap: 8px;
		white-space: nowrap;
	}

	.last {
		font-family: var(--font-display);
		font-size: var(--text-hero-stat);
		font-weight: 600;
	}

	.change {
		font-family: var(--font-num);
		font-size: var(--text-figure);
	}

	[data-dir='up'] {
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
	}

	.trend {
		flex: none;
		width: 72px;
		height: 20px;
	}

	.read {
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 10px;
	}

	/* The band's meter at the rail's size: eleven cells in check order, in the
	   band's own (strong) verdict pair, an outline where a check had no input. */
	.meter {
		flex: none;
		display: flex;
		gap: 2px;
	}

	.cell {
		width: 5px;
		height: 8px;
		background: var(--verdict-neutral);
	}

	.cell[data-verdict='BULLISH'] {
		background: var(--verdict-bull-strong);
	}

	.cell[data-verdict='BEARISH'] {
		background: var(--verdict-bear-strong);
	}

	.cell[data-verdict='ABSENT'] {
		background: none;
		box-shadow: inset 0 0 0 1px var(--verdict-absent);
	}

	.stance {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
	}

	.spacer {
		flex: 1;
	}

	.back {
		flex: none;
		display: flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 11px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-border-soft);
		font-size: var(--text-ui);
		font-weight: 500;
		white-space: nowrap;
		transition: background var(--dur-hover) var(--ease);
	}

	.back:hover {
		background: var(--surface-hover);
	}

	.short {
		display: none;
	}

	/*
	 * Below 1024 the stance gives way first: the meter stays and says the same
	 * thing in eleven cells, and the stance is the sentence's, which is on the
	 * band above. Below 768 the trend line and the absolute change go too, and
	 * the button keeps a word and its arrow — the bar has to hold a symbol, a
	 * price, a move, the meter and a 44px tap target in 390px.
	 */
	@media (max-width: 1023px) {
		.stance {
			display: none;
		}
	}

	@media (max-width: 767px) {
		.pane {
			gap: 10px;
			padding: 0 6px 0 12px;
		}

		.trend,
		.abs {
			display: none;
		}

		.back {
			align-self: stretch;
			height: auto;
			padding: 0 10px;
			border: none;
		}

		.long {
			display: none;
		}

		.short {
			display: inline;
		}
	}
</style>
