<script lang="ts">
	import { isPreview, type ApiHolder, type ApiInsiderTrade } from '$lib/data/api';
	import { PREVIEW_HOLDERS } from '$lib/domain/previews';
	import PlusLock from '$lib/plus/PlusLock.svelte';
	import LockedTile from '$lib/ui/LockedTile.svelte';
	import { NONE, cap, monthDayYear, num, numOr, pctOr, shares } from '$lib/domain/format';
	import {
		changeDirection,
		isDiscretionary,
		staleAgainst,
		titleCase,
		tradeDirection,
		tradeMark
	} from '$lib/domain/ownership';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import TransactionMark from '$lib/ui/TransactionMark.svelte';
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
	 * Three things hold it in check. Colour is on the figures and the mark,
	 * never a label and never a row's background, so a page of sales is a
	 * column of red numbers rather than a red table — and on one figure a row:
	 * a holder's Change is toned and its % is not, since the bar already draws
	 * the % in colour. Cyan is not used on this tab (#185, principle 4: cyan
	 * is what can be pressed). What sets an open-market trade apart is ink, not
	 * hue: the kind words of a market buy or sale are `--ink-body` at weight
	 * 500, every other kind's (scheduled plan, grant, transfer, other) a step
	 * quieter in `--ink-secondary` (owner, 2026-11-18; the cyan #263 drew there
	 * was removed the same day). And colour is never the only cue: the
	 * sign, the "Buy"/"Sell" word and the change bar's side of the centre rule
	 * all stay.
	 *
	 * ## The mark (#243)
	 *
	 * The insider sentence turns on a scheduled sale against a discretionary
	 * one, and in the table that was only a word. Each row now opens with
	 * `tradeMark`'s shape: a hollow ring for a scheduled-plan sale, a filled dot
	 * for any other sale (both loss) or a buy (gain), a neutral dash for a
	 * grant, a transfer or a word the feed used that we do not recognise. The
	 * words stay beside it.
	 *
	 * ## Width
	 *
	 * Measured against the tab, not the window (`container-type`), because the
	 * drawer's width is the window less the rails, and the rails come and go at
	 * their own breakpoints. Three layouts: every column; without the two least
	 * load-bearing (Relation and Held after; Shares held on the 13F register);
	 * and under 640px a row on two lines, `design/README.md` under Responsive.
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
	/*
	 * What the route answered: the whole record, or — for a reader without
	 * Meridian Plus — the free slice (#360, canvas screen 4b): the five
	 * largest holders, with the rest of the tab locked.
	 */
	const answer = $derived(ownership.answer(symbol));
	const free = $derived(answer && isPreview(answer) ? answer : undefined);

	/** What the lock card withholds, as the issue names it. */
	const LOCKED = ['Institutional ownership', 'Holders this quarter', 'Insider trades · 12M', 'Form 4 filings'];
	// No symbol is the terminal waiting to learn which one to open: a wait, not an answer.
	const pending = $derived(!symbol || ownership.pending(symbol));
	const settled = $derived(ownership.settled(symbol));
	// This symbol's failure, not the store's last one — see `Resource.failure`.
	const failure = $derived(ownership.failure(symbol));

	const trades = $derived(record?.trades ?? []);
	const shown = $derived(openMarketOnly ? trades.filter((t) => isDiscretionary(t.kind)) : trades);
	const holders = $derived(record?.holders ?? []);

	/** Named for the reader, not for the filing. The upstream's own word is kept in the title. */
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
		return staleAgainst(holder, answer?.modalFiling);
	}
</script>

