<script lang="ts">
	import type { ApiHolder, ApiInsiderTrade } from '$lib/data/api';
	import { NONE, cap, monthDayYear, num, numOr, pctOr, shares } from '$lib/domain/format';
	import { isDiscretionary, staleAgainst, titleCase } from '$lib/domain/ownership';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import { ownership } from '$lib/state/ownership.svelte';

	/**
	 * Who owns the name, and who has been trading it.
	 *
	 * Reads its own store rather than taking the record as a prop, the way
	 * `EarningsTab` does: only this tab wants the register, and threading it
	 * through the drawer would put a fetch the other six tabs never use on every
	 * render.
	 *
	 * ## Two registers, one tab
	 *
	 * The segmented control is the design. Insider and institutional filings
	 * answer the same question — who is positioned — at two very different sizes,
	 * and splitting them into separate tabs would make a reader compare across a
	 * tab bar. It is a view choice rather than a per-symbol one, so it is *not*
	 * reset when the symbol changes: someone reading the 13F register on one name
	 * wants it on the next, the same reasoning that keeps the chart's range chip
	 * across a switch.
	 *
	 * ## Why nothing here is green or red
	 *
	 * `--up` and `--down` are reserved for price direction, and neither a bigger
	 * stake nor an insider sale is a price move. So magnitude is carried by the
	 * accent against ink, and *direction* is carried by position: a holder's
	 * change bar sits left or right of a centre rule. The moment green meant both
	 * "rising" and "bought", a reader would have to work out which.
	 */
	interface Props {
		symbol: string;
	}

	let { symbol }: Props = $props();

	let view = $state<'insider' | 'institutional'>('insider');
	/** Insider view only: whether the scheduled and non-market rows are drawn. */
	let openMarketOnly = $state(false);

	const record = $derived(ownership.get(symbol));
	const pending = $derived(ownership.pending(symbol));
	const settled = $derived(ownership.settled(symbol));

	const trades = $derived(record?.trades ?? []);
	const shown = $derived(openMarketOnly ? trades.filter((t) => isDiscretionary(t.kind)) : trades);
	const holders = $derived(record?.holders ?? []);

	/** Named for the reader, not for the filing. The upstream's own word is kept beside it. */
	const KIND_LABEL: Record<ApiInsiderTrade['kind'], string> = {
		'market-buy': 'Buy · open market',
		'market-sell': 'Sell · open market',
		'scheduled-sell': 'Sell · scheduled plan',
		grant: 'Grant · non-market',
		disposal: 'Transfer · non-market',
		other: 'Other'
	};

	/**
	 * How wide a holder's change bar is drawn, as a percentage of half the track.
	 *
	 * Clamped at four percent, which is where a 13F round's changes stop being
	 * informative and start being one outlier flattening everything else.
	 */
	function barWidth(pct: number | undefined): number {
		if (pct === undefined) return 0;
		return Math.min((Math.abs(pct) / 4) * 100, 100);
	}

	function isStale(holder: ApiHolder): boolean {
		return staleAgainst(holder, record?.modalFiling);
	}
</script>

