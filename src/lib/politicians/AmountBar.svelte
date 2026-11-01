<script lang="ts">
	import type { ApiTradeKind } from '$lib/data/api';
	import { BAND_STEPS, bandSteps, isSale } from '$lib/domain/congressFeed';

	interface Props {
		band: number | undefined;
		kind: ApiTradeKind | undefined;
	}

	let { band, kind }: Props = $props();

	const lit = $derived(bandSteps(band));
	const tone = $derived(kind === 'purchase' ? 'up' : isSale(kind) ? 'down' : 'none');
	const steps = Array.from({ length: BAND_STEPS }, (_, i) => i);
</script>

<!--
	The form's eleven amount ranges as eleven rising steps, lit to the one the
	filer ticked: green for a purchase, red for a sale (rule 5 — money in, money
	out), muted ink for an exchange or a type that could not be read. An exact
	figure has no band and lights nothing. Decorative: the range is printed
	beside it, so the bar is hidden from a screen reader.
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
		height: 15px;
	}

	.step {
		width: 3px;
		height: calc(5px + var(--step) * 1px);
		background: var(--ink-border-faint);
	}

	.bar[data-tone='up'] .lit {
		background: var(--up);
	}

	.bar[data-tone='down'] .lit {
		background: var(--down);
	}

	.bar[data-tone='none'] .lit {
		background: var(--ink-secondary);
	}
</style>
