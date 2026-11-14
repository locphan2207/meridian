<script lang="ts">
	import Skeleton from '$lib/ui/Skeleton.svelte';

	export interface Stat {
		k: string;
		v: string;
		/**
		 * Provenance for figures that are real but not current.
		 *
		 * This replaced a `sim` flag that marked a value as simulated with a dotted
		 * underline. That mark was necessary while these grids were genuinely mixed
		 * — nine real rows beside three no endpoint would answer for — and it is
		 * meaningless now that every row has a real source: a mark that is never
		 * set implies its absence is a claim.
		 *
		 * What is still worth disclosing is age. Short interest is published
		 * fortnightly and can be three weeks old; implied vol is delayed. Those are
		 * facts about the number rather than defects in it, so the note says which.
		 */
		note?: string;
	}

	interface Props {
		title: string;
		stats: Stat[];
		/** Two label/value pairs per row, as in the design's key-statistics block. */
		columns?: number;
		/**
		 * The read these values come from has not settled yet.
		 *
		 * Every figure in every one of these grids is drawn from the company
		 * record, so while that request is out the whole column is unknown — and
		 * an em dash is the wrong way to say so. The dash means "we asked and
		 * there is none", which is a settled answer; printing it during a load
		 * tells a reader to stop waiting for a number that is about to arrive.
		 * The labels stay, because those are known either way.
		 */
		pending?: boolean;
	}

	let { title, stats, columns = 2, pending = false }: Props = $props();
</script>

<div class="block">
	<span class="section-label">{title}</span>
	<!-- A data attribute rather than an inline style, so the mobile media
	     query can override it without !important. -->
	<div class="grid" data-columns={columns}>
		{#each stats as stat (stat.k)}
			<span class="k">{stat.k}</span>
			{#if pending}
				<span class="v loading"><Skeleton width="48px" height="10px" /></span>
			{:else}
				<span class="v" data-noted={stat.note ? true : undefined} title={stat.note}>
					{stat.v}
				</span>
			{/if}
		{/each}
	</div>
</div>

<style>
	.block {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.grid {
		display: grid;
		gap: 0 14px;
		align-items: baseline;
	}

	.grid[data-columns='1'] {
		grid-template-columns: 1fr auto;
	}

	.grid[data-columns='2'] {
		grid-template-columns: repeat(2, 1fr auto);
	}

	/* Same specificity as the rules above, declared later, so it wins. */
	@media (max-width: 767px) {
		.grid[data-columns] {
			grid-template-columns: 1fr auto;
		}
	}

	.k,
	.v {
		font-size: var(--text-row);
		padding: 4px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
	}

	.k {
		color: var(--ink-tertiary);
		white-space: nowrap;
	}

	.v {
		font-family: var(--font-num);
		text-align: right;
		color: var(--ink-value);
	}

	/* The skeleton is a block, so it needs pushing to the right edge the digits
	   it stands in for would have sat against. */
	.v.loading {
		display: flex;
		justify-content: flex-end;
		align-items: center;
	}

	/* A figure that is real but not current — a fortnightly short-interest report,
	   a delayed implied vol. Quiet enough to ignore while reading the column,
	   legible once looked for. The treatment is inherited from the simulated-value
	   mark this replaced, because the reading is the same: trust it, with a
	   caveat you can hover for. */
	.v[data-noted] {
		text-decoration: underline dotted rgb(var(--ink) / 0.3);
		text-underline-offset: 3px;
		cursor: help;
	}
</style>
