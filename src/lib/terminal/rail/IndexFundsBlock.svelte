<script module lang="ts">
	/** Each mount holds the funds under an owner of its own — see `live.hold`. */
	let mounts = 0;
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { closeBefore, withLatest } from '$lib/domain/chart';
	import { NONE, numOr, pctOr } from '$lib/domain/format';
	import { contextTag, dashForNoLine, linesCaption, sparkline } from '$lib/domain/relative';
	import { isExtended, isRegularSession, moveBasis } from '$lib/domain/session';
	import { bars } from '$lib/state/bars.svelte';
	import { INDEX_SYMBOLS, indexFunds } from '$lib/state/indexFunds.svelte';
	import { live } from '$lib/state/live.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import Sparkline from './Sparkline.svelte';

	/*
	 * The four index funds, as an island: what the market did today. One
	 * implementation for both places it is drawn — the right rail from 1600,
	 * under the watchlist below it (#204) — so the two cannot differ. Its
	 * figures are `state/indexFunds.svelte.ts`'s, which the top bar's strip
	 * reads too (#203); the session's line and the caption are this block's
	 * alone.
	 */

	interface Props {
		/**
		 * Opens a fund. The watchlist rail passes its own, which replaces the
		 * history entry only on the terminal and closes the overlay below 1280;
		 * the right rail, only ever on the terminal, takes the default.
		 */
		onopen?: (symbol: string) => void;
	}

	let { onopen = open }: Props = $props();

	const owner = `index-funds-${++mounts}`;

	/*
	 * On the price poll for as long as the block is mounted, and off when it
	 * is not. `hold` rather than `track`, because `untrack` takes a symbol off
	 * whoever put it there: releasing SPY must not stop pricing SPY as the
	 * open name.
	 */
	$effect(() => {
		indexFunds.hold(owner);
		return () => indexFunds.release(owner);
	});

	/*
	 * Kicking off fetches, idempotent and TTL-gated. Reading the tape's stamp
	 * re-asks for the sparklines on each tape poll, so they follow the session
	 * the way the map does — once a minute per fund at most, which is the `1D`
	 * bars' own TTL.
	 */
	$effect(() => {
		void tape.overview?.at;
		for (const symbol of INDEX_SYMBOLS) bars.load(symbol, '1D');
	});

	const session = $derived(tape.overview?.session);
	const tag = $derived(contextTag(session));

	// Nasdaq's own market status, the gate the price chart folds the live price
	// in under — so a sparkline and the chart of the same fund agree.
	const marketOpen = $derived(isRegularSession(tape.overview?.status, tape.overview?.session));

	const rows = $derived(
		indexFunds.rows.map((row) => {
			const intraday = withLatest(bars.get(row.symbol, '1D'), live.get(row.symbol), '1D', marketOpen);
			return {
				...row,
				spark: sparkline(intraday, closeBefore(bars.daily(row.symbol), intraday)),
				sparkPending: !bars.settled(row.symbol, '1D')
			};
		})
	);

	/*
	 * Outside the session a quote's move runs from the last close and the `1D`
	 * line is the regular session alone, as on the chart — so the caption says
	 * both, in the screener's words for the move; with no line drawn it says
	 * when the lines start, not that they are the session's only.
	 */
	const drawn = $derived(rows.some((r) => r.spark));

	const basis = $derived(
		session && session !== 'regular'
			? `Chg % is ${isExtended(session) ? 'the move since the last close' : moveBasis(session)}; ${linesCaption(drawn)}.`
			: undefined
	);

	function open(target: string) {
		selection.select(target);
		goto(`/terminal/${target}`, { replaceState: true, noScroll: true, keepFocus: true });
	}
</script>

<section class="block island index-funds" aria-label="Index funds">
	<div class="head">
		<span class="section-label"
			>Index funds{#if tag}{' '}·{' '}<span class="tag">{tag}</span>{/if}</span
		>
	</div>

	{#if indexFunds.failed}
		<ErrorPanel
			title="Index funds unavailable"
			detail={live.error ?? 'The price feed answered with nothing for these funds.'}
			onretry={() => void live.refresh()}
		/>
	{:else}
		{#each rows as row (row.symbol)}
			<button class="fund" onclick={() => onopen(row.symbol)}>
				<span class="ident">
					<span class="symbol">{row.symbol}</span>
					<span class="sub">{row.index} fund</span>
				</span>
				<span class="spark-cell">
					{#if row.sparkPending}
						<Skeleton width="100%" height="14px" />
					{:else if row.spark}
						<Sparkline spark={row.spark} />
					{:else if dashForNoLine(session)}
						<span class="none">{NONE}</span>
					{/if}
				</span>
				<span class="figures">
					{#if row.pending}
						<span class="last loading"><Skeleton width="44px" height="9px" /></span>
						<span class="pct loading"><Skeleton width="36px" height="9px" /></span>
					{:else}
						{#key row.tick?.seq}
							<span class="last tick-flash" data-tick={row.tick?.dir}>{numOr(row.px)}</span>
						{/key}
						<span class="pct" data-dir={row.dir}
							>{pctOr(row.pct)}</span
						>
					{/if}
				</span>
			</button>
		{/each}
		{#if basis}<p class="caption">{basis}</p>{/if}
	{/if}
</section>

<style>
	.block {
		flex: none;
		padding-bottom: 8px;
		overflow: clip;
	}

	.head {
		display: flex;
		align-items: center;
		padding: 8px 12px 6px;
	}

	/*
	 * A fund is its name, its session's line and its figures, the price over
	 * the move (#204's board), so the four fit the watchlist's 248px as well
	 * as the right rail's 300 without cutting "Russell 2000 fund" short.
	 */
	.fund {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 56px auto;
		gap: 0 8px;
		align-items: center;
		width: 100%;
		min-height: 42px;
		padding: 4px 10px 4px 12px;
		text-align: left;
		border-bottom: 1px solid var(--ink-rule-faint);
		transition: background var(--dur-hover) var(--ease);
	}

	.fund:hover {
		background: var(--accent-hover);
	}

	.ident {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.tag {
		white-space: nowrap;
	}

	.symbol {
		font-size: var(--text-ui);
		font-weight: 600;
		letter-spacing: 0.01em;
	}

	.sub {
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.spark-cell {
		height: 20px;
		display: flex;
		align-items: center;
	}

	.none {
		width: 100%;
		text-align: center;
		color: var(--ink-tertiary);
		font-size: var(--text-row);
	}

	/* Wide enough for "−10.71%", so the four lines start on one edge. */
	.figures {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 4px;
		min-width: 7.5ch;
		font-family: var(--font-num);
		line-height: 1;
		white-space: nowrap;
	}

	.last {
		font-size: var(--text-figure);
	}

	.pct {
		font-size: var(--text-small);
	}

	.loading {
		display: flex;
		align-items: center;
	}

	[data-dir='up'] {
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
	}

	.caption {
		margin: 0;
		padding: 6px 12px 0;
		font-size: var(--text-caption);
		line-height: 1.4;
		color: var(--ink-caption-dim);
	}
</style>
