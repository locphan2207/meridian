<script lang="ts">
	import type { MapBreadthSummary, SectorBreadthItem } from '$lib/domain/mapBreadth';
	import { NONE, pct, pctOr } from '$lib/domain/format';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		breadth: MapBreadthSummary;
		sectors: SectorBreadthItem[];
		/** Currently focused GICS sector name, or undefined when all sectors are shown equally. */
		focusedSector?: string;
		/** True while the initial overview request is still in flight (shows skeletons, never dashes). */
		pending?: boolean;
		/** Called when the reader clicks a sector ETF pill or the All reset pill (`undefined`). */
		onfocussector: (sector: string | undefined) => void;
	}

	let { breadth, sectors, focusedSector, pending = false, onfocussector }: Props = $props();

	const hasBreadth = $derived(
		breadth.advancing !== undefined && breadth.declining !== undefined
	);

	const breadthTitle = $derived.by(() => {
		if (!hasBreadth) return 'Market breadth unavailable';
		const parts = [
			`${breadth.advancing!.toLocaleString('en-US')} advancing`,
			`${breadth.declining!.toLocaleString('en-US')} declining`
		];
		if (breadth.unchanged) parts.push(`${breadth.unchanged.toLocaleString('en-US')} unchanged`);
		if (breadth.unpriced) parts.push(`${breadth.unpriced.toLocaleString('en-US')} without a move`);
		return parts.join(' · ');
	});
</script>

