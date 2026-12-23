<script lang="ts">
	import NoteIcon from 'phosphor-svelte/lib/Note';
	import { BAR_RANGES } from '$lib/data/api';
	import { terminal } from '$lib/state/terminal.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import type { BarReadout, RangeSummary } from '$lib/domain/chart';
	import type { MeanId } from '$lib/domain/chartOverlays';
	import { NONE } from '$lib/domain/format';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		/**
		 * What the range did (`rangeSummary`): absent while its bars are in
		 * flight. The page computes it from the bars the chart draws.
		 */
		summary: RangeSummary | undefined;
		/** The bar under the chart's pointer, which replaces the summary while there is one. */
		hover?: BarReadout;
		/**
		 * The bars behind the readout have not come back yet.
		 *
		 * `summary` alone cannot say this: it is `undefined` both while the bars
		 * are in flight and once their read has failed, and those want opposite
		 * marks — a skeleton for a question still on the wire, a dash for one
		 * that was answered with nothing.
		 */
		pending?: boolean;
		/**
		 * The two mean overlays' current values (`meanChip`): the 20-day and
		 * 200-day means the trend checks read, formatted as the board row
		 * formats them, an em dash where the history is too short for one.
		 */
		means: { mean20: string; mean200: string };
		/** The checks' daily bars have not come back yet: the chips' figures are skeletons. */
		meansPending?: boolean;
		/** Whether the range draws overlays — the daily ranges, `1M` to `5Y`. */
		overlays: boolean;
		/**
		 * Whether the toggles are offered at all: not under the TradingView
		 * embed, which draws its own chart and none of Meridian's overlays.
		 */
		offerMeans?: boolean;
		/**
		 * How many notes the reader has on this name, for the Notes chip that
		 * shows and hides the chart's pins (#319). Absent hides the chip:
		 * signed out, not loaded, failed, or no notes at all.
		 */
		notes?: number;
	}

	let {
		summary,
		hover,
		pending = false,
		means,
		meansPending = false,
		overlays,
		offerMeans = true,
		notes
	}: Props = $props();

	/*
	 * The two overlay toggles (#205). Each is a view choice held on `terminal`
	 * and written back with the range (`session.svelte.ts`), and each shows the
	 * figure its line ends on, so a reader sees the number before deciding to
	 * draw it. On `1D` and `5D` there is nothing to draw them on: they stay in
	 * place, so the row does not reflow under the chips, and are disabled with
	 * the reason as their title.
	 */
	const TOGGLES: { id: MeanId; label: string }[] = [
		{ id: 'mean20', label: '20-day mean' },
		{ id: 'mean200', label: '200-day mean' }
	];

	const isOn = (id: MeanId) => (id === 'mean20' ? terminal.showMean20 : terminal.showMean200);

	function toggle(id: MeanId) {
		if (id === 'mean20') terminal.showMean20 = !terminal.showMean20;
		else terminal.showMean200 = !terminal.showMean200;
	}

	// The range chips used to come from `domain/series.ts`, which generated the
	// bars as well as naming the ranges. The generator is gone; the range list is
	// part of the wire contract now, because the server has to answer for each.
	const RANGES = BAR_RANGES;

	const NO_SUMMARY: RangeSummary = { since: 'Since', pct: NONE, abs: NONE, high: NONE, low: NONE };

	// The design's drawing-tool row and indicator chips lived here while the
	// chart was hand-rolled SVG and neither could do anything. They were removed
	// when TradingView took the chart, and stay removed now Meridian draws it
	// again: a row of dead controls would promise more. What's left is the
	// range, the two mean toggles (which draw the checks' own means, #205),
	// and the readout: what the
	// range did, or the bar under the pointer. It used to be the last bar's
	// open, high, low and close, which on the session's bar repeated the quote
	// header one row up.
</script>

