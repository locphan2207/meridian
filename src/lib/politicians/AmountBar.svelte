<script lang="ts">
	import type { ApiTradeKind } from '$lib/data/api';
	import { BAND_STEPS, bandSteps, tradeTone } from '$lib/domain/congressFeed';

	interface Props {
		band: number | undefined;
		kind: ApiTradeKind | undefined;
	}

	let { band, kind }: Props = $props();

	const lit = $derived(bandSteps(band));
	const tone = $derived(tradeTone(kind));
	const steps = Array.from({ length: BAND_STEPS }, (_, i) => i);
</script>

<!--
	The form's eleven amount ranges as eleven rising steps, lit to the one the
	filer ticked: the strong verdict pair (bullish for a purchase, bearish for a
	sale — buys and sells carry sentiment, not price moves), muted ink for an
	exchange or a type that could not be read. An exact figure has no band and
	lights nothing. Decorative: the range is printed beside it, so the bar is
	hidden from a screen reader.
-->
<span class="bar" data-tone={tone} aria-hidden="true">
	{#each steps as i (i)}
		<span class="step" class:lit={i < lit} style:--step={i}></span>
	{/each}
</span>

<style>
	.bar {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 14px;
	}

	/* Unlit at the rule's ink, the feed board's (#246). */
	.step {
		width: 4px;
		height: calc(4px + var(--step) * 1px);
		background: var(--ink-line);
	}

	.bar[data-tone='up'] .lit {
		background: var(--verdict-bull-strong);
	}

	.bar[data-tone='down'] .lit {
		background: var(--verdict-bear-strong);
	}

	.bar[data-tone='none'] .lit {
		background: var(--ink-secondary);
	}
</style>
