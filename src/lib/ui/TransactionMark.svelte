<script lang="ts">
	import type { TradeMark } from '$lib/domain/ownership';

	let { mark }: { mark: TradeMark } = $props();

	/*
	 * A Form 4 row's mark (#243): a ring, a dot or a dash, in the strong
	 * verdict pair (bullish for buys, bearish for sells) or neutral colour,
	 * at the board's 9px. The shape and tone are `tradeMark`'s; this only
	 * draws them. Decorative — the words beside it say the transaction, so
	 * the mark is never the only cue.
	 */
</script>

<svg class="mark" data-tone={mark.tone} width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
	{#if mark.shape === 'dash'}
		<path d="M1 4.5h7" />
	{:else}
		<circle cx="4.5" cy="4.5" r="3.6" class:filled={mark.shape === 'dot'} />
	{/if}
</svg>

<style>
	.mark {
		flex: none;
		display: block;
		color: var(--verdict-neutral);
	}

	.mark[data-tone='loss'] {
		color: var(--verdict-bear-strong);
	}

	.mark[data-tone='gain'] {
		color: var(--verdict-bull-strong);
	}

	circle {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.4;
	}

	circle.filled {
		fill: currentColor;
	}

	path {
		stroke: currentColor;
		stroke-width: 2;
	}
</style>
