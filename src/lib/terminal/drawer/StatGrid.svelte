<script lang="ts">
	export interface Stat {
		k: string;
		v: string;
		/**
		 * This figure is simulated while its neighbours are not. Marks the value
		 * rather than the block, because after the fundamentals endpoints went in
		 * these grids became genuinely mixed — nine real rows and three that no
		 * free-tier endpoint answers for.
		 */
		sim?: boolean;
	}

	interface Props {
		title: string;
		stats: Stat[];
		/** Two label/value pairs per row, as in the design's key-statistics block. */
		columns?: number;
	}

	let { title, stats, columns = 2 }: Props = $props();

	const SIM_HINT = 'Simulated — no endpoint for this figure on the current data plan.';
</script>

<div class="block">
	<span class="section-label">{title}</span>
	<!-- A data attribute rather than an inline style, so the mobile media
	     query can override it without !important. -->
	<div class="grid" data-columns={columns}>
		{#each stats as stat (stat.k)}
			<span class="k">{stat.k}</span>
			<span class="v" data-sim={stat.sim || undefined} title={stat.sim ? SIM_HINT : undefined}>
				{stat.v}
			</span>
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
		text-align: right;
		color: var(--ink-value);
	}

	/* Quiet enough to ignore while reading the column, legible once looked for —
	   the same intent as the top bar's disclosure chip, at field scale. */
	.v[data-sim] {
		color: var(--ink-tertiary);
		text-decoration: underline dotted rgb(var(--ink) / 0.3);
		text-underline-offset: 3px;
		cursor: help;
	}
</style>
