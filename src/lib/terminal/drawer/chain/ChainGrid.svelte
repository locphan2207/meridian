<script lang="ts">
	import { NONE, num, numOr, volPct } from '$lib/domain/format';
	import { strikeLabel, type ChainData } from '$lib/domain/options';
	import { terminal } from '$lib/state/terminal.svelte';
	import { ticket } from '$lib/state/ticket.svelte';

	let { data, symbol }: { data: ChainData; symbol: string } = $props();

	const greeks = $derived(terminal.showGreeks);

	// Mirrored layout: calls run outward to the left of the strike column,
	// puts outward to the right. Greeks sit on the far outside when shown.
	const columns = $derived(
		[
			greeks ? 'repeat(5, 1fr)' : '',
			'repeat(4, 1fr)',
			'74px',
			'repeat(4, 1fr)',
			greeks ? 'repeat(5, 1fr)' : ''
		]
			.filter(Boolean)
			.join(' ')
	);

	const CALL_HEAD = ['IV', 'Vega', 'Theta', 'Gamma', 'Delta', 'Volume', 'Open int', 'Bid', 'Ask'];
	const PUT_HEAD = ['Bid', 'Ask', 'Open int', 'Volume', 'Delta', 'Gamma', 'Theta', 'Vega', 'IV'];

	const callHead = $derived(greeks ? CALL_HEAD : CALL_HEAD.slice(5));
	const putHead = $derived(greeks ? PUT_HEAD : PUT_HEAD.slice(0, 4));

	/** Open-interest bar, grown toward the strike column. */
	function oiBar(value: number, toward: 'left' | 'right') {
		// Real chains can have a whole expiry with no open interest at all, and a
		// zero denominator would render every bar full rather than empty.
		const p = data.maxOI ? ((value / data.maxOI) * 100).toFixed(1) : '0';
		return `linear-gradient(to ${toward}, rgb(var(--ink) / 0.10) ${p}%, transparent ${p}%)`;
	}

	/*
	 * A quote that is absent cannot be traded, so its button is disabled rather
	 * than showing a dash you can still click. Far strikes genuinely have no
	 * two-sided market; the simulated chain always had a price at every strike,
	 * so the grid never had to express this.
	 */
	const dash = (v: number | undefined) => (v === undefined ? NONE : num(v));
</script>

