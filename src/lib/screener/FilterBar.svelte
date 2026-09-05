<script lang="ts">
	import Chip from '$lib/ui/Chip.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import type { MoveFilter, SignalFilter, SizeFilter } from '$lib/domain/screenerQuery';

	const MOVES: [MoveFilter, string][] = [
		['All', 'Any move'],
		['Up', 'Green'],
		['Down', 'Red'],
		['Big', 'Movers ≥1.5%']
	];

	const SIZES: [SizeFilter, string][] = [
		['All', 'Any size'],
		['Mega', 'Mega ≥500B'],
		['Large', 'Large 120–500B'],
		['Mid', 'Mid <120B']
	];

	const SIGNALS: [SignalFilter, string][] = [
		['All', 'Any signal'],
		['Bullish', 'Bullish'],
		['Bearish', 'Bearish'],
		['Neutral', 'Neutral']
	];
</script>

<div class="filters">
	<div class="row" data-sideways>
		<span class="group-label">Sector</span>
		<div class="chips wrap">
			<!--
				No hard-coded "All" chip here: `sectorsOf` already prepends it and
				sorts it first, so one was rendered next to the other and the row
				opened with two identical chips, the second of which was the live
				one. The other three groups below are literal lists in this file
				because their options are fixed; the sectors are whatever the
				universe actually contains.
			-->
			{#each screener.sectors as sector (sector)}
				<Chip
					label={sector}
					active={screener.sector === sector}
					onclick={() => (screener.sector = sector)}
				/>
			{/each}
		</div>
	</div>

	<div class="row" data-sideways>
		<span class="group-label">Today</span>

		<div class="chips">
			{#each MOVES as [value, label] (value)}
				<Chip {label} active={screener.move === value} onclick={() => (screener.move = value)} />
			{/each}
		</div>

		<span class="divider"></span>

		<div class="chips">
			{#each SIZES as [value, label] (value)}
				<Chip {label} active={screener.size === value} onclick={() => (screener.size = value)} />
			{/each}
		</div>

		<span class="divider"></span>

		<div class="chips">
			{#each SIGNALS as [value, label] (value)}
				<Chip {label} active={screener.signal === value} onclick={() => (screener.signal = value)} />
			{/each}
		</div>
	</div>
</div>

<style>
	.filters {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 7px;
		padding: 11px 16px 12px;
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	.row {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.group-label {
		font-size: var(--text-micro);
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--ink-caption-dim);
		width: 56px;
		flex: none;
	}

	.chips {
		display: flex;
		gap: 5px;
	}

	.wrap {
		flex-wrap: wrap;
	}

	.divider {
		width: 1px;
		height: 16px;
		background: var(--ink-rule);
		display: block;
		margin: 0 4px;
	}

	/*
	 * Below 1280 each group scrolls sideways instead of wrapping or spilling.
	 *
	 * Two different failures, one fix. The sector row wraps, so thirteen chips
	 * became three lines on a phone and the four groups took a third of the view
	 * before a single result showed. The move/size/signal row does *not* wrap —
	 * eleven chips and two dividers on one line — so from about 1280 down it
	 * simply ran past the right edge with nothing to scroll. A row that scrolls
	 * costs one line and keeps every filter one tap away. The scrollbar is
	 * hidden the way the drawer's tab bar hides its own: the chips are the
	 * affordance.
	 */
	@media (max-width: 1279px) {
		.row {
			overflow-x: auto;
			scrollbar-width: none;
		}

		.row::-webkit-scrollbar {
			display: none;
		}

		.chips {
			flex: none;
		}

		.chips.wrap {
			flex-wrap: nowrap;
		}
	}

	@media (max-width: 767px) {
		.filters {
			padding: 9px 0 10px;
			gap: 6px;
		}

		.row {
			padding: 0 12px;
		}

		.group-label {
			width: 44px;
		}
	}
</style>
