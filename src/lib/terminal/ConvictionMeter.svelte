<script lang="ts">
	import type { Read } from '$lib/domain/theRead';

	let { read }: { read: Read } = $props();
</script>

<!-- Width is owned by CSS so the breakpoints can change it: 250 / 170 / auto. -->
<div class="conviction">
	<div class="top">
		<span class="label">Conviction</span>
		<span class="value">{read.conviction}%</span>
	</div>

	<!--
		One cell per check, in check order. Keyed by index rather than verdict so
		the cells animate in place when the symbol changes instead of being
		destroyed and recreated.
	-->
	<div class="meter">
		{#each read.meter as verdict, i (i)}
			<span class="cell" data-verdict={verdict} style:animation-delay="{i * 50}ms"></span>
		{/each}
	</div>

	<div class="counts">
		<span class="for">{read.forCount} for</span>
		<span class="against">{read.againstCount} against</span>
		<span>{read.flatCount} flat</span>
	</div>
</div>

<style>
	.conviction {
		flex: none;
		width: 250px;
		display: flex;
		flex-direction: column;
		gap: 7px;
	}

	/* 1280–1599 narrows the meter; below 768 it goes full width. */
	@media (max-width: 1599px) and (min-width: 768px) {
		.conviction {
			width: 170px;
		}
	}

	@media (max-width: 767px) {
		.conviction {
			width: auto;
		}
	}

	.top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	.label {
		font-size: var(--text-micro);
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.value {
		font-size: var(--text-control);
		font-weight: 600;
	}

	.meter {
		display: flex;
		gap: 3px;
	}

	.cell {
		flex: 1;
		height: 5px;
		border-radius: 2px;
		display: block;
		background: rgb(var(--ink) / 0.18);
		transform-origin: left center;
		animation: fill var(--dur-meter) var(--ease) backwards;
	}

	.cell[data-verdict='BULLISH'] {
		background: var(--up);
	}

	.cell[data-verdict='BEARISH'] {
		background: var(--down);
	}

	@keyframes fill {
		from {
			transform: scaleX(0);
		}
		to {
			transform: scaleX(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.cell {
			animation: none;
		}
	}

	.counts {
		display: flex;
		gap: 14px;
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.for {
		color: var(--up);
	}

	.against {
		color: var(--down);
	}
</style>
