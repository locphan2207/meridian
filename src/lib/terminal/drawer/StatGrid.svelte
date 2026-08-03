<script lang="ts">
	interface Props {
		title: string;
		stats: { k: string; v: string }[];
		/** Two label/value pairs per row, as in the design's key-statistics block. */
		columns?: number;
	}

	let { title, stats, columns = 2 }: Props = $props();
</script>

<div class="block">
	<span class="section-label">{title}</span>
	<!-- A data attribute rather than an inline style, so the mobile media
	     query can override it without !important. -->
	<div class="grid" data-columns={columns}>
		{#each stats as stat (stat.k)}
			<span class="k">{stat.k}</span>
			<span class="v">{stat.v}</span>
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
</style>