<div class="grid-wrap">
	<div class="head" style:grid-template-columns={columns}>
		{#each callHead as label, i (`c${i}`)}
			<span class="th right">{label}</span>
		{/each}
		<span class="th strike-head">Strike</span>
		{#each putHead as label, i (`p${i}`)}
			<span class="th left">{label}</span>
		{/each}
	</div>

	<div class="rows">
		{#each data.rows as row, i (row.K)}
			{@const atm = Math.abs(row.K - data.S) <= data.step / 2}
			{@const callITM = row.K < data.S}
			{@const putITM = row.K > data.S}

			<div class="row" class:atm style:grid-template-columns={columns}>
				{#if greeks}
					<span class="num right" class:dim={!callITM}>{volPct(row.civ)}</span>
					<span class="num right" class:dim={!callITM}>{numOr(row.cvega)}</span>
					<span class="num right" class:dim={!callITM}>{numOr(row.ctheta)}</span>
					<span class="num right" class:dim={!callITM}>{numOr(row.cgamma, 3)}</span>
					<span class="num right delta">{numOr(row.cdelta, 3)}</span>
				{/if}

				<span class="num right" class:dim={!callITM}>{row.cvol.toLocaleString('en-US')}</span>
				<span class="num right" class:dim={!callITM} style:background={oiBar(row.coi, 'left')}>
					{row.coi.toLocaleString('en-US')}
				</span>

				<button
					class="num right quote bid"
					class:picked={ticket.has('C', 'S', row.K)}
					aria-label="Sell {strikeLabel(row.K, data.step)} call at {dash(row.cbid)}"
					disabled={row.cbid === undefined}
					onclick={() => row.cbid !== undefined && ticket.toggle('C', 'S', row.K, row.cbid)}
				>
					{dash(row.cbid)}
				</button>
				<button
					class="num right quote ask"
					class:dim={!callITM}
					class:picked={ticket.has('C', 'B', row.K)}
					aria-label="Buy {strikeLabel(row.K, data.step)} call at {dash(row.cask)}"
					disabled={row.cask === undefined}
					onclick={() => row.cask !== undefined && ticket.toggle('C', 'B', row.K, row.cask)}
				>
					{dash(row.cask)}
				</button>

				<span class="strike" class:atm-strike={atm}>{strikeLabel(row.K, data.step)}</span>

				<button
					class="num left quote bid"
					class:picked={ticket.has('P', 'S', row.K)}
					aria-label="Sell {strikeLabel(row.K, data.step)} put at {dash(row.pbid)}"
					disabled={row.pbid === undefined}
					onclick={() => row.pbid !== undefined && ticket.toggle('P', 'S', row.K, row.pbid)}
				>
					{dash(row.pbid)}
				</button>
				<button
					class="num left quote ask"
					class:dim={!putITM}
					class:picked={ticket.has('P', 'B', row.K)}
					aria-label="Buy {strikeLabel(row.K, data.step)} put at {dash(row.pask)}"
					disabled={row.pask === undefined}
					onclick={() => row.pask !== undefined && ticket.toggle('P', 'B', row.K, row.pask)}
				>
					{dash(row.pask)}
				</button>

				<span class="num left" class:dim={!putITM} style:background={oiBar(row.poi, 'right')}>
					{row.poi.toLocaleString('en-US')}
				</span>
				<span class="num left" class:dim={!putITM}>{row.pvol.toLocaleString('en-US')}</span>

				{#if greeks}
					<!-- The put side is the put side. These four were previously the
					     call-side values scaled by 0.94, 0.98 and 1.03 — an invented
					     skew, which is one of the few things a chain is actually read
					     to discover. -->
					<span class="num left delta">{numOr(row.pdelta, 3)}</span>
					<span class="num left" class:dim={!putITM}>{numOr(row.pgamma, 3)}</span>
					<span class="num left" class:dim={!putITM}>{numOr(row.ptheta)}</span>
					<span class="num left" class:dim={!putITM}>{numOr(row.pvega)}</span>
					<span class="num left" class:dim={!putITM}>{volPct(row.piv)}</span>
				{/if}
			</div>

			<!-- Spot is a rule *between* the two strikes that straddle it, not on a row. -->
			{#if i === data.spotIndex}
				<div class="spot">
					<span class="spot-label">{symbol} {num(data.S)} · spot</span>
				</div>
			{/if}
		{/each}
	</div>
</div>

<style>
	.grid-wrap {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	.head {
		flex: none;
		display: grid;
		align-items: center;
		height: 22px;
		border-bottom: 1px solid var(--ink-rule);
	}

	.th {
		font-size: 9px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.4);
		padding: 0 6px;
	}

	.strike-head {
		font-size: 9px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.62);
		text-align: center;
	}

	.rows {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}

	.row {
		display: grid;
		align-items: center;
		height: 24px;
		border-bottom: 1px solid rgb(var(--ink) / 0.07);
	}

	.row.atm {
		background: rgb(var(--accent-rgb) / 0.06);
	}

	.num {
		font-size: 10.5px;
		padding: 0 6px;
		color: rgb(var(--ink) / 0.78);
		line-height: 24px;
	}

	.right {
		text-align: right;
	}

	.left {
		text-align: left;
	}

	/* Out-of-the-money cells step back so the ITM side reads first. */
	.dim {
		color: var(--ink-label);
	}

	.delta {
		color: #8ae6f2;
	}

	.quote {
		cursor: pointer;
		height: 100%;
		width: 100%;
		font-size: 10.5px;
		padding: 0 6px;
		transition: background var(--dur-hover) var(--ease);
	}

	.quote.bid {
		color: var(--up);
	}

	.quote:hover {
		background: rgb(var(--ink) / 0.06);
	}

	/* Buy legs take the accent, sell legs the down colour. */
	.quote.ask.picked {
		background: rgb(var(--accent-rgb) / 0.28);
		color: var(--ink-body);
	}

	.quote.bid.picked {
		background: oklch(0.65 0.2 25 / 0.22);
	}

	.strike {
		font-size: 12px;
		font-weight: 600;
		text-align: center;
	}

	.atm-strike {
		color: var(--accent-text);
	}

	.spot {
		display: flex;
		align-items: center;
		height: 22px;
		padding: 0 8px;
		background: linear-gradient(
			90deg,
			rgb(var(--accent-rgb) / 0.16),
			rgb(var(--accent-rgb) / 0.02)
		);
		border-top: 1px dashed var(--accent);
		border-bottom: 1px dashed var(--accent);
	}

	.spot-label {
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--accent-text);
	}

	/* The chain is the one table that can't usefully shrink — below 768 it
	   scrolls horizontally inside its own pane rather than crushing columns. */
	@media (max-width: 1279px) {
		.grid-wrap {
			overflow-x: auto;
		}

		.head,
		.row {
			min-width: 900px;
		}

		.spot {
			min-width: 900px;
		}
	}
</style>
