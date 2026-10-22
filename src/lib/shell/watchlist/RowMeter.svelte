<script lang="ts">
	import { CHECK_COUNT, tallyOf, type MeterRead } from '$lib/domain/signalRead';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		symbol: string;
		/** The row's read — the band's own for the open name; see `signalReads.get`. */
		read?: MeterRead;
		/** The read is out and nothing is in hand yet. */
		pending?: boolean;
		/** Why there is no read, when the request failed or the name is unknown. */
		failure?: string;
	}

	let { symbol, read, pending = false, failure }: Props = $props();

	/*
	 * The band's meter, one line high, under a watchlist row.
	 *
	 * Eleven cells in check order with the band's fills: `--up` bullish,
	 * `--down` bearish, a filled neutral, and an outline where a check has no
	 * input — never a neutral, since absence is not a reading. No labels: the
	 * row is a scan, the title and the accessible name carry the tally, and the
	 * names are one click away on the band.
	 *
	 * Not animated on arrival. The band's meter arrives as a wave because the
	 * open name's answer is the one thing the reader is waiting for; twenty rows
	 * landing one after another down the rail would be motion in the corner of
	 * the eye for half a minute on a cold list. Keyed by index, so a refresh
	 * updates each cell in place and a flipped verdict crosses over in colour,
	 * as a band cell does.
	 */
	const tally = $derived(read ? tallyOf(symbol, read) : undefined);
	const slots = Array.from({ length: CHECK_COUNT }, (_, i) => i);
</script>

{#if read}
	<span class="meter" role="img" aria-label={tally} title={tally}>
		{#each read.meter as verdict, i (i)}
			<span class="cell" data-verdict={verdict}></span>
		{/each}
	</span>
{:else if pending}
	<span class="meter" aria-hidden="true">
		{#each slots as i (i)}
			<span class="slot"><Skeleton width="100%" height="4px" radius="1px" variant="bar" /></span>
		{/each}
	</span>
{:else}
	<!-- No read and none coming: the line stays so the row keeps its height,
	     empty rather than eleven outlines, which would claim every check was
	     asked and had no input. -->
	<span class="meter" title={failure ? `${symbol} signals unavailable · ${failure}` : undefined}
	></span>
{/if}

<style>
	.meter {
		display: flex;
		gap: 2px;
		height: 4px;
		margin-top: 5px;
	}

	.cell,
	.slot {
		flex: 1;
		min-width: 0;
		display: block;
		height: 4px;
	}

	.cell {
		border-radius: 1px;
		background: var(--ink-border);
		transition:
			background-color var(--dur-view) var(--ease),
			box-shadow var(--dur-view) var(--ease);
	}

	.cell[data-verdict='BULLISH'] {
		background: var(--up);
	}

	.cell[data-verdict='BEARISH'] {
		background: var(--down);
	}

	.cell[data-verdict='ABSENT'] {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--ink-border);
	}

	@media (prefers-reduced-motion: reduce) {
		.cell {
			transition: none;
		}
	}
</style>
