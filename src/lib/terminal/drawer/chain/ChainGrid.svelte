<script lang="ts">
	import { NONE, num, numOr, volPct } from '$lib/domain/format';
	import { barShare, chainFootnote, strikeLabel, type ChainData } from '$lib/domain/options';
	import { terminal } from '$lib/state/terminal.svelte';

	let { data, symbol }: { data: ChainData; symbol: string } = $props();

	/*
	 * The grid (#244). No green or red anywhere on it: colour says how much and
	 * where the stock is, never which way (owner, 16 November 2026).
	 *
	 * - Bid and ask are ink at weight 500. The bid was green on both sides,
	 *   and green means gain everywhere else in Meridian; a bid is not a gain.
	 * - Volume and open interest carry a bar behind the figure in the accent,
	 *   open interest the stronger, each against the largest on screen — call
	 *   bars grow toward the strike from the left, put bars from the right.
	 * - In the money is a neutral ink shading, the same on both sides.
	 * - Strikes inside spot ± the expected move are bracketed in the accent,
	 *   and the max-pain strike carries a diamond.
	 *
	 * One grid at every width; CSS picks the columns. On a desk, every column
	 * in the order it always had. Below 768, two a side — the segmented control
	 * swaps which two, on the same strikes — so the Quotes view, the one a
	 * reader came for, opens without scrolling sideways.
	 */
	type View = 'quotes' | 'flow' | 'greeks';
	const VIEWS: { id: View; label: string }[] = [
		{ id: 'quotes', label: 'Quotes' },
		{ id: 'flow', label: 'Volume and OI' },
		{ id: 'greeks', label: 'Greeks' }
	];
	let view = $state<View>('quotes');

	const greeks = $derived(terminal.showGreeks);

	type Col = 'iv' | 'vega' | 'theta' | 'gamma' | 'delta' | 'vol' | 'oi' | 'bid' | 'ask';
	const HEAD: Record<Col, string> = {
		iv: 'IV',
		vega: 'Vega',
		theta: 'Theta',
		gamma: 'Gamma',
		delta: 'Delta',
		vol: 'Volume',
		oi: 'Open int',
		bid: 'Bid',
		ask: 'Ask'
	};
	/* A phone's column is about 74px, and "OPEN INT" at its type ran past it
	 * into the strike's head: two words there, named in full to a reader. */
	const SHORT: Partial<Record<Col, string>> = { vol: 'Vol', oi: 'OI' };
	const CALL_COLS: Col[] = ['iv', 'vega', 'theta', 'gamma', 'delta', 'vol', 'oi', 'bid', 'ask'];
	const PUT_COLS: Col[] = ['bid', 'ask', 'oi', 'vol', 'delta', 'gamma', 'theta', 'vega', 'iv'];

	/*
	 * Far strikes genuinely have no two-sided market, so a missing quote prints a
	 * dash rather than a zero.
	 */
	const dash = (v: number | undefined) => (v === undefined ? NONE : num(v));
	const count = (v: number) => v.toLocaleString('en-US');
	const width = (share: number) => `${(share * 100).toFixed(1)}%`;

	const drawn = $derived({
		bars: data.maxOI > 0 || data.maxVol > 0,
		bracket: data.marks.some((m) => m.inMove),
		diamond: data.marks.some((m) => m.maxPain)
	});
	const footDesk = $derived(chainFootnote(drawn));
	const footPhone = $derived(
		chainFootnote({ ...drawn, bars: drawn.bars && view === 'flow' }) +
			(view === 'quotes'
				? ' Volume, open interest and the greeks are one tap away, on the same strikes.'
				: '')
	);
</script>

