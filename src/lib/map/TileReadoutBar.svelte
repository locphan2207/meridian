<script lang="ts">
	import type {
		DockedTileReadout,
		MapBreadthSummary,
		SectorBreadthItem
	} from '$lib/domain/mapBreadth';
	import { cap, num, pctOr } from '$lib/domain/format';

	interface Props {
		/** Currently hovered or keyboard-focused tile, or undefined at rest. */
		readout?: DockedTileReadout;
		/** Active sector focus, when the reader has pinned one from the breadth ribbon. */
		focusedSector?: SectorBreadthItem;
		/** Market-wide breadth summary for the calm resting readout. */
		breadth: MapBreadthSummary;
		/** True on phone viewports, adjusting resting copy from hover to tap. */
		compact?: boolean;
	}

	let { readout, focusedSector, breadth, compact = false }: Props = $props();
</script>

<!--
	Docked tile readout bar (#494): fixed-height header bar inside the map pane
	that displays the hovered or keyboard-focused tile's symbol, Nasdaq industry
	(or company name fallback), sector, day move, index weight, and market cap
	without covering neighbouring tiles or shifting layout by a pixel.
-->
<div class="readout" data-state={readout ? 'tile' : focusedSector ? 'sector' : 'rest'} aria-label="Tile readout">
	{#if readout}
		<div class="identity">
			<span class="sym">{readout.symbol}</span>
			<span class="dot" aria-hidden="true">·</span>
			<span
				class="industry"
				title={readout.hasNasdaqIndustry
					? `${readout.company} · ${readout.industryLabel} (Nasdaq)`
					: readout.company}
			>
				{readout.industryLabel}
			</span>
			<span class="dot" aria-hidden="true">·</span>
			<span class="sector">{readout.sector}</span>
		</div>

		<div class="metrics">
			<span class="move" data-tone={readout.tone}>{pctOr(readout.pct)}</span>
			<span class="metric">
				<span class="k">Wt</span>
				<span class="v">{num(readout.weight, 2)}%</span>
			</span>
			<span class="metric">
				<span class="k">Cap</span>
				<span class="v">{cap(readout.marketCap)}</span>
			</span>
		</div>
	{:else if focusedSector}
		<div class="identity">
			<span class="sym sector-tag">{focusedSector.fund}</span>
			<span class="dot" aria-hidden="true">·</span>
			<span class="industry">{focusedSector.name}</span>
			{#if focusedSector.priced > 0 || !compact}
				<span class="dot hint-sep" aria-hidden="true">·</span>
				<span class="sector hint">
					{#if focusedSector.priced > 0}
						{focusedSector.advancing.toLocaleString('en-US')} up / {focusedSector.declining.toLocaleString('en-US')} down{#if !compact}{' · Esc to clear'}{/if}
					{:else}
						Esc to clear
					{/if}
				</span>
			{/if}
		</div>

		<div class="metrics">
			<span class="move" data-tone={focusedSector.tone}>{pctOr(focusedSector.pct)}</span>
			<span class="metric">
				<span class="k">Wt</span>
				<span class="v">{num(focusedSector.weight, 1)}%</span>
			</span>
			<span class="metric">
				<span class="k">Names</span>
				<span class="v">{focusedSector.count.toLocaleString('en-US')}</span>
			</span>
		</div>
	{:else}
		<div class="identity">
			<span class="prompt">
				{compact ? 'Tap a tile to open · pick a sector above to isolate' : 'Hover or focus a tile to inspect'}
			</span>
		</div>

		<div class="metrics rest-metrics">
			{#if breadth.leader}
				<span class="metric">
					<span class="k">Lead</span>
					<span class="v lead-fund">{breadth.leader.fund}</span>
					<span class="move" data-tone={breadth.leader.tone}>{pctOr(breadth.leader.pct)}</span>
				</span>
			{/if}
			{#if breadth.laggard}
				<span class="metric">
					<span class="k">Lag</span>
					<span class="v lead-fund">{breadth.laggard.fund}</span>
					<span class="move" data-tone={breadth.laggard.tone}>{pctOr(breadth.laggard.pct)}</span>
				</span>
			{/if}
		</div>
	{/if}
</div>

<style>
	/* Fixed height on desktop/tablet guarantees zero layout shift as the pointer
	   sweeps across tiles with short or long Nasdaq industry descriptions. */
	.readout {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		height: calc(34px * var(--type-scale) + var(--type-lift));
		padding: 0 16px;
		border-bottom: 1px solid var(--seam);
		background: var(--panel);
		min-width: 0;
		overflow: hidden;
		font-size: var(--text-small);
	}

	.identity {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: baseline;
		gap: 6px;
		white-space: nowrap;
		overflow: hidden;
	}

	.sym {
		flex: none;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
		letter-spacing: -0.01em;
	}

	.sector-tag {
		color: var(--accent-text);
	}

	.industry {
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--ink-secondary);
	}

	.sector {
		flex: 0 2 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--ink-label);
	}

	.dot {
		flex: none;
		color: var(--ink-label);
	}

	.prompt {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--ink-label);
	}

	.metrics {
		flex: none;
		display: flex;
		align-items: baseline;
		gap: 14px;
		white-space: nowrap;
		font-family: var(--font-num);
	}

	.metric {
		display: inline-flex;
		align-items: baseline;
		gap: 5px;
	}

	.k {
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.v {
		color: var(--ink-value);
	}

	.lead-fund {
		font-family: var(--font-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.move {
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.move[data-tone='up'] {
		color: var(--up-text);
	}

	.move[data-tone='down'] {
		color: var(--down-text);
	}

	/* On a phone: compact fixed 2-row readout so symbol + numbers sit on row 1
	   and industry/sector sit on row 2 without shifting the treemap below. */
	@media (max-width: 767px) {
		.readout {
			flex-direction: column;
			align-items: stretch;
			justify-content: center;
			gap: 3px;
			height: 54px;
			padding: 6px 16px;
		}

		.metrics {
			gap: 12px;
		}

		.hint-sep,
		.hint {
			display: none;
		}
	}
</style>
