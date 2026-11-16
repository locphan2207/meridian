<script lang="ts">
	import type { ApiHolder, ApiInsiderTrade } from '$lib/data/api';
	import { NONE, cap, monthDayYear, num, numOr, pctOr, shares } from '$lib/domain/format';
	import {
		changeDirection,
		isDiscretionary,
		staleAgainst,
		titleCase,
		tradeDirection
	} from '$lib/domain/ownership';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import { ownership } from '$lib/state/ownership.svelte';
	import { terminal } from '$lib/state/terminal.svelte';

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
	 * across a switch. Nor does it die with the tab: the drawer unmounts tabs on
	 * every switch, so the choice and the open-market filter live on
	 * `TerminalState` beside `earningsView`, and are not saved to the account.
	 *
	 * ## What is green, what is red, and what stays cyan
	 *
	 * Buying shares is a position on the price rising and selling is the
	 * reverse, so a figure that bought is `--up` and one that sold is `--down` —
	 * the owner's call of 2026-10-22, the price sense design rule 3 already
	 * extends to the board's pills. It reverses the tab's earlier rule, that
	 * nothing here was toned: the register was monotone, and a reader could not
	 * see the selling without reading every label. Which kinds count is
	 * `tradeDirection`, and a grant or transfer has no direction.
	 *
	 * Three things hold it in check. Cyan keeps its one meaning — the filled dot,
	 * the label and the faint wash say "a decision, at market" — and the new
	 * colours carry only which way. Colour is on the figures, never a label and
	 * never a row's background, so a page of sales is a column of red numbers
	 * rather than a red table — and on one figure a row: a holder's Change is
	 * toned and its % is not, since the bar already draws the % in colour. And
	 * it is never the only cue: the sign, the "Buy"/"Sell" word and the change
	 * bar's side of the centre rule all stay.
	 */
	interface Props {
		symbol: string;
	}

	let { symbol }: Props = $props();

	// Held on `terminal`, not here: the drawer unmounts this tab on every switch.
	const view = $derived(terminal.ownershipView);
	/** Insider view only: whether the scheduled and non-market rows are drawn. */
	const openMarketOnly = $derived(terminal.ownershipOpenMarketOnly);

	const record = $derived(ownership.get(symbol));
	// No symbol is the terminal waiting to learn which one to open: a wait, not an answer.
	const pending = $derived(!symbol || ownership.pending(symbol));
	const settled = $derived(ownership.settled(symbol));
	// This symbol's failure, not the store's last one — see `Resource.failure`.
	const failure = $derived(ownership.failure(symbol));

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
	{#if failure && !record && !pending}
		<ErrorPanel
			title="Ownership is unavailable"
			detail={failure.message}
			onretry={() => ownership.load(symbol, true)}
		/>
	{:else}
		<div class="head">
			<div class="segmented" role="tablist" aria-label="Ownership register">
				<button
					role="tab"
					class="target"
					aria-selected={view === 'insider'}
					class:active={view === 'insider'}
					onclick={() => (terminal.ownershipView = 'insider')}>Insider</button
				>
				<button
					role="tab"
					class="target"
					aria-selected={view === 'institutional'}
					class:active={view === 'institutional'}
					onclick={() => (terminal.ownershipView = 'institutional')}>Institutional</button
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
					<span class="value" class:up={(s?.buys3m ?? 0) > 0}>{numOr(s?.buys3m, 0)}</span>
					<span class="sub">{shares(s?.sharesBought3m)} shares</span>
				</div>
				<div class="tile">
					<span class="label">Sells · 3M</span>
					<span class="value" class:down={(s?.sells3m ?? 0) > 0}>{numOr(s?.sells3m, 0)}</span>
					<span class="sub">{shares(s?.sharesSold3m)} shares</span>
				</div>
				<div class="tile">
					<span class="label">Trades · 12M</span>
					<span class="value">{numOr(s?.trades12m, 0)}</span>
					<span class="sub"
						><span class:up={(s?.sharesBought12m ?? 0) > 0}>{shares(s?.sharesBought12m)}</span> bought /
						<span class:down={(s?.sharesSold12m ?? 0) > 0}>{shares(s?.sharesSold12m)}</span> sold</span
					>
				</div>
				<div class="tile">
					<span class="label">Shares traded · 12M</span>
					<span class="value">{shares(s?.sharesTraded12m)}</span>
					<span class="sub">over the year</span>
				</div>
			</div>

			<div class="filters">
				<button class="target" class:active={!openMarketOnly} onclick={() => (terminal.ownershipOpenMarketOnly = false)}>
					All transactions
				</button>
				<button class="target" class:active={openMarketOnly} onclick={() => (terminal.ownershipOpenMarketOnly = true)}>
					Open market only
				</button>
				<span class="note">Form 4 filings · newest first</span>
			</div>

			<div class="table insider" role="table">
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
						{@const dir = tradeDirection(t.kind)}
						<div class="row" class:market={isDiscretionary(t.kind)} role="row">
							<span class="c-name">{titleCase(t.insider)}</span>
							<span class="c-relation">{t.relation || NONE}</span>
							<span class="c-date">{monthDayYear(t.date)}</span>
							<span class="c-kind" title={t.type}>
								<span class="dot" class:filled={isDiscretionary(t.kind)}></span>
								{KIND_LABEL[t.kind]}
							</span>
							<span class="c-num" class:up={dir === 'up'} class:down={dir === 'down'}
								>{shares(t.shares)}</span
							>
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
			{@const netDir = changeDirection(record?.net)}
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
					<span class="value" class:up={netDir === 'up'} class:down={netDir === 'down'}>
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
					<span class="p-shares" class:up={(s?.increasedShares ?? 0) > 0}>{shares(s?.increasedShares)}</span>
				</div>
				<div class="position">
					<span class="p-label">Decreased</span>
					<span class="p-holders">{numOr(s?.decreasedHolders, 0)} holders</span>
					<span class="p-shares" class:down={(s?.decreasedShares ?? 0) > 0}>{shares(s?.decreasedShares)}</span>
				</div>
				<div class="position">
					<span class="p-label">New</span>
					<span class="p-holders">{numOr(s?.newHolders, 0)} holders</span>
					<span class="p-shares" class:up={(s?.newShares ?? 0) > 0}>{shares(s?.newShares)}</span>
				</div>
				<div class="position">
					<span class="p-label">Sold out</span>
					<span class="p-holders">{numOr(s?.soldOutHolders, 0)} holders</span>
					<span class="p-shares" class:down={(s?.soldOutShares ?? 0) > 0}>{shares(s?.soldOutShares)}</span>
				</div>
			</div>

			<div class="table institutional" role="table">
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
						{@const sharesDir = changeDirection(h.sharesChange)}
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
							<span class="c-num" class:up={sharesDir === 'up'} class:down={sharesDir === 'down'}>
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
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.value {
		font-family: var(--font-num);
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
		font-family: var(--font-num);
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
		font-family: var(--font-num);
		padding-bottom: 6px;
		border-bottom: 1px solid var(--ink-rule);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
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

	/* Sized with the type, since a date is the one cell here that must not wrap
	 * and its width is the text's: at 78px flat, "Sep 29 2026" took two lines
	 * from the wide-screen type step up. The name column gives up the difference.
	 * 6.8 and 8.4 of the row's size, `--text-row`: 78 and 96px at the 11.5 it
	 * was drawn at, 106 and 130 on the old reading lift (the date on the lifted
	 * type wrapped as "Oct 16 / 2026" at 78), and 88 and 109 on the 13px row
	 * #195 brought. Written as so many pixels of the lift before, they
	 * narrowed when the lift fell under a row that did not. The header's own
	 * size is smaller, so the step is named rather than `em`, and the heads stay
	 * over their cells. The phone's own rule below replaces both with `auto`. */
	.c-date {
		font-family: var(--font-num);
		flex: none;
		width: calc(6.8 * var(--text-row));
		color: var(--ink-tertiary);
	}

	.c-date.wide {
		width: calc(8.4 * var(--text-row));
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
		background: var(--ink-mark-dim);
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
		font-family: var(--font-num);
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
	 * Direction twice: by position and by colour.
	 *
	 * The fill sits right of the centre rule for an addition and left for a
	 * trim, and takes `--up` or `--down` with it — a mark, not a background, so
	 * it is the one place the new colours fill rather than set text. Position
	 * is kept so colour is never the only cue; length still carries magnitude.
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
		background: var(--down);
	}

	.fill.up {
		right: auto;
		left: 50%;
		background: var(--up);
	}

	.centre {
		position: absolute;
		left: 50%;
		top: -2px;
		bottom: -2px;
		width: 1px;
		background: var(--ink-border);
	}

	/*
	 * A bought or added figure, and a sold or trimmed one. Text colour only —
	 * declared after `.row`, `.value` and `.p-shares` so it wins at their
	 * specificity, and never on a label or a row's background.
	 */
	.up {
		color: var(--up-text);
	}

	.down {
		color: var(--down-text);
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

	/*
	 * The phone: both registers become two-line rows.
	 *
	 * Even with the two columns above already dropped, a filing row is a flex
	 * strip of fixed widths — 92 + 78 + 168 + 96 + 70 and a name that may not
	 * shrink past nothing — which came to 468px against a 390px screen. Nothing
	 * clipped it, so nothing looked wrong: `.centre` is the terminal's scroller
	 * on a phone and it simply took the extra sideways, which is the one thing
	 * this layout is not allowed to do. The reader met a register whose Shares
	 * column was off the right edge and whose owner names had been squeezed to
	 * a few characters to put it there.
	 *
	 * So the row gets a second line instead of a wider one. Line one is who and
	 * how much — the two things the panel is opened for; line two is the
	 * qualifying detail. Nothing is dropped that the desk layout carries except
	 * the change bar, which is a redrawing of the percentage beside it.
	 *
	 * The header row carries the identical template, so it keeps labelling the
	 * cells rather than being hidden — `Insider / Shares` over the first line,
	 * `Transaction / Price / Date` over the second.
	 */
	@media (max-width: 767px) {
		.head {
			flex-direction: column;
			gap: 11px;
			padding: 12px 12px 11px;
		}

		.segmented {
			align-self: flex-start;
		}

		.tiles,
		.positions {
			gap: 8px;
			padding: 10px 12px 11px;
		}

		.filters {
			flex-wrap: wrap;
			row-gap: 6px;
			padding: 10px 12px 9px;
		}

		/* `auto` would keep it on the buttons' line and push the row wide. */
		.note {
			margin-left: 0;
			flex-basis: 100%;
		}

		.row {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto auto;
			gap: 3px 8px;
			padding: 9px 12px;
		}

		/* Set in px for the desk strip, where the column is a fixed track. Here
		 * it is the line's flexible cell and has to be free to ellipsis. */
		.c-kind {
			width: auto;
			min-width: 0;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.table.insider .c-name {
			grid-area: 1 / 1 / 2 / 3;
		}

		.table.insider .c-num {
			grid-area: 1 / 3;
		}

		.table.insider .c-kind {
			grid-area: 2 / 1;
		}

		.table.insider .c-num.narrow {
			grid-area: 2 / 2;
		}

		.table.insider .c-date {
			grid-area: 2 / 3;
		}

		/* The figures likewise: 96 and 70 are the desk strip's tracks, and kept
		 * inside an `auto` track they held ~60px of blank beside "1.4K" that the
		 * transaction's label needed. With the drawer's reading lift at 360,
		 * "Sell · scheduled plan" was cut to "Sell · scheduled pla…" on every
		 * row; sized to their text, the figures leave it whole, and each stack
		 * still lines up on its grid track. */
		.c-num,
		.c-num.narrow {
			width: auto;
			white-space: nowrap;
		}

		/* And the owner wraps rather than ellipsis. The name is the record's
		 * subject and has the line to itself less the one figure beside it;
		 * on the reading lift "Vanguard Capital Management Llc" lost its last
		 * letters at 390, and a second line costs less than a cut name. */
		.c-name {
			white-space: normal;
			overflow-wrap: anywhere;
		}

		/* The date's own track is `auto` here, so it takes the text's width
		 * rather than the desk's fixed one: on the phone's lifted type the
		 * 78px that holds "Sep 29 2026" at 11.5px would wrap it at 13.5. */
		.c-date,
		.c-date.wide {
			width: auto;
			white-space: nowrap;
		}

		/*
		 * Shares held comes back on the register.
		 *
		 * The 1000px rule above drops `.c-num.wide` for both tables, which is
		 * right for the insider strip's Held after and wrong here: how much of
		 * the company an institution holds is the column the register exists
		 * for. The freed line is where it goes.
		 */
		.table.institutional .c-name {
			grid-area: 1 / 1 / 2 / 3;
		}

		.table.institutional .c-num.wide {
			display: block;
			grid-area: 1 / 3;
		}

		/*
		 * The rest by position, because `%` and `Value` share a class and only
		 * their order tells them apart — and once one cell is placed that way
		 * the others read more clearly beside it than a mix would.
		 *
		 * Change is the line's first cell and the only number here that is set
		 * left; everything else keeps the right alignment `.c-num` gives it, so
		 * the two stacks of figures each line up on their own edge.
		 *
		 * The bar goes with Value. It is the same change the percentage beside
		 * it states, drawn, and a 56px track on a phone reads as neither.
		 */
		.table.institutional .row > :nth-child(4) {
			grid-area: 2 / 1;
			text-align: left;
		}

		.table.institutional .row > :nth-child(6) {
			grid-area: 2 / 2;
		}

		.table.institutional .c-date {
			grid-area: 2 / 3;
		}

		.table.institutional .c-bar,
		.table.institutional .row > :nth-child(7) {
			display: none;
		}
	}
</style>
