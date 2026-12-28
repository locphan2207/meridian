<script lang="ts">
	import { tokenizeNumber } from '$lib/domain/numberFlow';

	/**
	 * Odometer rolling digit reels for headline figures (#500).
	 *
	 * Each digit column renders a vertical 0–9 strip inside a clipped slot with
	 * alpha edge masking (`mask-image`), so it blends seamlessly over both
	 * Obsidian Night and Daylight Broadsheet panels and during tick-flash washes
	 * without hard-coded background colours.
	 *
	 * Place-value keys come from `domain/numberFlow.ts`: when a number changes
	 * magnitude (e.g. `99.95` → `100.05`), shared columns keep their identity
	 * and roll smoothly while newly mounted digits start directly at their target
	 * value (never rolling up from zero). Absent inputs (`undefined` / `—`) render
	 * as a plain em dash with no reels.
	 *
	 * Accessibility: screen readers hear one coherent value via `.sr` while the
	 * visual reels are `aria-hidden="true"`. Under `prefers-reduced-motion: reduce`,
	 * reel transitions are disabled completely for instantaneous swaps.
	 */
	interface Props {
		/** Formatted numeric string (e.g. `"345.67"`, `"1,234.56"`) or `undefined` / `—` when absent. */
		value: string | undefined;
	}

	let { value }: Props = $props();

	const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
	const parts = $derived(tokenizeNumber(value));
</script>

{#if parts.absent}
	<span class="number-flow absent">{parts.text}</span>
{:else}
	<span class="number-flow" data-value={parts.text}>
		<span class="sr">{parts.text}</span>
		<span class="visual" aria-hidden="true">
			{#each parts.tokens as token (token.key)}
				{#if token.kind === 'digit'}
					<span class="slot" data-place={token.key}>
						<span class="reel" style:--digit={token.digit}>
							{#each DIGITS as d (d)}
								<span class="digit">{d}</span>
							{/each}
						</span>
					</span>
				{:else}
					<span class="char">{token.char}</span>
				{/if}
			{/each}
		</span>
	</span>
{/if}

<style>
	.number-flow {
		--nf-dur: var(--dur-reel, 480ms);
		--nf-ease: var(--ease-reel, cubic-bezier(0.22, 1, 0.36, 1));
		--nf-row: 1.14em;

		position: relative;
		display: inline-flex;
		align-items: baseline;
		font-variant-numeric: tabular-nums;
	}

	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.visual {
		display: inline-flex;
		align-items: center;
		margin-block: -0.07em;
		user-select: none;
	}

	.slot {
		display: inline-flex;
		flex-direction: column;
		height: var(--nf-row);
		overflow: clip;
		-webkit-mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			black 12%,
			black 88%,
			transparent 100%
		);
		mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			black 12%,
			black 88%,
			transparent 100%
		);
	}

	.reel {
		flex: none;
		display: flex;
		flex-direction: column;
		transform: translateY(calc(var(--digit, 0) * -10%));
		transition: transform var(--nf-dur) var(--nf-ease);
		will-change: transform;
	}

	.digit {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		height: var(--nf-row);
		line-height: 1;
	}

	.char {
		flex: none;
		display: inline-flex;
		align-items: center;
		height: var(--nf-row);
		line-height: 1;
	}

	@media (prefers-reduced-motion: reduce) {
		.reel {
			transition: none;
			will-change: auto;
		}
	}
</style>