<!--
	Pinned sector-breadth ribbon (#494): index advance/decline counts beside the
	eleven Select Sector SPDR ETFs, flush on the view's 1px `--seam` grid.

	Sector pills are driven strictly from `overview.sectors` in index-weight order
	so no ETF list is duplicated in client code and pills never jump across polls
	or replay frames. Pressing a pill focuses that sector on `MarketMap`; pressing
	it again, pressing All, or pressing Escape restores the full tape.
-->
<div class="ribbon" role="region" aria-label="Market breadth and sector ETFs">
	<div class="breadth" title={breadthTitle}>
		<span class="label">Breadth</span>
		{#if pending}
			<Skeleton width="92px" height="14px" />
		{:else if hasBreadth}
			<span
				class="counts"
				aria-label="Market breadth: {breadth.advancing!.toLocaleString('en-US')} advancing, {breadth.declining!.toLocaleString('en-US')} declining"
			>
				<span class="adv" data-tone="up">{breadth.advancing!.toLocaleString('en-US')}</span>
				<span class="slash" aria-hidden="true">/</span>
				<span class="dec" data-tone="down">{breadth.declining!.toLocaleString('en-US')}</span>
			</span>
			{#if breadth.unchanged}
				<span class="flat" title="{breadth.unchanged.toLocaleString('en-US')} unchanged"
					>{breadth.unchanged.toLocaleString('en-US')} flat</span
				>
			{/if}
			{#if breadth.advanceShare !== undefined}
				<span class="meter" aria-hidden="true">
					<span class="meter-up" style:width="{breadth.advanceShare}%"></span>
				</span>
			{/if}
		{:else}
			<span class="absent" aria-label="Market breadth unavailable">{NONE}</span>
		{/if}
	</div>

	<div class="divider" aria-hidden="true"></div>

	{#if pending}
		<div class="sectors skeleton-row" aria-hidden="true">
			{#each Array(8) as _, i (i)}
				<Skeleton width="72px" height="24px" />
			{/each}
		</div>
	{:else if sectors.length}
		<!-- Sideways scroll container on narrow widths: opted in via `data-sideways`
		     so every ETF stays reachable with zero page overflow or clipping. -->
		<div class="sectors" role="group" aria-label="Focus sector on map" data-sideways>
			<button
				type="button"
				class="pill all-pill"
				class:active={!focusedSector}
				aria-pressed={!focusedSector}
				onclick={() => onfocussector(undefined)}
			>
				<span class="fund">All</span>
			</button>

			{#each sectors as sector (sector.name)}
				{@const active = focusedSector === sector.name}
				<button
					type="button"
					class="pill sector-pill"
					class:active
					aria-pressed={active}
					data-sector={sector.name}
					data-fund={sector.fund}
					title={sector.priced > 0
						? `${sector.name} (${sector.fund}) · ${sector.advancing} up / ${sector.declining} down · ${pctOr(sector.pct)}`
						: `${sector.name} (${sector.fund}) · ${pctOr(sector.pct)}`}
					aria-label="{sector.name} ({sector.fund}), {sector.pct === undefined
						? 'no move'
						: pct(sector.pct)}"
					onclick={() => onfocussector(sector.name)}
				>
					<span class="fund">{sector.fund}</span>
					<span class="move" data-tone={sector.tone}>{pctOr(sector.pct)}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.ribbon {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 5px 14px;
		min-width: 0;
		background: var(--panel-chrome);
	}

	.breadth {
		flex: none;
		display: flex;
		align-items: center;
		gap: 7px;
		white-space: nowrap;
	}

	.label {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.counts {
		display: inline-flex;
		align-items: baseline;
		gap: 3px;
		font-family: var(--font-num);
		font-size: var(--text-small);
		font-weight: 500;
	}

	.adv[data-tone='up'] {
		color: var(--up-text);
	}

	.dec[data-tone='down'] {
		color: var(--down-text);
	}

	.slash,
	.flat,
	.absent {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	/* Hairline advancing/declining split: visual context beside the exact counts. */
	.meter {
		display: inline-flex;
		width: 32px;
		height: 3px;
		border-radius: var(--r-round);
		background: var(--down);
		overflow: hidden;
	}

	.meter-up {
		height: 100%;
		background: var(--up);
	}

	.divider {
		flex: none;
		width: 1px;
		align-self: stretch;
		margin: 2px 0;
		background: var(--seam);
	}

	.sectors {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 4px;
		overflow-x: auto;
		scrollbar-width: none;
	}

	.sectors::-webkit-scrollbar {
		display: none;
	}

	.pill {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-width: var(--target);
		min-height: var(--target);
		padding: 0 5px;
		border-radius: var(--r-chip);
		border: 1px solid transparent;
		background: transparent;
		white-space: nowrap;
		font-size: var(--text-label);
		line-height: 1;
		transition:
			background var(--dur-hover) var(--ease),
			border-color var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.pill:hover:not(.active) {
		background: var(--surface-hover);
		border-color: var(--seam);
	}

	.pill.active {
		background: var(--accent-chip-active);
		border-color: var(--accent);
	}

	.fund {
		font-weight: 600;
		color: var(--ink-body);
	}

	.all-pill .fund {
		color: var(--ink-secondary);
	}

	.pill.active .fund {
		color: var(--accent-text);
	}

	.move {
		font-family: var(--font-num);
		color: var(--ink-secondary);
	}

	.move[data-tone='up'] {
		color: var(--up-text);
	}

	.move[data-tone='down'] {
		color: var(--down-text);
	}

	/* Below 1024px (`--target: 44px`): stack ticker over move inside the 44px
	   touch target so pills stay compact horizontally and clear 44×44 comfortably. */
	@media (max-width: 1023px) {
		.ribbon {
			padding: 6px 12px;
			gap: 8px;
		}

		.sectors {
			gap: 6px;
		}

		.sector-pill {
			flex-direction: column;
			gap: 2px;
			padding: 4px 9px;
			border-color: var(--seam);
			background: var(--panel);
		}

		.all-pill {
			padding: 0 12px;
			border-color: var(--seam);
			background: var(--panel);
		}
	}

	/* On a phone, give breadth its own compact row above the full-width
	   scrollable sector ETF strip so neither squeezes the other. */
	@media (max-width: 767px) {
		.ribbon {
			flex-direction: column;
			align-items: stretch;
			gap: 0;
			padding: 0;
			border-bottom: 1px solid var(--seam);
		}

		.breadth {
			padding: 7px 16px;
			border-bottom: 1px solid var(--seam);
		}

		.divider {
			display: none;
		}

		.sectors {
			padding: 6px 16px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.pill {
			transition: none;
		}
	}
</style>
