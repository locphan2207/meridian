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
	<span class="symbol">{q.symbol}</span>

	{#if q.pricePending}
		<Skeleton width="112px" height="12px" />
	{:else}
		<span class="price">
			<span class="last">{q.last}</span>
			<span class="change" data-dir={q.dir}>
				<span class="abs">{q.change}</span>
				({q.changePct})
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
		height: var(--condensed-h);
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 0 8px 0 14px;
		background: var(--panel);
		border-bottom: 1px solid var(--ink-rule-soft);
		visibility: hidden;
	}

	.bar.condensed {
		visibility: visible;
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
		font-size: var(--text-figure);
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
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
		background: var(--ink-hover);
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
		.bar {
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