{#snippet notesChip(count: number)}
	<!-- The pins are the reader's own, on every range: never disabled. -->
	<button
		type="button"
		class="mean notes target"
		class:on={terminal.showNotes}
		aria-pressed={terminal.showNotes}
		aria-label="Notes {count}"
		title="{terminal.showNotes ? 'Hide' : 'Show'} your notes on the chart"
		onclick={() => (terminal.showNotes = !terminal.showNotes)}
	>
		<NoteIcon size="14" aria-hidden="true" />
		<span class="notes-word">Notes</span>
		<span class="mean-value">{count}</span>
	</button>
{/snippet}

<div class="toolbar">
	<div class="segmented">
		{#each RANGES as range (range)}
			<button
				class="segment target"
				class:active={terminal.range === range}
				onclick={() => (terminal.range = range)}
			>
				{range}
			</button>
		{/each}
	</div>

	{#if offerMeans}
	<div class="means" role="group" aria-label="Chart overlays">
		{#each TOGGLES as t (t.id)}
			{@const on = isOn(t.id)}
			<button
				type="button"
				class="mean target"
				class:on
				aria-pressed={on}
				disabled={!overlays}
				title={overlays ? undefined : 'Drawn on the daily ranges, 1M to 5Y'}
				onclick={() => toggle(t.id)}
			>
				{#if on}
					<svg class="swatch" width="14" height="2" aria-hidden="true">
						<line x1="0" y1="1" x2="14" y2="1" class="mean-line" data-mean={t.id} />
					</svg>
				{/if}
				{t.label}
				{#if meansPending}
					<Skeleton width="40px" height="9px" />
				{:else}
					<span class="mean-value">{means[t.id]}</span>
				{/if}
			</button>
		{/each}
		{#if notes && !viewport.compact}{@render notesChip(notes)}{/if}
	</div>
	{/if}

	<div class="spacer"></div>

	<div class="readout">
		{#if hover}
			<span class="label">{hover.date}</span>
			<span class="group">
				<span><span class="label">O</span> {hover.o}</span>
				<span><span class="label">H</span> {hover.h}</span>
				<span><span class="label">L</span> {hover.l}</span>
				<span><span class="label">C</span> {hover.c}</span>
			</span>
		{:else if pending}
			<!-- The labels that are known stay; only the figures are withheld. -->
			<span class="loading">
				<span class="label">Since</span>
				<Skeleton width="40px" height="9px" />
				<Skeleton width="44px" height="9px" />
			</span>
			<span class="group">
				<span class="loading"><span class="label">High</span> <Skeleton width="40px" height="9px" /></span>
				<span class="loading"><span class="label">Low</span> <Skeleton width="40px" height="9px" /></span>
			</span>
		{:else}
			<!-- Settled with no summary — the read failed: a dash per figure. -->
			{@const shown = summary ?? NO_SUMMARY}
			<span>
				<span class="label">{shown.since}</span>
				<span data-dir={shown.dir}>{shown.pct}</span>
				{shown.abs}
			</span>
			<span class="group">
				<span><span class="label">High</span> {shown.high}</span>
				<span><span class="label">Low</span> {shown.low}</span>
			</span>
		{/if}
		{#if notes && viewport.compact}{@render notesChip(notes)}{/if}
	</div>
</div>

<style>
	/* Wraps at every width: the overlay toggles take a line of their own
	   before anything is pushed sideways. */
	.toolbar {
		flex: none;
		min-height: 32px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 14px;
		padding: 0 14px;
	}

	.segmented {
		display: flex;
		gap: 1px;
		padding: 2px;
		background: var(--raised);
		border-radius: var(--r-control);
	}

	.segment {
		font-family: var(--font-num);
		font-size: var(--text-small);
		padding: 3px 8px;
		border-radius: 6px;
		color: var(--ink-tertiary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.segment:hover:not(.active) {
		color: var(--ink-body);
	}

	/* A surface step in ink (#446 A2): the range is a choice among six,
	   not the selection, so it does not take the accent. */
	.segment.active {
		background: var(--surface-active);
		color: var(--ink-body);
	}

	/* The overlay toggles: an outlined chip when on, a quiet word when off —
	   the board's two states. Never the accent: they draw ink, not a range. */
	.means {
		display: flex;
		gap: 8px;
	}

	.mean {
		display: inline-flex;
		align-items: center;
		/* 7px, off the 4px scale on purpose: at 8 the two toggles are 2px
		   past the right edge at 360 (#446). */
		gap: 7px;
		height: 28px;
		padding: 0 10px;
		border-radius: var(--r-chip);
		font-size: var(--text-small);
		color: var(--ink-label);
		white-space: nowrap;
		transition: color var(--dur-hover) var(--ease);
	}

	.mean:hover:not(.on):not(:disabled) {
		color: var(--ink-body);
	}

	.mean.on {
		color: var(--ink-body);
		box-shadow: inset 0 0 0 1px var(--ink-line);
	}

	.mean:disabled {
		cursor: default;
	}

	/* The Notes chip's word, where the row has room for it beside the two
	   means and the readout; narrower, the icon and the count say it. */
	@media (max-width: 1439px) {
		.notes-word {
			display: none;
		}
	}

	.mean-value {
		font-family: var(--font-num);
	}

	.mean.on .mean-value {
		color: var(--ink-secondary);
	}

	/* The line's own dash (`.mean-line` in `global.css`, which the chart
	   draws with too), so the chip says which dashed line is which. */
	.swatch {
		flex: none;
	}

	.spacer {
		flex: 1;
	}

	/* The figures in the readout ink, their labels a step quieter; only the
	   move takes a direction's colour. Wraps between figures rather than
	   inside one, so a narrow column moves High and Low to a second line before
	   anything is pushed sideways. */
	.readout {
		font-family: var(--font-num);
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		align-items: baseline;
		gap: 2px 14px;
		min-width: 0;
		font-size: var(--text-small);
		color: var(--ink-secondary);
	}

	.readout > span,
	.group > span {
		white-space: nowrap;
	}

	/* High with Low, and O through C, wrap as one: a phone always has the
	   same two lines, so changing range never moves the chart below. */
	.group {
		display: flex;
		gap: 14px;
	}

	/* The readout's words ("Since", "High", the date) stay in the UI's face;
	   only its figures are the measure's (#198). */
	.label {
		font-family: var(--font-ui);
		color: var(--ink-tertiary);
	}

	/* Keeps the placeholder inline with its label and on the same baseline the
	   digits use, so the row doesn't change height when the bars land. */
	.loading {
		display: flex;
		align-items: center;
		gap: 4px;
	}

	[data-dir='up'] {
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
	}

	/*
	 * Touch: each chip is 44 wide and takes a 44px press (`.target`), and the
	 * bar is at least that tall, plus its rule, so the press stays inside it
	 * (#189). The chips were 36×23 at 390. The drawn chip keeps its height.
	 */
	@media (max-width: 1023px) {
		.toolbar {
			min-height: calc(var(--target) + 1px);
		}

		.segment {
			min-width: var(--target);
		}
	}

	/* Below 768 the readout takes the lines under the chips, flush left: the
	   move on one, High and Low (or O to C) on the next. */
	@media (max-width: 767px) {
		.toolbar {
			flex-wrap: wrap;
			row-gap: 4px;
			padding: 0 var(--phone-gutter);
		}

		/* Seven buttons across the full width, each 44px tall (#209): drawn
		   at the size they are pressed at, so the track needs no `.target`
		   overhang and the toggles under it no longer share a press with it.
		   One beat under Signal Read's card. */
		.segmented {
			flex-basis: 100%;
			margin-top: var(--phone-gap);
		}

		.segment {
			flex: 1;
			min-width: 0;
			height: var(--target);
			padding: 0;
		}

		.spacer {
			display: none;
		}

		/* The toggles take the line under the chips. Each takes its 44px
		   press reaching down from its top, over the readout's text, so it
		   does not meet the chips above. */
		.means {
			margin-top: 2px;
		}

		/* A chip's word one beat inside its outline, as the card's text is:
		   at 10px the two toggles were 347px, past the right edge at 360
		   once the row starts on the gutter. One line still, so each keeps
		   the 44px press reaching down from its top. */
		.mean {
			padding: 0 var(--phone-gap);
		}

		.mean.target::after {
			top: 0;
			transform: translateX(-50%);
		}

		/* The Notes chip has no room beside the two means at 390: it is drawn
		   at the right of the readout's lines instead (#319). Placed by the
		   grid, not positioned, so the readout stays unpositioned and the
		   mean toggles' presses, which reach down over it, still paint
		   above it. */
		.readout:has(> .notes) {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			justify-items: start;
		}

		.readout > :not(.notes) {
			grid-column: 1;
		}

		.readout > .notes {
			grid-column: 2;
			grid-row: 1 / span 2;
			align-self: start;
		}

		.readout {
			flex-basis: 100%;
			flex-direction: column;
			align-items: flex-start;
			/* The chart's own 6px of top padding is the rest of the room. */
			padding-bottom: 2px;
		}
	}
</style>
