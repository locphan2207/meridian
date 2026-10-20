<script lang="ts">
	import type { SymbolView } from '$lib/data/view';
	import { NONE, numOr, pctOr } from '$lib/domain/format';
	import { statistics } from '$lib/domain/quote';
	import type { Sentiment } from '$lib/domain/sentiment';
	import type { Read } from '$lib/domain/theRead';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import { crowd } from '$lib/state/crowd.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import SignalPill from '$lib/ui/SignalPill.svelte';
	import StatGrid from './StatGrid.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		record: CompanyRecord;
		s: Sentiment;
		read: Read;
		/**
		 * The checks are still waiting on their inputs.
		 *
		 * This board is the one place where a loading state and a real answer were
		 * indistinguishable in the output. Every check legitimately returns
		 * `ABSENT` when its input is missing — a name with no options has no
		 * positioning check, and that is a true reading worth showing. But a
		 * symbol whose reads are still in flight has *all* its inputs missing, so
		 * it produced the identical board: seven ABSENT pills and "No data for
		 * this name", a confident verdict on a question nobody had finished
		 * asking, replaced about a second later by five real verdicts.
		 *
		 * Passed in rather than derived here so this board and the conviction
		 * meter above it are answering from the same flag.
		 */
		boardPending: boolean;
	}

	let { symbol, view, record, s, read, boardPending }: Props = $props();

	const stats = $derived(statistics(view, record));
	const hasTarget = $derived(s.ptAvg !== undefined);

	// The buzz histogram and the target scale are fed by one read each, so they
	// are gated on that read rather than on the board's three.
	const crowdPending = $derived(!crowd.settled(symbol));
	const targetPending = $derived(!record.settled);
</script>