<div class="tab">
	{#if ownership.error && !record}
		<ErrorPanel
			title="Ownership is unavailable"
			detail={ownership.error}
			onretry={() => ownership.load(symbol)}
		/>
	{:else}
		<div class="head">
			<div class="segmented" role="tablist" aria-label="Ownership register">
				<button
					role="tab"
					aria-selected={view === 'insider'}
					class:active={view === 'insider'}
					onclick={() => (view = 'insider')}>Insider</button
				>
				<button
					role="tab"
					aria-selected={view === 'institutional'}
					class:active={view === 'institutional'}
					onclick={() => (view = 'institutional')}>Institutional</button
				>
			</div>

			<!--
				The sentence is built on the server from the same rows the table
				draws, so the two cannot disagree — the principle `SignalsTab`
				follows in rendering the `Read` the page already computed.
			-->
			{#if pending && !record}
				<div class="sentence-loading"><Skeleton height="19px" width="70%" /></div>
			{:else}
				<p class="sentence">
					{view === 'insider' ? record?.insiderSentence : record?.institutionalSentence}
				</p>
			{/if}
		</div>

		{#if view === 'insider'}
			{@const s = record?.insiderSummary}
			<div class="tiles">
				<div class="tile">
					<span class="label">Open-market buys · 3M</span>
					<span class="value">{numOr(s?.buys3m, 0)}</span>
					<span class="sub">{shares(s?.sharesBought3m)} shares</span>
				</div>
				<div class="tile">
					<span class="label">Sells · 3M</span>
					<span class="value">{numOr(s?.sells3m, 0)}</span>
					<span class="sub">{shares(s?.sharesSold3m)} shares</span>
				</div>
				<div class="tile">
					<span class="label">Trades · 12M</span>
					<span class="value">{numOr(s?.trades12m, 0)}</span>
					<span class="sub">{shares(s?.sharesBought12m)} bought / {shares(s?.sharesSold12m)} sold</span>
				</div>
				<div class="tile">
					<span class="label">Shares traded · 12M</span>
					<span class="value">{shares(s?.sharesTraded12m)}</span>
					<span class="sub">over the year</span>
				</div>
			</div>

			<div class="filters">
				<button class:active={!openMarketOnly} onclick={() => (openMarketOnly = false)}>
					All transactions
				</button>
				<button class:active={openMarketOnly} onclick={() => (openMarketOnly = true)}>
					Open market only
				</button>
				<span class="note">Form 4 filings · newest first</span>
			</div>

			<div class="table" role="table">
				<div class="row header" role="row">
					<span class="c-name">Insider</span>
					<span class="c-relation">Relation</span>
					<span class="c-date">Date</span>
					<span class="c-kind">Transaction</span>
					<span class="c-num">Shares</span>
					<span class="c-num narrow">Price</span>
					<span class="c-num wide">Held after</span>
				</div>

				{#if pending && !record}
					{#each { length: 6 } as _, i (i)}
						<div class="row" role="row"><Skeleton height="11px" /></div>
					{/each}
				{:else if !shown.length}
					<p class="empty">
						{#if !settled}
							&nbsp;
						{:else if trades.length}
							No open-market transactions in the filings on file — every one was a grant or a
							scheduled-plan sale.
						{:else}
							No insider transactions are on file for {symbol}.
						{/if}
					</p>
				{:else}
					{#each shown as t, i (`${t.insider}-${t.date}-${t.shares}-${i}`)}
						<div class="row" class:market={isDiscretionary(t.kind)} role="row">
							<span class="c-name">{titleCase(t.insider)}</span>
							<span class="c-relation">{t.relation || NONE}</span>
							<span class="c-date">{monthDayYear(t.date)}</span>
							<span class="c-kind" title={t.type}>
								<span class="dot" class:filled={isDiscretionary(t.kind)}></span>
								{KIND_LABEL[t.kind]}
							</span>
							<span class="c-num">{shares(t.shares)}</span>
							<!--
								An em dash, never `$0.00`. A grant has no market price and the
								upstream reports zero for it; `positive()` in the source turns
								that into an absence so this renders as one.
							-->
							<span class="c-num narrow">{t.price === undefined ? NONE : numOr(t.price)}</span>
							<span class="c-num wide">{shares(t.heldAfter)}</span>
						</div>
					{/each}
				{/if}
			</div>

			<p class="footnote">
				Price is an em dash where the filing carried no market price — a grant did not trade, and
				reporting it at zero would put a figure under a column that means what it printed at. The
				counters above come from a separate upstream table and do not reconcile row for row with
				these filings.
			</p>
		{:else}
			{@const s = record?.institutional}
			<div class="tiles">
				<div class="tile">
					<span class="label">Institutional ownership</span>
					<!--
						`pct` is always signed, which is right for a change and wrong for a
						share: `+79.6%` reads as a quarter's gain rather than as how much of
						the company institutions hold.
					-->
					<span class="value">
						{s?.institutionalPct === undefined ? NONE : `${num(s.institutionalPct, 1)}%`}
					</span>
					<span class="sub">{shares(s?.sharesHeld)} shares held</span>
				</div>
				<div class="tile">
					<span class="label">Holders</span>
					<span class="value">{numOr(s?.holders, 0)}</span>
					<span class="sub">on the register</span>
				</div>
				<div class="tile">
					<span class="label">Value of holdings</span>
					<span class="value">{cap(s?.value)}</span>
					<span class="sub">at the filing prices</span>
				</div>
				<div class="tile">
					<span class="label">Net change</span>
					<span class="value">
						{#if record?.net === undefined}
							{NONE}
						{:else}
							{record.net >= 0 ? '+' : '−'}{shares(Math.abs(record.net))}
						{/if}
					</span>
					<span class="sub">added less trimmed</span>
				</div>
			</div>

			<div class="positions">
				<div class="position">
					<span class="p-label">Increased</span>
					<span class="p-holders">{numOr(s?.increasedHolders, 0)} holders</span>
					<span class="p-shares">{shares(s?.increasedShares)}</span>
				</div>
				<div class="position">
					<span class="p-label">Decreased</span>
					<span class="p-holders">{numOr(s?.decreasedHolders, 0)} holders</span>
					<span class="p-shares">{shares(s?.decreasedShares)}</span>
				</div>
				<div class="position">
					<span class="p-label">New</span>
					<span class="p-holders">{numOr(s?.newHolders, 0)} holders</span>
					<span class="p-shares">{shares(s?.newShares)}</span>
				</div>
				<div class="position">
					<span class="p-label">Sold out</span>
					<span class="p-holders">{numOr(s?.soldOutHolders, 0)} holders</span>
					<span class="p-shares">{shares(s?.soldOutShares)}</span>
				</div>
			</div>

			<div class="table" role="table">
				<div class="row header" role="row">
					<span class="c-name">Owner</span>
					<span class="c-date wide">Filed</span>
					<span class="c-num wide">Shares held</span>
					<span class="c-num">Change</span>
					<span class="c-bar"></span>
					<span class="c-num narrow">%</span>
					<span class="c-num narrow">Value</span>
				</div>

				{#if pending && !record}
					{#each { length: 6 } as _, i (i)}
						<div class="row" role="row"><Skeleton height="11px" /></div>
					{/each}
				{:else if !holders.length}
					<p class="empty">
						{settled ? `No institutional holdings are on file for ${symbol}.` : ' '}
					</p>
				{:else}
					{#each holders as h (h.name)}
						<div class="row" role="row">
							<span class="c-name">{h.name}</span>
							<!--
								Per row, not per panel. 13Fs are filed on each institution's own
								schedule, so a change measured to December is not the same
								quarter as one measured to June — the mark is what says which
								rows are not comparable with the rest.
							-->
							<span class="c-date wide" class:stale={isStale(h)}>
								{#if isStale(h)}<span class="stale-dot"></span>{/if}
								{monthDayYear(h.filed)}
							</span>
							<span class="c-num wide">{shares(h.sharesHeld)}</span>
							<span class="c-num">
								{#if h.sharesChange === undefined}
									{NONE}
								{:else}
									{h.sharesChange >= 0 ? '+' : '−'}{shares(Math.abs(h.sharesChange))}
								{/if}
							</span>
							<span class="c-bar">
								<span class="track">
									{#if h.changePct !== undefined && h.changePct !== 0}
										<span
											class="fill"
											class:up={h.changePct > 0}
											style:width="{barWidth(h.changePct)}%"
										></span>
									{/if}
									<span class="centre"></span>
								</span>
							</span>
							<span class="c-num narrow">{pctOr(h.changePct, 2)}</span>
							<span class="c-num narrow">{cap(h.value)}</span>
						</div>
					{/each}
				{/if}
			</div>

			<p class="footnote">
				A 13F is filed per institution and they are not synchronised, so Filed travels with the row.
				A marked row is still reporting an earlier quarter than the rest of the register, and its
				change is not comparable with theirs.
			</p>
		{/if}
	{/if}
</div>

<style>
	.tab {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		overflow-y: auto;
	}

	.head {
		flex: none;
		display: flex;
		align-items: flex-start;
		gap: 20px;
		padding: 13px 16px 12px;
		border-bottom: 1px solid var(--ink-rule-faint);
	}

	.segmented {
		flex: none;
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: var(--r-control);
		background: var(--raised);
	}

	.segmented button {
		padding: 5px 12px;
		border-radius: var(--r-chip);
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.segmented button:hover {
		color: var(--ink-body);
	}

	.segmented button.active {
		background: var(--accent-segment);
		color: var(--accent-text);
	}

	.sentence {
		flex: 1;
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-hero-stat);
		line-height: 1.25;
		letter-spacing: -0.008em;
		text-wrap: pretty;
	}

	.sentence-loading {
		flex: 1;
		padding-top: 4px;
	}

	.tiles {
		flex: none;
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 10px;
		padding: 12px 16px 13px;
		border-bottom: 1px solid var(--ink-rule-faint);
	}

	.tile {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 11px 13px 12px;
		border-radius: var(--r-tile);
		background: var(--raised);
	}

	.label {
		font-size: var(--text-micro);
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.value {
		font-size: var(--text-hero-stat);
		color: var(--ink-body);
	}

	.sub {
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
	}

	.positions {
		flex: none;
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 24px;
		padding: 12px 16px 13px;
		border-bottom: 1px solid var(--ink-rule-faint);
	}

	.position {
		display: grid;
		grid-template-columns: auto auto;
		align-items: baseline;
		gap: 3px 8px;
	}

	.p-label {
		font-size: var(--text-row);
		color: var(--ink-secondary);
	}

	.p-holders {
		font-size: var(--text-row);
		color: var(--ink-label);
	}

	.p-shares {
		grid-column: 1 / -1;
		font-size: var(--text-body);
		color: var(--ink-value);
	}

	.filters {
		flex: none;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 16px 9px;
	}

	.filters button {
		padding: 4px 10px;
		border-radius: var(--r-chip);
		background: var(--ink-hover);
		font-size: var(--text-row);
		color: var(--ink-tertiary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.filters button:hover {
		color: var(--ink-body);
	}

	.filters button.active {
		background: var(--accent-chip-active);
		color: var(--accent-text);
	}

	.note {
		margin-left: auto;
		font-size: var(--text-label);
		color: var(--ink-caption);
	}

	.table {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 16px;
		border-bottom: 1px solid var(--ink-rule-faint);
		font-size: var(--text-row);
		color: var(--ink-value);
	}

	.row.header {
		padding-bottom: 6px;
		border-bottom: 1px solid var(--ink-rule);
		font-size: var(--text-micro);
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	/* An open-market trade is the one row a reader is looking for. */
	.row.market {
		background: var(--accent-hover);
	}

	.c-name {
		flex: 1;
		min-width: 0;
		font-size: var(--text-ui);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row.header .c-name {
		font-size: var(--text-micro);
	}

	.c-relation {
		flex: none;
		width: 92px;
		color: var(--ink-tertiary);
	}

	.c-date {
		flex: none;
		width: 78px;
		color: var(--ink-tertiary);
	}

	.c-date.wide {
		width: 96px;
	}

	.c-date.stale {
		color: var(--ink-value);
	}

	.stale-dot {
		display: inline-block;
		width: 5px;
		height: 5px;
		margin-right: 4px;
		border-radius: 50%;
		background: var(--ink-caption-dim);
		vertical-align: middle;
	}

	.c-kind {
		flex: none;
		width: 168px;
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--ink-tertiary);
	}

	.row.market .c-kind {
		color: var(--accent-text);
	}

	.dot {
		flex: none;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		border: 1px solid var(--ink-border);
	}

	.dot.filled {
		border-color: var(--accent);
		background: var(--accent);
	}

	.c-num {
		flex: none;
		width: 96px;
		text-align: right;
	}

	.c-num.narrow {
		width: 70px;
	}

	.c-num.wide {
		width: 112px;
	}

	/*
	 * Direction by position, never by colour.
	 *
	 * `--up` and `--down` are reserved for price moves, and a holder adding to a
	 * stake is not one. The fill sits left or right of the centre rule and the
	 * accent carries magnitude only.
	 */
	.c-bar {
		flex: none;
		width: 56px;
	}

	.track {
		display: block;
		position: relative;
		height: 4px;
		border-radius: var(--r-pill);
		background: var(--ink-rule-faint);
	}

	.fill {
		position: absolute;
		top: 0;
		bottom: 0;
		right: 50%;
		max-width: 50%;
		border-radius: var(--r-pill);
		background: var(--accent);
	}

	.fill.up {
		right: auto;
		left: 50%;
	}

	.centre {
		position: absolute;
		left: 50%;
		top: -2px;
		bottom: -2px;
		width: 1px;
		background: var(--ink-border);
	}

	.empty {
		margin: 0;
		padding: 18px 16px;
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
		max-width: 62ch;
		line-height: 1.5;
	}

	.footnote {
		margin: 0;
		padding: 10px 16px 14px;
		font-size: var(--text-label);
		line-height: 1.5;
		color: var(--ink-caption);
		max-width: 96ch;
	}

	/* Below 1000 the two least load-bearing columns go before anything wraps. */
	@media (max-width: 999px) {
		.tiles,
		.positions {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.c-relation,
		.c-num.wide {
			display: none;
		}
	}
</style>
