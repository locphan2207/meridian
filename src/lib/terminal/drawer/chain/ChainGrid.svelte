<script lang="ts">
	import { NONE, num, numOr, volPct } from '$lib/domain/format';
	import { strikeLabel, type ChainData } from '$lib/domain/options';
	import { terminal } from '$lib/state/terminal.svelte';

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
	 * Far strikes genuinely have no two-sided market, so a missing quote prints a
	 * dash rather than a zero. The simulated chain always had a price at every
	 * strike, so the grid never had to express this.
	 */
	const dash = (v: number | undefined) => (v === undefined ? NONE : num(v));
</script>

<div class="grid-wrap" data-sideways style:--chain-columns={callHead.length + putHead.length}>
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

				<span class="num right bid">{dash(row.cbid)}</span>
				<span class="num right" class:dim={!callITM}>{dash(row.cask)}</span>

				<span class="strike" class:atm-strike={atm}>{strikeLabel(row.K, data.step)}</span>

				<span class="num left bid">{dash(row.pbid)}</span>
				<span class="num left" class:dim={!putITM}>{dash(row.pask)}</span>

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

	/* One line whatever the column's width: with the greeks shown, a 1fr column
	 * at 1600 is 55px, and "Open int" at the wide-screen type step needs a few
	 * pixels of its padding — wrapping instead ran it out of the 22px header.
	 * `min-width: 0` so the label spills into that padding rather than widening
	 * its column, which the rows below, each its own grid, would not follow. */
	.th {
		font-family: var(--font-num);
		min-width: 0;
		font-size: var(--text-tag);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
		padding: 0 6px;
		white-space: nowrap;
	}

	.strike-head {
		font-size: var(--text-tag);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.62);
		text-align: center;
	}

	/* As wide as its rows, so the sideways scroll is the wrap's and the head
	   moves with the rows; `.rows` scrolls down only. As wide as the wrap
	   was, it scrolled its rows across under a head that stayed put. */
	.rows {
		flex: 1;
		min-height: 0;
		min-width: min-content;
		overflow-x: hidden;
		overflow-y: auto;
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
		font-family: var(--font-num);
		font-size: var(--text-caption);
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
		color: var(--ink-body);
		font-weight: 600;
	}

	/* The bid side keeps its up-colour: it's the conventional way to tell the two
	   halves of the market apart at a glance. */
	.bid {
		color: var(--up-text);
	}

	.strike {
		font-family: var(--font-num);
		font-size: var(--text-figure);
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
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--accent-text);
	}

	/* The chain is the one table that can't usefully shrink — below 1280 it
	   scrolls horizontally inside its own pane rather than crushing columns.

	   The floor grows with the type lift, 100px for each pixel of it: 900 was
	   drawn for 9px heads over 46px columns, and at 900 the lifted heads ran
	   into each other ("GAMMADELTA") and five-digit open interest into the
	   bid. 1000 is the same floor for the 12px figures the 11px floor brought
	   (#195), and 1000 + 100 × the reading lift's 3 is the 1300 the touch
	   chain had before it. It is a scroller already, so the cost is a little
	   more scrolling. Below, with the floor every width takes. */
	/*
	 * And at every width, no narrower than every column holding its widest
	 * head with a gap.
	 *
	 * With the greeks shown there are eighteen 1fr columns. The heads of a side
	 * align to the same edge, so a head wider than its column runs into the one
	 * beside it with no gap at all ("OPEN INTVOLUME"). So the floor is also the
	 * strike's 74px plus each column at "OPEN INT" (6em of the head's size in
	 * Geist Mono with its 0.08em tracking and the cell's 12px of padding, #198;
	 * it was 5.25em in Onest, measured at 9, 11 and 13px, and ran 4px over
	 * even then) and 8px of air, which follows whatever size
	 * the heads render at. It was below 1024 only, where the lift was; on the
	 * 11px floor (#195) the desk's heads need it too — at 1280 with the greeks
	 * shown "Open int" ran 11px past its column — so the grid scrolls sideways
	 * there, as it does on a tablet, instead.
	 */
	.grid-wrap {
		overflow-x: auto;
	}

	.head,
	.row,
	.spot {
		min-width: calc(74px + var(--chain-columns) * (6 * var(--text-tag) + 8px));
	}

	@media (max-width: 1279px) {
		.head,
		.row,
		.spot {
			min-width: max(
				calc(1000px + 100 * var(--type-lift)),
				calc(74px + var(--chain-columns) * (6 * var(--text-tag) + 8px))
			);
		}
	}
</style>