<div class="columns">
	<div class="col">
		<span class="section-label">Signal board</span>
		<!--
			The verdicts land in check order, on the conviction meter's beat.

			`--stagger` is the same token the meter reads, and the row's index is
			the same index, so the third cell filling and the third pill appearing
			happen on the same frame. That is not decoration: the meter and this
			board are two renderings of one `read()`, and the product's rule for
			that pair is that they can never disagree. Landing together is that
			agreement made visible — an answer arriving, rather than two panels
			updating near each other.

			The row keeps its own opacity throughout; only the three settled
			children fade. The names are known before the verdicts are and stay put,
			so nothing here moves or reflows — a figure's *arrival* is animated, its
			position is not.

			It fires per symbol rather than per poll for free: `boardPending` is
			three symbol-scoped reads, so choosing a name recreates these elements
			and a background refresh of an already-settled name does not.
		-->
		<div class="board">
			{#each read.checks as check, i (check.name)}
				<div class="signal" style:--i={i}>
					<span class="name">{check.name}</span>
					{#if boardPending}
						<!-- The check's *name* is known before its inputs are — the board
						     always runs the same seven — so the labels stay and only the
						     verdict and the figure are withheld. -->
						<Skeleton width="52px" height="14px" radius="var(--r-pill)" />
						<span class="detail"><Skeleton width="76%" height="9px" /></span>
						<span class="value loading"><Skeleton width="40px" height="9px" /></span>
					{:else}
						<span class="verdict settled"><SignalPill verdict={check.verdict} /></span>
						<span class="detail settled">{check.detail}</span>
						<span class="value settled">{check.value}</span>
					{/if}
				</div>
			{/each}
		</div>
	</div>

	<div class="col">
		<!-- Hours, not days. The label used to read "14d" over a seeded random
		     series with a fabricated "peak Jul 2x" caption. The real source pages
		     thirty messages at a time, so an active name covers a few hours of
		     chatter — `buzzWindow` states whatever window was actually sampled
		     rather than asserting a fortnight. -->
		<span class="section-label">Social buzz{s.buzzWindow ? ` · ${s.buzzWindow}` : ''}</span>

		{#if crowdPending}
			<!-- Bars pulse rather than shimmer; a row of them reads as a histogram
			     waiting rather than as a histogram of zeros. -->
			<div class="buzz">
				{#each Array.from({ length: 14 }, (_, i) => i) as i (i)}
					<Skeleton width="100%" height="{28 + ((i * 37) % 55)}%" radius="2px" variant="bar" />
				{/each}
			</div>
			<div class="buzz-legend"><span>oldest</span><span></span><span>now</span></div>
		{:else if s.buzz.length}
			<div class="buzz">
				{#each s.buzz as bar, i (i)}
					<span class="bar" class:recent={bar.recent} style:height="{bar.height}%"></span>
				{/each}
			</div>
			<div class="buzz-legend">
				<span>oldest</span>
				<span>{s.buzzDelta ?? ''}</span>
				<span>now</span>
			</div>
		{:else}
			<p class="none">No messages sampled for this name.</p>
		{/if}

		<span class="section-label target-label">12-month target</span>
		{#if targetPending}
			<Skeleton width="100%" height="16px" />
			<div class="scale-legend">
				<Skeleton width="32px" height="9px" />
				<Skeleton width="110px" height="9px" />
				<Skeleton width="32px" height="9px" />
			</div>
		{:else if hasTarget}
			<div class="scale">
				<span class="track"></span>
				{#if s.avgPct !== undefined}<span class="avg" style:left="{s.avgPct}%"></span>{/if}
				{#if s.nowPct !== undefined}<span class="now" style:left="{s.nowPct}%"></span>{/if}
			</div>
			<div class="scale-legend">
				<span>{numOr(s.ptLo, 0)}</span>
				<span class="avg-text">
					avg {numOr(s.ptAvg, 0)}{s.upside === undefined ? '' : ` · ${pctOr(s.upside, 1)} upside`}
				</span>
				<span>{numOr(s.ptHi, 0)}</span>
			</div>
		{:else}
			<p class="none">No published price target.</p>
		{/if}
	</div>

	<div class="col">
		<StatGrid
			title="Key statistics"
			stats={stats.slice(0, 10)}
			columns={1}
			pending={!record.settled}
		/>
	</div>
</div>

<style>
	.columns {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: grid;
		grid-template-columns: 1.15fr 1fr 0.95fr;
	}

	.col {
		padding: 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.col + .col {
		border-left: 1px solid var(--ink-rule-soft);
	}

	.board {
		display: flex;
		flex-direction: column;
	}

	.signal {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 2px 10px;
		padding: 7px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
		align-items: center;
	}

	/* Opacity only. The grid places these three the moment they exist, so there
	   is nothing to slide in from — and a verdict that travelled to its cell
	   would be a figure moving, which the design does not allow. */
	.settled {
		animation: settle var(--dur-view) var(--ease) backwards;
		animation-delay: calc(var(--stagger) * var(--i));
	}

	@keyframes settle {
		from {
			opacity: 0;
		}
	}

	/* The row is already in place and the delay is the whole mechanism, so
	   dropping the animation is enough — there is no position to restore. */
	@media (prefers-reduced-motion: reduce) {
		.settled {
			animation: none;
		}
	}

	/* `SignalPill` sets `justify-self: start` on itself, which stops working the
	   moment it is no longer the grid item — this span is. The rule stays on the
	   pill as well rather than moving: the screener's rows still place it
	   directly, and it is the grid item there. */
	.verdict {
		justify-self: start;
	}

	.name {
		font-size: var(--text-figure);
	}

	.detail {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.value {
		font-size: var(--text-caption);
		text-align: right;
		color: var(--ink-secondary);
	}

	/* `text-align` does not move a block child; push it to the right edge the
	   figure would have occupied. */
	.value.loading {
		display: flex;
		justify-content: flex-end;
		align-items: center;
	}

	.buzz {
		display: flex;
		align-items: flex-end;
		gap: 3px;
		height: 64px;
	}

	.bar {
		flex: 1;
		border-radius: 2px;
		display: block;
		background: rgb(var(--accent-rgb) / 0.4);
	}

	.bar.recent {
		background: var(--accent);
	}

	.buzz-legend,
	.scale-legend {
		display: flex;
		justify-content: space-between;
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.target-label {
		margin-top: 8px;
	}

	.scale {
		position: relative;
		height: 16px;
	}

	.track {
		position: absolute;
		left: 0;
		right: 0;
		top: 7px;
		height: 2px;
		background: rgb(var(--ink) / 0.14);
		display: block;
	}

	.avg {
		position: absolute;
		top: 0;
		width: 2px;
		height: 16px;
		background: var(--accent);
		display: block;
	}

	.now {
		position: absolute;
		top: 2px;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--ink-body);
		transform: translateX(-50%);
		display: block;
		box-shadow: 0 0 0 3px var(--panel);
	}

	.avg-text {
		color: var(--ink-tertiary);
	}

	/* Below 768 the drawer's columns stack into one. */
	@media (max-width: 767px) {
		.columns {
			grid-template-columns: 1fr;
		}

		.col + .col {
			border-left: none;
			border-top: 1px solid var(--ink-rule-soft);
		}
	}

	/* An absence, stated. Reads as an answer rather than an error. */
	.none {
		margin: 0;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}
</style>