{#snippet bar(kind: 'vol' | 'oi', value: number, max: number)}
	{@const share = barShare(value, max)}
	{#if share > 0}<span class="bar {kind}" style:width={width(share)}></span>{/if}<span class="fig"
		>{count(value)}</span
	>
{/snippet}

{#snippet cell(col: Col, side: 'call' | 'put', row: ChainData['rows'][number], itm: boolean)}
	{@const c = side === 'call'}
	<span class="td {side}" class:itm class:quote={col === 'bid' || col === 'ask'} class:second={col === 'iv' || col === 'vega' || col === 'theta' || col === 'gamma'} data-col={col} role="cell">
		{#if col === 'iv'}{volPct(c ? row.civ : row.piv)}
		{:else if col === 'vega'}{numOr(c ? row.cvega : row.pvega)}
		{:else if col === 'theta'}{numOr(c ? row.ctheta : row.ptheta)}
		{:else if col === 'gamma'}{numOr(c ? row.cgamma : row.pgamma, 3)}
		{:else if col === 'delta'}{numOr(c ? row.cdelta : row.pdelta, 3)}
		{:else if col === 'vol'}{@render bar('vol', c ? row.cvol : row.pvol, data.maxVol)}
		{:else if col === 'oi'}{@render bar('oi', c ? row.coi : row.poi, data.maxOI)}
		{:else if col === 'bid'}{dash(c ? row.cbid : row.pbid)}
		{:else}{dash(c ? row.cask : row.pask)}{/if}
	</span>
{/snippet}

<div class="views" role="group" aria-label="Columns">
	{#each VIEWS as v (v.id)}
		<button type="button" aria-pressed={view === v.id} onclick={() => (view = v.id)}>{v.label}</button>
	{/each}
</div>

<div
	class="grid-wrap"
	data-sideways
	data-view={view}
	data-greeks={greeks ? 'on' : 'off'}
	style:--chain-columns={greeks ? 18 : 8}
>
	<!-- Inside the scroller, so "Puts" moves with the put side. -->
	<div class="sides" aria-hidden="true">
		<span>Calls</span>
		<span>Puts</span>
	</div>
	<div class="table" role="table" aria-label="{symbol} option chain, {data.expiries.find((e) => e.date === data.expiry)?.long ?? data.expiry} expiry">
		<div class="head" role="row">
			{#each CALL_COLS as col (`c-${col}`)}
				<span class="th" data-col={col} role="columnheader" aria-label="Call {HEAD[col]}"
					><span class="long">{HEAD[col]}</span>{#if SHORT[col]}<span class="short">{SHORT[col]}</span>{/if}</span
				>
			{/each}
			<span class="th strike-head" role="columnheader">Strike</span>
			{#each PUT_COLS as col (`p-${col}`)}
				<span class="th" data-col={col} role="columnheader" aria-label="Put {HEAD[col]}"
					><span class="long">{HEAD[col]}</span>{#if SHORT[col]}<span class="short">{SHORT[col]}</span>{/if}</span
				>
			{/each}
		</div>

		<div class="rows" role="rowgroup">
			{#each data.rows as row, i (row.K)}
				{@const mark = data.marks[i]}
				{@const atm = Math.abs(row.K - data.S) <= data.step / 2}
				<div class="row" role="row">
					{#each CALL_COLS as col (col)}
						{@render cell(col, 'call', row, row.K < data.S)}
					{/each}

					<span class="strike" class:atm class:in-move={mark.inMove} role="rowheader">
						{#if mark.maxPain}
							<svg class="diamond" width="7" height="7" viewBox="0 0 9 9" role="img" aria-label="Max pain"
								><path d="M4.5 0 9 4.5 4.5 9 0 4.5z" fill="currentColor"></path></svg
							>
						{/if}
						{strikeLabel(row.K, data.step)}
					</span>

					{#each PUT_COLS as col (col)}
						{@render cell(col, 'put', row, row.K > data.S)}
					{/each}
				</div>

				<!-- Spot is a rule *between* the two strikes that straddle it, not on a row. -->
				{#if i === data.spotIndex}
					<div class="spot" role="row">
						<span class="spot-label" role="cell">{symbol} {num(data.S)} · spot</span>
					</div>
				{/if}
			{/each}
		</div>
	</div>
</div>

<p class="foot desk-foot">{footDesk}</p>
<p class="foot phone-foot">{footPhone}</p>

<style>
	/* The phone's segmented control; a desk shows every column. */
	.views {
		display: none;
	}

	.sides {
		display: flex;
		justify-content: space-between;
		padding: 0 6px 4px;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.grid-wrap {
		overflow-x: auto;
	}

	.head,
	.row {
		display: grid;
		grid-template-columns: repeat(9, minmax(0, 1fr)) 76px repeat(9, minmax(0, 1fr));
	}

	/* The greeks preference is a desk's: a phone has its own Greeks view. */
	@media (min-width: 768px) {
		.grid-wrap[data-greeks='off'] :is(.head, .row) {
			grid-template-columns: repeat(4, minmax(0, 1fr)) 76px repeat(4, minmax(0, 1fr));
		}

		.grid-wrap[data-greeks='off']
			:is([data-col='iv'], [data-col='vega'], [data-col='theta'], [data-col='gamma'], [data-col='delta']) {
			display: none;
		}
	}

	.head {
		height: 26px;
		align-items: center;
	}

	/* Each head's name says its side ("Call bid"), for a screen reader, which
	 * hears the heads one at a time; the eye has "Calls" and "Puts" over each
	 * half. */
	.th {
		min-width: 0;
		padding: 0 6px;
		font-family: var(--font-num);
		font-size: var(--text-tag);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		text-align: right;
		white-space: nowrap;
		color: var(--ink-caption);
	}

	.short {
		display: none;
	}

	.strike-head {
		text-align: center;
		color: var(--ink-body);
	}

	.row {
		height: 32px;
		border-top: 1px solid var(--ink-rule-faint);
	}

	.td {
		position: relative;
		min-width: 0;
		padding: 0 6px;
		font-family: var(--font-num);
		font-size: var(--text-caption);
		line-height: 32px;
		text-align: right;
		white-space: nowrap;
		color: var(--ink-body);
	}

	.td.itm {
		background: var(--chain-itm);
	}

	.td.quote {
		font-weight: 500;
	}

	.td.second {
		color: var(--ink-secondary);
	}

	.bar {
		position: absolute;
		top: 6px;
		bottom: 6px;
		border-radius: var(--r-bar);
	}

	/* Toward the strike: a call's from the left, so it is anchored right. */
	.call .bar {
		right: 0;
	}

	.put .bar {
		left: 0;
	}

	.bar.oi {
		background: var(--chain-bar-oi);
	}

	.bar.vol {
		background: var(--chain-bar-vol);
	}

	.fig {
		position: relative;
	}

	.strike {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		font-family: var(--font-num);
		font-size: var(--text-caption);
		font-weight: 600;
		background: var(--raised);
		color: var(--ink-body);
	}

	.strike.atm {
		color: var(--accent-text);
	}

	.strike.in-move {
		background: var(--chain-bracket);
		box-shadow:
			inset 2px 0 0 var(--accent),
			inset -2px 0 0 var(--accent);
		color: var(--accent-text);
	}

	.diamond {
		flex: none;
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

	.foot {
		margin: 0;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.phone-foot {
		display: none;
	}

	/*
	 * On a desk the grid cannot usefully shrink, so it scrolls sideways inside
	 * its own pane rather than crushing columns: no narrower than every column
	 * holding its widest head ("OPEN INT", 6em of the head's size with the
	 * cell's padding, #198) with 8px of air, and below 1280 no narrower than
	 * 1000px plus 100 for each pixel of the type lift.
	 */
	.sides,
	.head,
	.row,
	.spot {
		min-width: calc(76px + var(--chain-columns) * (6 * var(--text-tag) + 8px));
	}

	@media (max-width: 1279px) {
		.sides,
		.head,
		.row,
		.spot {
			min-width: max(
				calc(1000px + 100 * var(--type-lift)),
				calc(76px + var(--chain-columns) * (6 * var(--text-tag) + 8px))
			);
		}
	}

	/*
	 * A phone: Bid, Ask | Strike | Bid, Ask, and no sideways scroll. The
	 * control swaps the two columns either side for Volume and OI, or for IV
	 * and Delta, on the same strikes.
	 */
	@media (max-width: 767px) {
		.views {
			display: flex;
			align-self: flex-start;
			gap: 2px;
			padding: 2px;
			border-radius: var(--r-field);
			background: var(--raised);
		}

		.views button {
			height: 44px;
			padding: 0 14px;
			border-radius: var(--r-chip);
			font-size: var(--text-control);
			white-space: nowrap;
			color: var(--ink-secondary);
		}

		.views button[aria-pressed='true'] {
			background: var(--ink-hover);
			color: var(--ink-body);
			font-weight: 500;
		}

		.sides {
			min-width: 0;
			padding: 0 8px 4px;
			font-size: var(--text-control);
		}

		.grid-wrap {
			overflow-x: visible;
		}

		.head,
		.row,
		.spot,
		.grid-wrap[data-greeks] :is(.head, .row) {
			min-width: 0;
			grid-template-columns: repeat(2, minmax(0, 1fr)) 68px repeat(2, minmax(0, 1fr));
		}

		.head {
			height: 30px;
		}

		.row {
			height: 44px;
		}

		.td {
			padding: 0 8px 0 0;
			font-size: var(--text-ui);
			line-height: 44px;
		}

		.strike {
			font-size: var(--text-ui);
		}

		.spot {
			height: 32px;
		}

		.th {
			padding: 0 8px 0 0;
		}

		.grid-wrap [data-col] {
			display: none;
		}

		.grid-wrap[data-view='quotes'] :is([data-col='bid'], [data-col='ask']),
		.grid-wrap[data-view='flow'] :is([data-col='vol'], [data-col='oi']),
		.grid-wrap[data-view='greeks'] :is([data-col='iv'], [data-col='delta']) {
			display: block;
		}

		.th:has(.short) .long,
		.desk-foot {
			display: none;
		}

		.short {
			display: inline;
		}

		.phone-foot {
			display: block;
		}
	}
</style>