<div class="tab">
	{#if failure && !answer && !pending}
		<ErrorPanel
			title="Ownership is unavailable"
			detail={failure.message}
			onretry={() => ownership.load(symbol, true)}
		/>
	{:else if free}
		<section class="free" aria-labelledby="free-holders">
			<div class="free-head">
				<h2 id="free-holders" class="free-label">
					Free · Institutional holders{free.holders.length >= PREVIEW_HOLDERS ? ', largest five' : ''}
				</h2>
				{#if free.modalFiling}
					<span class="free-when">13F filings, as of {monthDayYear(free.modalFiling)}</span>
				{/if}
			</div>
			{#if free.holders.length}
				<div class="top" role="table" aria-label="The largest institutional holders">
					<div class="top-row top-header" role="row">
						<span class="t-name" role="columnheader">Owner</span>
						<span class="t-num" role="columnheader">Shares held</span>
						<span class="t-num" role="columnheader">Change</span>
						<span class="t-num" role="columnheader">Value</span>
						<span class="t-date" role="columnheader">Filed</span>
					</div>
					{#each free.holders as h (h.name)}
						{@const sharesDir = changeDirection(h.sharesChange)}
						<div class="top-row" role="row">
							<span class="t-name" role="cell">{h.name}</span>
							<span class="t-num" role="cell">{shares(h.sharesHeld)}</span>
							<span class="t-num" role="cell" class:up={sharesDir === 'up'} class:down={sharesDir === 'down'}>
								{#if h.sharesChange === undefined}
									{NONE}
								{:else if h.sharesChange === 0}
									0
								{:else}
									{h.sharesChange >= 0 ? '+' : '−'}{shares(Math.abs(h.sharesChange))}
								{/if}
							</span>
							<span class="t-num" role="cell">{cap(h.value)}</span>
							<span class="t-date" role="cell" class:stale={isStale(h)}>
								{#if isStale(h)}<span class="stale-dot"></span>{/if}
								{monthDayYear(h.filed)}
							</span>
						</div>
					{/each}
				</div>
			{:else}
				<!-- None is an answer about the name, and the lock below never stands in for it. -->
				<p class="empty">No institutional holdings are on file for {symbol}.</p>
			{/if}
		</section>

		<PlusLock
			feature="ownership"
			question="Who else owns {symbol}, and who's been selling?"
			line="The whole register, how it moved this quarter, and every insider's Form 4 — with scheduled plan sales told apart from decisions."
		>
			{#snippet slice()}
				<div class="locked-grid">
					{#each LOCKED as label (label)}<LockedTile {label} />{/each}
				</div>
			{/snippet}
		</PlusLock>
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
			<!--
				Only a sell count or a sold figure takes the loss tone, and a
				bought one the gain tone; a count of trades is neither. An
				absent figure is an em dash, never a zero.
			-->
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

			<div class="register">
				<div class="filters">
					<div class="segmented" role="group" aria-label="Which transactions">
						<button
							class="target"
							aria-pressed={!openMarketOnly}
							class:active={!openMarketOnly}
							onclick={() => (terminal.ownershipOpenMarketOnly = false)}>All transactions</button
						>
						<button
							class="target"
							aria-pressed={openMarketOnly}
							class:active={openMarketOnly}
							onclick={() => (terminal.ownershipOpenMarketOnly = true)}>Open market only</button
						>
					</div>
					<span class="note">Form 4 filings · newest first</span>
				</div>

				<div class="table insider" role="table" aria-label="Insider transactions">
					<div class="row header" role="row">
						<span class="c-name" role="columnheader">Insider</span>
						<span class="c-relation" role="columnheader">Relation</span>
						<span class="c-date" role="columnheader">Date</span>
						<span class="c-kind" role="columnheader">Transaction</span>
						<span class="c-num" role="columnheader">Shares</span>
						<span class="c-num narrow" role="columnheader">Price</span>
						<span class="c-num wide" role="columnheader">Held after</span>
					</div>

					{#if pending && !record}
						{#each { length: 6 } as _, i (i)}
							<div class="row" role="row"><span class="c-fill"><Skeleton height="11px" /></span></div>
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
							<div class="row" role="row">
								<span class="c-name" role="cell">{titleCase(t.insider)}</span>
								<span class="c-relation" role="cell">{t.relation || NONE}</span>
								<span class="c-date" role="cell">{monthDayYear(t.date)}</span>
								<span class="c-kind" role="cell" title={t.type}>
									<TransactionMark mark={tradeMark(t.kind)} />
									<span class="kind-words" class:decision={isDiscretionary(t.kind)}
										>{KIND_LABEL[t.kind]}</span
									>
								</span>
								<span class="c-num" role="cell" class:up={dir === 'up'} class:down={dir === 'down'}
									>{shares(t.shares)}</span
								>
								<!--
									An em dash, never `$0.00`. A grant has no market price and the
									upstream reports zero for it; `positive()` in the source turns
									that into an absence so this renders as one.
								-->
								<span class="c-num narrow" role="cell" class:absent={t.price === undefined}
									>{t.price === undefined ? NONE : numOr(t.price)}</span
								>
								<span class="c-num wide" role="cell">{shares(t.heldAfter)}</span>
							</div>
						{/each}
					{/if}
				</div>

				<ul class="footnote">
					<li>
						Price is an em dash where the filing carried no market price — a grant did not trade,
						and reporting it at zero would put a figure under a column that means what it printed
						at.
					</li>
					<li>
						The counters above come from a separate upstream table and do not reconcile row for row
						with these filings.
					</li>
				</ul>
			</div>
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
						{:else if record.net === 0}
							0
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

			<div class="register">
				<div class="table institutional" role="table" aria-label="Institutional holders">
					<div class="row header" role="row">
						<span class="c-name" role="columnheader">Owner</span>
						<span class="c-date wide" role="columnheader">Filed</span>
						<span class="c-num wide" role="columnheader">Shares held</span>
						<span class="c-num" role="columnheader">Change</span>
						<span class="c-bar" aria-hidden="true"></span>
						<span class="c-num narrow" role="columnheader">%</span>
						<span class="c-num narrow" role="columnheader">Value</span>
					</div>

					{#if pending && !record}
						{#each { length: 6 } as _, i (i)}
							<div class="row" role="row"><span class="c-fill"><Skeleton height="11px" /></span></div>
						{/each}
					{:else if !holders.length}
						<p class="empty">
							{settled ? `No institutional holdings are on file for ${symbol}.` : ' '}
						</p>
					{:else}
						{#each holders as h (h.name)}
							{@const sharesDir = changeDirection(h.sharesChange)}
							<div class="row" role="row">
								<span class="c-name" role="cell">{h.name}</span>
								<!--
									Per row, not per panel. 13Fs are filed on each institution's own
									schedule, so a change measured to December is not the same
									quarter as one measured to June — the mark is what says which
									rows are not comparable with the rest.
								-->
								<span class="c-date wide" role="cell" class:stale={isStale(h)}>
									{#if isStale(h)}<span class="stale-dot"></span>{/if}
									{monthDayYear(h.filed)}
								</span>
								<span class="c-num wide" role="cell">{shares(h.sharesHeld)}</span>
								<span class="c-num" role="cell" class:up={sharesDir === 'up'} class:down={sharesDir === 'down'}>
									{#if h.sharesChange === undefined}
										{NONE}
									{:else if h.sharesChange === 0}
										<!-- A holder that did not move: a real zero, not "+—". -->
										0
									{:else}
										{h.sharesChange >= 0 ? '+' : '−'}{shares(Math.abs(h.sharesChange))}
									{/if}
								</span>
								<span class="c-bar" aria-hidden="true">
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
								<span class="c-num narrow" role="cell">{pctOr(h.changePct, 2)}</span>
								<span class="c-num narrow" role="cell">{cap(h.value)}</span>
							</div>
						{/each}
					{/if}
				</div>

				<ul class="footnote">
					<li>
						A 13F is filed per institution and they are not synchronised, so Filed travels with the
						row. A marked row is still reporting an earlier quarter than the rest of the register, and
						its change is not comparable with theirs.
					</li>
				</ul>
			</div>
		{/if}
	{/if}
</div>

<style>
	/* Measured against the tab, not the window: see "Width" above. */
	.tab {
		container: ownership / inline-size;
		display: flex;
		flex-direction: column;
		gap: 20px;
		min-height: 0;
		height: 100%;
		overflow-y: auto;
		padding: 20px;
	}

	/* The toggle, then the sentence beside it; the row wraps. */
	.head {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 14px 24px;
	}

	.segmented {
		flex: none;
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: var(--r-field);
		background: var(--raised);
		box-shadow: var(--island-ring);
	}

	.segmented button {
		height: 28px;
		padding: 0 11px;
		border-radius: var(--r-chip);
		font-size: var(--text-small);
		white-space: nowrap;
		color: var(--ink-secondary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.segmented button:hover {
		color: var(--ink-body);
	}

	.segmented button.active {
		background: var(--ink-hover);
		color: var(--ink-body);
		font-weight: 500;
	}

	.sentence {
		flex: 1 1 480px;
		max-width: 860px;
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-ownership-read);
		line-height: 1.3;
		text-wrap: pretty;
	}

	.sentence-loading {
		flex: 1 1 480px;
		padding-top: 6px;
	}

	/* Four raised cards; two across where four do not fit. */
	.tiles {
		flex: none;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr));
		gap: 8px;
	}

	.tile {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
		padding: 14px 16px;
		border-radius: var(--r-tile);
		background: var(--raised);
		box-shadow: var(--island-ring);
	}

	.label {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.value {
		font-family: var(--font-num);
		font-size: var(--text-ownership-figure);
		line-height: 1;
		color: var(--ink-body);
		overflow-wrap: anywhere;
	}

	.sub {
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.positions {
		flex: none;
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 8px 24px;
		padding: 0 4px;
	}

	/* The label and its holder count, the shares under them; on a phone the
	 * count takes its own line rather than breaking inside itself. */
	.position {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 3px 8px;
		min-width: 0;
	}

	.p-holders {
		white-space: nowrap;
	}

	.p-label {
		font-size: var(--text-row);
		color: var(--ink-body);
	}

	.p-holders {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.p-shares {
		font-family: var(--font-num);
		flex-basis: 100%;
		font-size: var(--text-body);
		color: var(--ink-value);
	}

	.register {
		flex: none;
		display: flex;
		flex-direction: column;
	}

	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		margin-bottom: 10px;
	}

	.note {
		margin-left: auto;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.table {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	/*
	 * The board's row: one grid a table, the header on the same template so
	 * it labels its cells, 40px a row, a rule above each.
	 */
	.row {
		display: grid;
		align-items: center;
		gap: 0 14px;
		min-height: 40px;
		padding: 0 12px;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-row);
		color: var(--ink-body);
	}

	.table.insider .row {
		grid-template-columns:
			minmax(120px, 1.6fr) minmax(70px, 0.7fr) calc(6.8 * var(--text-row))
			minmax(170px, 1.4fr) 76px 76px 84px;
	}

	.table.institutional .row {
		grid-template-columns:
			minmax(140px, 2fr) calc(8.4 * var(--text-row)) 96px 96px 56px 70px 76px;
	}

	.row.header {
		min-height: 0;
		padding-bottom: 8px;
		border-top: none;
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.c-fill {
		grid-column: 1 / -1;
	}

	.c-name {
		min-width: 0;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row.header .c-name {
		font-weight: inherit;
	}

	.c-relation {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink-secondary);
	}

	/* Sized with the type (6.8 and 8.4 of `--text-row`), since a date is the one
	 * cell here that must not wrap and its width is the text's. */
	.c-date {
		font-family: var(--font-num);
		font-size: var(--text-small);
		white-space: nowrap;
		color: var(--ink-secondary);
	}

	.row.header .c-date {
		font-size: inherit;
	}

	.c-date.stale,
	.t-date.stale {
		color: var(--ink-body);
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
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.kind-words {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink-secondary);
	}

	/* The type, by ink and weight, never hue: --up / --down stay on the figures. */
	.kind-words.decision {
		color: var(--ink-body);
		font-weight: 500;
	}

	.c-num {
		font-family: var(--font-num);
		text-align: right;
		white-space: nowrap;
	}

	.table.insider .c-num.wide {
		color: var(--ink-secondary);
	}

	.row.header .c-num {
		color: var(--ink-label);
	}

	.c-num.absent {
		color: var(--ink-label);
	}

	/*
	 * Direction twice: by position and by colour.
	 *
	 * The fill sits right of the centre rule for an addition and left for a
	 * trim, and takes `--up` or `--down` with it — a mark, not a background, so
	 * it is the one place the new colours fill rather than set text. Position
	 * is kept so colour is never the only cue; length still carries magnitude.
	 */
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
	 * declared after `.row`, `.value` and `.c-num` so it wins at their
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
		padding: 14px 12px;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-ui);
		color: var(--ink-secondary);
		max-width: 62ch;
		line-height: 1.5;
	}

	/* The footnote's points, one each, side by side where they fit. */
	.footnote {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
		gap: 10px 24px;
		margin: 14px 0 0;
		padding: 0;
		list-style: none;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.footnote li {
		padding-top: 10px;
		border-top: 1px solid var(--ink-rule-faint);
		text-wrap: pretty;
	}

	/* Under 880px the two least load-bearing columns go before anything wraps:
	 * Relation and Held after; on the 13F register, Shares held. */
	@container ownership (width < 880px) {
		.positions {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.c-relation,
		.c-num.wide {
			display: none;
		}

		.table.insider .row {
			grid-template-columns:
				minmax(120px, 1.6fr) calc(6.8 * var(--text-row)) minmax(150px, 1.4fr) 76px 76px;
		}

		.table.institutional .row {
			grid-template-columns: minmax(120px, 2fr) calc(8.4 * var(--text-row)) 96px 56px 70px 76px;
		}
	}

	/*
	 * Under 640px both registers become two-line rows.
	 *
	 * Even with the two columns above dropped, a filing row is ~560px of
	 * tracks against a 390px screen. So the row takes a second line instead
	 * of a wider one (`design/README.md`, Responsive): line one is who and how
	 * much, the two things the panel is opened for; line two is the
	 * qualifying detail. Nothing the desk layout carries is dropped except the
	 * change bar, which redraws the percentage beside it. The header row
	 * carries the identical template, so it keeps labelling the cells —
	 * `Insider / Shares` over the first line, `Transaction / Price / Date`
	 * over the second.
	 */
	@container ownership (width < 640px) {
		.sentence {
			font-size: var(--text-read-narrow);
		}

		.note {
			margin-left: 0;
			flex-basis: 100%;
		}

		.table.insider .row,
		.table.institutional .row {
			grid-template-columns: minmax(0, 1fr) auto auto;
			gap: 3px 8px;
			padding: 9px 4px;
		}

		.row.header {
			padding-top: 0;
			padding-bottom: 8px;
		}

		/* The owner wraps rather than ellipsis: a second line costs less than a
		 * cut name. */
		.c-name {
			white-space: normal;
			overflow-wrap: anywhere;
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

		/*
		 * Shares held comes back on the register: how much of the company an
		 * institution holds is the column the register exists for, and the
		 * freed line is where it goes.
		 */
		.table.institutional .c-name {
			grid-area: 1 / 1 / 2 / 3;
		}

		.table.institutional .c-num.wide {
			display: block;
			grid-area: 1 / 3;
		}

		/* The rest by position, because `%` and `Value` share a class and only
		 * their order tells them apart. Change is the line's first cell and the
		 * only figure set left. */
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

	/* The tab is its own container, so its padding follows the window. */
	@media (max-width: 767px) {
		.tab {
			gap: 16px;
			padding: 16px 12px;
		}
	}

	/* The free slice (#360): the five largest holders, then the lock card. */
	.free {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.free-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: 4px 16px;
	}

	.free-label {
		margin: 0;
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.free-when {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.top-row {
		display: grid;
		grid-template-columns: minmax(0, 2.4fr) repeat(3, minmax(0, 1fr)) minmax(0, 1.1fr);
		gap: 12px;
		align-items: baseline;
		padding: 11px 0;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-row);
		color: var(--ink-value);
	}

	.top-header {
		border-top: 0;
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.t-name {
		min-width: 0;
		overflow-wrap: anywhere;
		color: var(--ink-body);
	}

	.top-header .t-name {
		color: inherit;
	}

	.t-num,
	.t-date {
		font-family: var(--font-num);
		text-align: right;
		white-space: nowrap;
	}

	.top-header .t-num,
	.top-header .t-date {
		font-family: inherit;
	}

	.locked-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}

	/*
	 * A phone (#360, screen 8): each holder on two lines — the owner and the
	 * date filed, then the three figures under their heads — so no column
	 * runs off the edge.
	 */
	@container ownership (max-width: 559px) {
		.top-row {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) max-content;
			grid-template-areas:
				'name name date'
				'held change value';
			row-gap: 4px;
		}

		.top-row .t-name {
			grid-area: name;
		}

		.top-row .t-date {
			grid-area: date;
		}

		.top-row .t-num:nth-child(2) {
			grid-area: held;
			text-align: left;
		}

		.top-row .t-num:nth-child(3) {
			grid-area: change;
		}

		.top-row .t-num:nth-child(4) {
			grid-area: value;
		}
	}
</style>
