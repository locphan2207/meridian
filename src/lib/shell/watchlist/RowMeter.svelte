<script lang="ts">
	import { MINI, cellBox, meterWidth } from '$lib/domain/meterCell';
	import { CHECK_COUNT, tallyOf, type MeterRead } from '$lib/domain/signalRead';
	import MiniMeter from '$lib/ui/MiniMeter.svelte';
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
	 * is the strong one), on the band's meridian at the rail's size (#196):
	 * a bullish check above the middle, a bearish one below, a neutral on it
	 * and an outline where a check has no input — never a neutral, since
	 * absence is not a reading. The geometry is `MiniMeter`'s, which is
	 * `domain/meterCell.ts`'s, the table the band draws from. No labels: the
	 * row is a scan, the title and the accessible name carry the tally, and the
	 * names are one click away on the band.
	 *
	 * Fixed cells rather than the row's width: 86×11, 6px cells 2px apart,
	 * left-aligned where the 52-week line was. Stretched across the row it read
	 * as a second chart; at this size it is a mark beside the name, and a scan
	 * down the rail sees which rows lean which way by where the cells sit, not
	 * only by their hue. It was 5×3 cells in one row, 75×3, until the meter
	 * became a meridian; the row is 6px taller for it.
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
	 * own period and offset (`Skeleton` `variant="scan"`), each a 6×3 bar on
	 * the middle, where a neutral or a hollow cell will sit, so no blink is
	 * above or below the line and none implies a direction — but only on the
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
	/* The loading bar's box: the hollow cell's height across the whole cell, on the middle. */
	const wait = cellBox('hollow', MINI);
	const width = meterWidth(MINI, CHECK_COUNT) ?? 0;
	const box = `width: ${width}px; height: ${MINI.height}px; gap: ${MINI.gap}px; --cell-w: ${MINI.cell}px`;
</script>

{#if read}
	<span class="meter" style={box} role="img" aria-label={tally} title={tally}>
		<MiniMeter meter={read.meter} tone="soft" />
	</span>
{:else if pending}
	<span
		class="meter waiting"
		style={box}
		aria-hidden="true"
		style:--wait-top="{wait.top}px"
		style:--wait-h="{wait.height}px"
	>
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
{:else if failure}
	<!-- The read failed: draw a quiet dashed meridian rule rather than blank
	     space (which hides the fault) or eleven hollow outlines (which would
	     claim every check was asked and had no input). Muted ink only — a
	     single row's failed read is not an alarm. -->
	<span
		class="meter unavailable"
		style={box}
		role="img"
		aria-label="{symbol} signals unavailable"
		title="{symbol} signals unavailable · {failure}"
	>
		<svg
			class="fault-rule"
			{width}
			height={MINI.height}
			viewBox="0 0 {width} {MINI.height}"
			aria-hidden="true"
		>
			<line x1="0" y1={MINI.height / 2} x2={width} y2={MINI.height / 2} />
		</svg>
	</span>
{:else}
	<!-- Idle / unasked: keep the 86×11 spacer so the row keeps its height. -->
	<span class="meter" style={box}></span>
{/if}

<style>
	/* The glyph's box: `MINI` from `domain/meterCell.ts`, 86×11, whichever
	   branch draws into it, so a row keeps its height as its read lands. */
	/* No margin of its own: the row sets the 7px between symbol and glyph. */
	.meter {
		display: flex;
	}

	.slot {
		flex: none;
		display: block;
		width: var(--cell-w);
		height: var(--wait-h);
		margin-top: var(--wait-top);
	}

	.fault-rule {
		display: block;
		flex: none;
	}

	.fault-rule line {
		stroke: var(--ink-mark-faint);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}
</style>
