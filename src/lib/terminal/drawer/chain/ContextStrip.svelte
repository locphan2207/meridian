<script lang="ts">
	import type { ChainData } from '$lib/domain/options';
	import { terminal } from '$lib/state/terminal.svelte';

	let { data }: { data: ChainData } = $props();

	/*
	 * The chips are the chain's own expiries.
	 *
	 * They used to be six hard-coded labels — `Aug 07` through `Jan 15 '27` —
	 * frozen in the source, so they aged out of correctness the week after they
	 * were written and matched no real contract. Now the list arrives with the
	 * chain and the selection stores an ISO date, which is what re-requesting a
	 * different expiry needs.
	 */
	const expiries = $derived(data.expiries);
	const selected = $derived(terminal.expiry ?? data.expiry);
</script>

<div class="strip">
	<div class="expiries">
		{#each expiries as expiry (expiry.date)}
			<button
				class="expiry"
				class:active={selected === expiry.date}
				onclick={() => (terminal.expiry = expiry.date)}
			>
				<span class="label">{expiry.label}</span>
				<span class="dte">{expiry.dte}d</span>
			</button>
		{/each}
	</div>

	<div class="spacer"></div>

	<div class="stats">
		<div class="stat">
			<span class="k">Expected move</span>
			<span class="v">{data.em} · {data.emPct}</span>
			<span class="note">{data.emLo} – {data.emHi}</span>
		</div>
		<div class="stat">
			<span class="k">Implied vol</span>
			<span class="v">{data.iv}</span>
			<span class="note">at the money</span>
		</div>
		<div class="stat">
			<span class="k">Put / call OI</span>
			<span class="v">{data.pcr}</span>
			<span class="note">{Number(data.pcr) > 1 ? 'Put-heavy' : 'Call-skewed'}</span>
		</div>
		<div class="stat">
			<span class="k">Max pain</span>
			<span class="v">{data.maxPain}</span>
			<span class="note">{data.dte}d to expiry</span>
		</div>
	</div>
</div>

<style>
	.strip {
		flex: none;
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 8px 14px;
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	.expiries {
		display: flex;
		gap: 5px;
		flex-wrap: wrap;
	}

	.expiry {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1px;
		padding: 3px 9px;
		border-radius: var(--r-chip);
		border: 1px solid var(--ink-rule);
		color: var(--ink-tertiary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.expiry:hover:not(.active) {
		color: var(--ink-body);
	}

	.expiry.active {
		background: var(--accent-chip-active);
		color: var(--accent-text);
		border-color: transparent;
	}

	.label {
		font-size: 11px;
		white-space: nowrap;
	}

	.dte {
		font-size: 9px;
		opacity: 0.7;
	}

	.spacer {
		flex: 1;
	}

	.stats {
		display: flex;
		gap: 18px;
	}

	.stat {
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
		font-size: var(--text-row);
		color: var(--ink-body);
		white-space: nowrap;
	}

	.note {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
		white-space: nowrap;
	}
</style>
