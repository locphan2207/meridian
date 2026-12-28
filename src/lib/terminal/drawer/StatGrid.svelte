<script lang="ts">
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/**
	 * Overview's figures as tiles (#197): the label above, the value under it
	 * at the hero-stat size, on a card of their own.
	 *
	 * It was a list of label/value rows whose labels sat 300px from their
	 * values at 1440, so the eye crossed the row to pair them. A tile keeps the
	 * pair together at any width, and the grid takes as many across as fit:
	 * five at 1440, two on a phone.
	 *
	 * Three states, per tile. **Pending**: the read these values come from has
	 * not settled, and an em dash would be the wrong answer — the dash means "we
	 * asked and there is none", which tells a reader to stop waiting for a
	 * number about to arrive; the label stays, because that is known either
	 * way. **Absent**: the dash. **Failed**: the read that answers for this tile
	 * did not answer, which is not "none" and is not drawn as a dash. A tile
	 * says "Unavailable", and the tab names the read under the grid.
	 */
	interface Cell {
		k: string;
		v: string;
		/** A second figure beside the value — a 52-week bound's distance from the price. */
		aside?: { v: string; dir?: 'up' | 'down' };
		failed?: boolean;
		/** Why it failed, for the tile's title. */
		why?: string;
	}

	interface Props {
		/** Names the grid for assistive technology; the visible heading is the tab's. */
		label: string;
		cells: Cell[];
		pending?: boolean;
	}

	let { label, cells, pending = false }: Props = $props();
</script>

<div class="grid-scope">
	<dl class="tiles" aria-label={label}>
		{#each cells as cell (cell.k)}
			<div class="tile">
				<dt>{cell.k}</dt>
				{#if pending}
					<dd class="loading"><Skeleton width="64px" height="14px" /></dd>
				{:else if cell.failed}
					<dd class="failed" title={cell.why}>Unavailable</dd>
				{:else}
					<dd>
						{cell.v}{#if cell.aside}<span class="aside" data-dir={cell.aside.dir}>{cell.aside.v}</span>{/if}
					</dd>
				{/if}
			</div>
		{/each}
	</dl>
</div>

<style>
	.grid-scope {
		container-type: inline-size;
		min-width: 0;
	}

	/*
	 * Balanced against Key statistics' ten tiles (#518): five columns (2×5) from
	 * 750px of container width up (1440 with both sidebars docked is ~785px,
	 * 1024 and 1600+ are wider) and two columns (5×2) below it, avoiding the
	 * three-column wrap that orphaned Average volume alone on row 4.
	 */
	.tiles {
		margin: 0;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}

	/* A card inside the drawer's island (#193): raised, rounded, no outline. */
	.tile {
		min-width: 0;
		padding: 12px 14px;
		border-radius: var(--r-tile);
		background: var(--raised);
	}

	@container (min-width: 750px) {
		.tiles {
			grid-template-columns: repeat(5, minmax(0, 1fr));
		}
	}

	@container (min-width: 750px) and (max-width: 919px) {
		.tile {
			padding: 11px 12px;
		}

		.aside {
			display: block;
			margin-left: 0;
			margin-top: 2px;
		}
	}

	dt {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	dd {
		margin: 4px 0 0;
		font-family: var(--font-num);
		font-size: var(--text-hero-stat);
		color: var(--ink-body);
		overflow-wrap: anywhere;
	}

	/* The skeleton stands where the digits will, at their height. */
	.loading {
		display: flex;
		align-items: center;
		min-height: 1.5em;
	}

	.failed {
		font-family: var(--font-ui);
		font-size: var(--text-ui);
		line-height: 1.85;
		color: var(--ink-tertiary);
	}

	.aside {
		margin-left: 0.5em;
		font-size: var(--text-small);
		color: var(--ink-tertiary);
	}

	.aside[data-dir='up'] {
		color: var(--up-text);
	}

	.aside[data-dir='down'] {
		color: var(--down-text);
	}

	/* A phone's two-up (below 768): tighter padding and figure size so two tiles
	   fit across a 360px screen with zero clipping. */
	@media (max-width: 767px) {
		.tiles {
			gap: 6px;
		}

		.tile {
			padding: 10px 12px;
		}

		dd {
			font-size: var(--text-body);
		}

		/* A 52-week bound's distance wraps under its figure rather than
		   crowding it out of a half-width tile. */
		.aside {
			display: block;
			margin-left: 0;
		}
	}
</style>
