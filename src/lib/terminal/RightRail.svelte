<script lang="ts">
	import ArrowUpRight from 'phosphor-svelte/lib/ArrowUpRight';
	import type { SymbolView } from '$lib/data/view';
	import { direction, NONE, numOr, pct } from '$lib/domain/format';
	import { newsFeed } from '$lib/domain/news';
	import { sentiment } from '$lib/domain/sentiment';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import { crowd } from '$lib/state/crowd.svelte';
	import { social } from '$lib/state/social.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		record: CompanyRecord;
	}

	let { symbol, view, record }: Props = $props();

	const s = $derived(
		sentiment({
			view,
			crowd: crowd.get(symbol),
			fearGreed: tape.overview?.fearGreed,
			// The rail renders no chatter, but it reads the same resource anyway:
			// `get()` never starts a request, so this costs nothing, and building
			// the same object from different inputs than the drawer does is
			// exactly the drift this shared composition exists to prevent.
			social: social.get(symbol)
		})
	);

	/*
	 * The same news list the News tab reads.
	 *
	 * This rail used to call `news(symbol)` from the simulated dataset directly,
	 * so it showed written headlines even when the tab beside it showed the real
	 * wire — and it wrote `terminal.newsIndex` into an index space of four while
	 * the tab held up to forty. Clicking a rail item could select a different
	 * article than the one clicked. One feed for both fixes both faults.
	 */
	const items = $derived(newsFeed(symbol, record.news).items);

	/*
	 * These six rows are fed by three independent reads that settle at different
	 * times, so "still loading" is tracked per row rather than for the panel.
	 *
	 * Without it the rail printed six em dashes for the whole of a cold load,
	 * which is the one thing the dash is not allowed to mean here: it is this
	 * app's way of saying "we asked and there is none". A reader who glanced at
	 * a name during its first second would have been told it has no analyst
	 * coverage, no short interest and no listed options — and then watched all
	 * three appear.
	 */
	const companyPending = $derived(!record.settled);
	const crowdPending = $derived(!crowd.settled(symbol));
	const tapePending = $derived(!tape.settled);

	/*
	 * News has its own flag because it has its own TTL — ten minutes against the
	 * record's thirty — so `record.settled` can be true while the headlines are
	 * still on the wire.
	 *
	 * "Latest on AAPL" over an empty column said the same thing whether the
	 * request was in flight or the name has no coverage. It now says which.
	 */
	const newsPending = $derived(!record.newsSettled);
	const newsEmpty = $derived(record.newsSettled && items.length === 0);

	const summary = $derived([
		{
			k: 'Analyst consensus',
			v: s.consensus ?? NONE,
			tone: 'accent' as const,
			pending: companyPending
		},
		// Labelled market-wide: this is one index for the whole tape, not a
		// property of the symbol above it — and it arrives on the tape's own
		// schedule, so it is not gated on this symbol's record.
		{
			k: 'Fear / greed · mkt',
			v: s.fg === undefined ? NONE : `${s.fg} · ${s.fgLabel}`,
			tone: s.fgTone,
			pending: tapePending
		},
		{
			k: 'Retail crowd',
			v: s.bull === undefined ? NONE : `${s.bull.toFixed(0)}% bull`,
			tone: 'up' as const,
			pending: crowdPending
		},
		{
			k: 'Put / call',
			v: s.pcr === undefined ? NONE : `${numOr(s.pcr)} · ${s.pcrNote}`,
			tone: s.pcr === undefined ? ('plain' as const) : s.pcr > 1 ? ('down' as const) : ('up' as const),
			pending: companyPending
		},
		{ k: 'Short interest', v: s.shortInterest ?? NONE, tone: 'plain' as const, pending: companyPending },
		{ k: 'Implied vol', v: s.iv30 ?? NONE, tone: 'plain' as const, pending: companyPending }
	]);

	// The rail keeps its "Sentiment" title — it is a summary of that data — but
	// the data's tab is Signals, where it sits as the evidence under the board.
	function openSentiment() {
		terminal.selectTab('signals');
	}
</script>

