<script lang="ts">
	import { CHECK_COUNT, tallyOf, type MeterRead } from '$lib/domain/signalRead';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		symbol: string;
		/** The row's read — the band's own for the open name; see `signalReads.get`. */
		read?: MeterRead;
		/** The read is out and nothing is in hand yet. */
		pending?: boolean;
		/** Of the pending rows, this is the one being read — see `signalReads.reading`. */
		reading?: boolean;
		/** Why there is no read, when the request failed or the name is unknown. */
		failure?: string;
	}

	let { symbol, read, pending = false, reading = false, failure }: Props = $props();

	/*
	 * The band's meter as a glyph, under the symbol of a watchlist row.
	 *
	 * Eleven cells in check order, in the soft verdict pair (the band's meter
	 * is the strong one): `--verdict-bull`, `--verdict-bear`, a filled neutral, and an outline where a check has
	 * no input — never a neutral, since absence is not a reading. No labels: the
	 * row is a scan, the title and the accessible name carry the tally, and the
	 * names are one click away on the band.
	 *
	 * Fixed cells rather than the row's width: 5 × 3px with 2px gaps, 75px in
	 * all, left-aligned where the 52-week line was. Stretched across the row
	 * it read as a second chart; at this size it is a mark beside the name, a
	 * scan down the rail still sees which rows lean which way, and the
	 * outline of an absent check (a 1px ring round a 3 × 1 hole) still parts
	 * from a filled neutral in both themes.
	 *
	 * Not animated on arrival. The band's meter arrives as a wave because the
	 * open name's answer is the one thing the reader is waiting for; twenty rows
	 * landing one after another down the rail would be motion in the corner of
	 * the eye for half a minute on a cold list. Keyed by index, so a refresh
	 * updates each cell in place and a flipped verdict crosses over in colour,
	 * as a band cell does.
	 */
	/*
	 * Loading, as the band loads: the eleven cells blink in greys, each on its
	 * own period and offset (`Skeleton` `variant="scan"`) — but only on the
	 * row actually being read. The rail asks one row at a time
	 * (`state/signalReads.svelte.ts`), so on a cold list most pending rows are
	 * queued, and blinking them all would be a block of identical flicker
	 * down the rail for as long as the list takes to fill. Queued rows hold
	 * the same cells still, in the blink's resting grey, so the one blinking
	 * row moves down the list as the rows answer: it says which row is being read and
	 * that the rest are coming. Same cells either way, so a row that takes its
	 * turn changes tone and nothing else.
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
			<span class="slot">
				<Skeleton
					width="100%"
					height="100%"
					radius="0"
					variant={reading ? 'scan' : 'still'}
					step={i}
				/>
			</span>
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
	/* The glyph's geometry, in one place: eleven cells and ten gaps. */
	.meter {
		--cell-w: 5px;
		--cell-h: 3px;
		--cell-gap: 2px;
		display: flex;
		gap: var(--cell-gap);
		width: calc(var(--cell-w) * 11 + var(--cell-gap) * 10);
		height: var(--cell-h);
		margin-top: 5px;
	}

	.cell,
	.slot {
		flex: none;
		display: block;
		width: var(--cell-w);
		height: var(--cell-h);
	}

	.cell {
		background: var(--verdict-neutral);
		transition:
			background-color var(--dur-view) var(--ease),
			box-shadow var(--dur-view) var(--ease);
	}

	.cell[data-verdict='BULLISH'] {
		background: var(--verdict-bull);
	}

	.cell[data-verdict='BEARISH'] {
		background: var(--verdict-bear);
	}

	.cell[data-verdict='ABSENT'] {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--verdict-absent);
	}

	@media (prefers-reduced-motion: reduce) {
		.cell {
			transition: none;
		}
	}
</style>
