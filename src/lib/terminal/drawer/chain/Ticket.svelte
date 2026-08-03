<script lang="ts">
	import X from 'phosphor-svelte/lib/X';
	import { legLabel, priceTicket, type ChainData } from '$lib/domain/options';
	import { num } from '$lib/domain/format';
	import { ticket } from '$lib/state/ticket.svelte';

	let { data }: { data: ChainData } = $props();

	const pricing = $derived(priceTicket(ticket.legs));
</script>

<div class="ticket">
	{#if pricing.hasLegs}
		<div class="legs">
			{#each ticket.legs as leg (`${leg.t}${leg.side}${leg.K}`)}
				<button
					class="leg"
					class:buy={leg.side === 'B'}
					onclick={() => ticket.remove(leg)}
					aria-label="Remove {legLabel(leg, data.step)}"
				>
					<span>{legLabel(leg, data.step)}</span>
					<span class="leg-price">{num(leg.price)}</span>
					<X size={10} />
				</button>
			{/each}
		</div>

		<div class="spacer"></div>

		<div class="metrics">
			<div class="metric">
				<span class="k">{pricing.netLabel}</span>
				<span class="v">{pricing.net}</span>
			</div>
			<div class="metric">
				<span class="k">Max gain</span>
				<span class="v up">{pricing.maxGain}</span>
			</div>
			<div class="metric">
				<span class="k">Max loss</span>
				<span class="v down">{pricing.maxLoss}</span>
			</div>
			<div class="metric">
				<span class="k">Breakeven</span>
				<span class="v">{pricing.breakeven}</span>
			</div>
		</div>

		<button class="ghost" onclick={() => ticket.clear()}>Clear</button>
		<button class="primary">Review order</button>
	{:else}
		<span class="empty">
			Click an ask to buy a leg, a bid to sell one — up to four. The ticket prices the position
			as you build it.
		</span>
	{/if}
</div>

<style>
	.ticket {
		flex: none;
		min-height: 52px;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 0 14px;
		background: var(--raised);
		border-top: 1px solid var(--ink-rule-soft);
	}

	.empty {
		font-size: var(--text-row);
		color: var(--ink-caption-dim);
	}

	.legs {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}

	.leg {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 3px 9px;
		border-radius: var(--r-chip);
		font-size: var(--text-row);
		background: oklch(0.65 0.2 25 / 0.18);
		color: var(--ink-body);
	}

	.leg.buy {
		background: rgb(var(--accent-rgb) / 0.16);
		color: var(--accent-text);
	}

	.leg-price {
		opacity: 0.75;
	}

	.spacer {
		flex: 1;
	}

	.metrics {
		display: flex;
		gap: 18px;
	}

	.metric {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.k {
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.4);
		white-space: nowrap;
	}

	.v {
		font-size: var(--text-ui);
		font-weight: 500;
		white-space: nowrap;
	}

	.up {
		color: var(--up);
	}

	.down {
		color: var(--down);
	}

	.ghost {
		font-size: 11.5px;
		padding: 5px 11px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-border-soft);
		color: var(--ink-value);
		flex: none;
		transition: background var(--dur-hover) var(--ease);
	}

	.ghost:hover {
		background: rgb(var(--ink) / 0.11);
	}

	.primary {
		font-size: 12px;
		font-weight: 600;
		padding: 6px 14px;
		border-radius: var(--r-control);
		background: var(--accent);
		color: var(--desk);
		flex: none;
		white-space: nowrap;
		transition: background var(--dur-hover) var(--ease);
	}

	.primary:hover {
		background: var(--accent-text);
	}
</style>