<aside class="rail">
	<div class="head">
		<span class="section-label">Sentiment{symbol ? ` · ${symbol}` : ''}</span>
		<button class="open-tab" onclick={openSentiment}>
			Open tab <ArrowUpRight size={10} />
		</button>
	</div>

	<div class="summary">
		{#each summary as row (row.k)}
			<div class="line">
				<span class="k">{row.k}</span>
				{#if row.pending}
					<span class="v loading"><Skeleton width="58px" height="10px" /></span>
				{:else}
					<span class="v" data-tone={row.tone}>{row.v}</span>
				{/if}
			</div>
		{/each}
	</div>

	<div class="head bordered">
		<span class="section-label">Latest{symbol ? ` on ${symbol}` : ''}</span>
		<span class="hint">Newest first</span>
	</div>

	<div class="news">
		{#if newsPending}
			{#each Array.from({ length: 5 }, (_, i) => i) as i (i)}
				<div class="item placeholder">
					<Skeleton width="42%" height="9px" />
					<Skeleton width="94%" height="11px" />
					<Skeleton width="70%" height="11px" />
				</div>
			{/each}
		{:else if newsEmpty}
			<p class="none">No recent coverage for {symbol}.</p>
		{/if}

		{#each items as item, i (item.id)}
			<button
				class="item"
				class:selected={i === terminal.newsIndex && terminal.tab === 'news'}
				onclick={() => {
					terminal.newsIndex = i;
					terminal.selectTab('news');
				}}
			>
				<span class="meta">
					{#if item.tag}
						<span class="tag">{item.tag}</span>
					{/if}
					<span class="source">{item.source} · {item.age}</span>
					<!-- Only present on written items; the wire carries no
					     price-move-since-publication figure and inventing one is
					     what this migration is removing. -->
					{#if item.move !== undefined}
						<span class="move" data-dir={direction(item.move)}>{pct(item.move, 1)}</span>
					{/if}
				</span>
				<span class="title">{item.title}</span>
				{#if item.snippet}<span class="snippet">{item.snippet}</span>{/if}
			</button>
		{/each}
	</div>
</aside>

<style>
	.rail {
		width: var(--right-rail-w);
		flex: none;
		border-left: 1px solid var(--ink-rule);
		display: flex;
		flex-direction: column;
		min-height: 0;
	}

	.head {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px 6px;
	}

	.bordered {
		border-top: 1px solid var(--ink-rule-soft);
		margin-top: 4px;
	}

	.open-tab {
		display: flex;
		align-items: center;
		gap: 3px;
		font-size: var(--text-label);
		color: var(--accent);
	}

	.hint {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.summary {
		flex: none;
		padding: 0 12px 8px;
	}

	.line {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 5px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
		font-size: var(--text-row);
	}

	.k {
		color: var(--ink-tertiary);
	}

	/* Keeps the placeholder on the text baseline the value would have used, so
	   rows don't shift height as each read lands. */
	.v.loading {
		display: flex;
		align-items: center;
	}

	.v[data-tone='accent'] {
		color: var(--accent-text);
	}

	.v[data-tone='up'] {
		color: var(--up);
	}

	.v[data-tone='down'] {
		color: var(--down);
	}

	.v[data-tone='neutral'],
	.v[data-tone='plain'] {
		color: var(--ink-body);
	}

	.news {
		flex: 1;
		overflow: auto;
		min-height: 0;
	}

	.item {
		display: flex;
		flex-direction: column;
		gap: 3px;
		width: 100%;
		text-align: left;
		padding: 8px 12px;
		border-bottom: 1px solid var(--ink-rule-soft);
		border-left: 2px solid transparent;
		transition: background var(--dur-hover) var(--ease);
	}

	.item:hover {
		background: rgb(var(--accent-rgb) / 0.07);
	}

	.item.selected {
		border-left-color: var(--accent);
		background: var(--accent-hover);
	}

	/* Shares `.item`'s box so the column doesn't reflow when headlines land, but
	   takes no hover — there is nothing to click yet. */
	.item.placeholder {
		gap: 5px;
	}

	.item.placeholder:hover {
		background: none;
	}

	/* An absence, stated. Reads as an answer rather than an error. */
	.none {
		margin: 0;
		padding: 10px 12px;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.meta {
		display: flex;
		align-items: center;
		gap: 7px;
	}

	.tag {
		font-size: var(--text-tag);
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		padding: 1px 5px;
		border-radius: var(--r-pill);
		color: rgb(var(--ink) / 0.75);
		background: rgb(var(--ink) / 0.12);
		white-space: nowrap;
	}

	.source {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.move {
		margin-left: auto;
		font-size: var(--text-label);
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	.title {
		font-size: var(--text-ui);
		line-height: 1.3;
		text-wrap: pretty;
	}

	.snippet {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
		line-height: 1.4;
		text-wrap: pretty;
	}
</style>
