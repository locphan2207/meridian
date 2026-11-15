<script lang="ts">
	import { barScale } from '$lib/domain/overview';
	import type { Performance, PerformanceRow } from '$lib/domain/quote';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/**
	 * Performance, drawn against zero (#197).
	 *
	 * It was seven numbers in a column, and nothing in it showed that a year
	 * was thirty times today. Each horizon is a bar now, every row on the one
	 * scale `barScale` sets from the largest move, so the lengths compare; a
	 * fall extends left of the zero line. The relative row sits apart under a
	 * rule, because it is a different kind of figure — the stock against the
	 * S&P 500, not the stock — though it is drawn on the same scale, so its bar
	 * is not mistaken for a large move when it is a small one.
	 *
	 * Three states a row: a skeleton while its read is out, the dash and no bar
	 * when there is no move, and "Unavailable" and no bar when the read that
	 * answers for it failed. A row with no value draws no bar at all, never a
	 * zero-length one. Nothing animates on arrival.
	 */
	interface Props {
		performance: Performance;
		/** The record's read (every row but Today) has not settled. */
		pending: boolean;
		/** The price snapshot (Today) has not arrived. */
		pricePending: boolean;
		/** Why a failed row failed, for its title. */
		why?: string;
	}

	let { performance, pending, pricePending, why }: Props = $props();

	const scale = $derived(barScale([...performance.horizons, performance.relative].map((r) => r.value)));

	const waiting = (r: PerformanceRow) => (r.k === 'Today' ? pricePending : pending);
</script>

{#snippet row(r: PerformanceRow)}
	{@const place = scale.place(r.value)}
	<span class="k">{r.k}</span>
	{#if waiting(r)}
		<span class="track"><Skeleton height="8px" radius="var(--r-bar)" /></span>
		<span class="v loading"><Skeleton width="48px" height="10px" /></span>
	{:else}
		<span class="track" aria-hidden="true">
			<span class="zero" style:left="{scale.zero}%"></span>
			{#if place}
				<span
					class="bar"
					data-side={place.side}
					data-moved={place.width > 0 ? true : undefined}
					style:left={place.side === 'up' ? `${place.left}%` : undefined}
					style:right={place.side === 'down' ? `${100 - place.left - place.width}%` : undefined}
					style:width="{place.width}%"
				></span>
			{/if}
		</span>
		{#if r.failed}
			<span class="v failed" title={why}>Unavailable</span>
		{:else}
			<span class="v" data-dir={r.value === undefined ? undefined : r.value < 0 ? 'down' : 'up'}>{r.v}</span>
		{/if}
	{/if}
{/snippet}

<h2 class="title">Performance</h2>
<div class="rows">
	{#each performance.horizons as r (r.k)}
		{@render row(r)}
	{/each}
	<span class="rule" aria-hidden="true"></span>
	{@render row(performance.relative)}
</div>

<style>
	.title {
		margin: 0 0 12px;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	/* One grid for every row, the relative one included, so its bar and its
	   figure line up with the horizons' above the rule. */
	.rows {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr) max-content;
		align-items: center;
		gap: 0 12px;
		font-size: var(--text-row);
	}

	.k {
		min-height: 28px;
		display: flex;
		align-items: center;
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.track {
		position: relative;
		height: 8px;
	}

	/* The zero line runs past the bar, so the rows read as one axis. */
	.zero {
		position: absolute;
		top: -10px;
		bottom: -10px;
		width: 1px;
		background: var(--ink-border);
	}

	.bar {
		position: absolute;
		top: 0;
		bottom: 0;
		background: var(--up);
		border-radius: 0 var(--r-bar) var(--r-bar) 0;
	}

	.bar[data-side='down'] {
		background: var(--down);
		border-radius: var(--r-bar) 0 0 var(--r-bar);
	}

	/* A move too small to see at this scale still shows its side: a fall is
	   anchored at zero by its right edge, so the sliver grows leftward. */
	.bar[data-moved] {
		min-width: 2px;
	}

	.v {
		font-family: var(--font-num);
		text-align: right;
		color: var(--ink-value);
	}

	.v[data-dir='up'] {
		color: var(--up-text);
	}

	.v[data-dir='down'] {
		color: var(--down-text);
	}

	.v.loading {
		display: flex;
		justify-content: flex-end;
	}

	.v.failed {
		font-family: var(--font-ui);
		color: var(--ink-tertiary);
	}

	/* The relative row is a different kind of figure: a rule sets it apart. */
	.rule {
		grid-column: 1 / -1;
		height: 1px;
		margin: 8px 0;
		background: var(--ink-rule-faint);
	}
</style>
