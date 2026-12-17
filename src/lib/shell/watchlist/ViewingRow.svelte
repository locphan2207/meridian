<script lang="ts">
	import Plus from 'phosphor-svelte/lib/Plus';
	import X from 'phosphor-svelte/lib/X';
	import type { SymbolView } from '$lib/data/view';
	import { direction, NONE, numOr, pctOr } from '$lib/domain/format';
	import type { Tick } from '$lib/state/live.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		quote: SymbolView;
		/**
		 * No snapshot for this symbol yet — see `WatchlistRow`.
		 *
		 * This row is pending more often than any other in the rail: it exists
		 * precisely when someone has just navigated to an off-list name, so its
		 * first paint is always ahead of that name's first snapshot.
		 */
		pending?: boolean;
		/** This row's last price change — see `WatchlistRow`. */
		tick?: Tick;
		/** The list on show, as "Keep on …" says it (`listPhrase`). */
		list?: string;
		onkeep: (symbol: string) => void;
		ondismiss: () => void;
	}

	let { quote, pending = false, tick, list = 'watchlist', onkeep, ondismiss }: Props = $props();

	const dir = $derived(quote.pct === undefined ? undefined : direction(quote.pct));
</script>

<!--
	Provisional by construction: browsing pins the open symbol here, and only
	"Keep on <list>" commits it to the list on show. Nothing else writes to the rail.
-->
<div class="viewing">
	<div class="eyebrow">
		<span class="label">Viewing</span>
		<span class="rule"></span>
		<button class="dismiss target" aria-label="Stop viewing {quote.symbol}" onclick={ondismiss}>
			<X size={11} />
		</button>
	</div>

	<!-- Dimmed as a whole: these values are real, but this row isn't yours yet. -->
	<div class="body">
		<div class="grid">
			<span class="ident" title={quote.name ? `${quote.symbol} · ${quote.name}` : quote.symbol}>
				<span class="symbol">{quote.symbol}</span>
			</span>
			<span class="figures">
				{#if pending}
					<span class="last loading"><Skeleton width="42px" height="9px" /></span>
					<span class="pct loading"><Skeleton width="34px" height="9px" /></span>
				{:else}
					{#key tick?.seq}
						<span class="last tick-flash" data-tick={tick?.dir}>{numOr(quote.px)}</span>
					{/key}
					<span class="pct" data-dir={dir}>{pctOr(quote.pct)}</span>
				{/if}
			</span>
		</div>
	</div>

	<button class="keep" onclick={() => onkeep(quote.symbol)}>
		<Plus size={11} /><span class="keep-on">Keep on {list}</span>
	</button>
</div>

<style>
	.viewing {
		margin-bottom: 4px;
		/* 10px above and none under the eyebrow, not 6 and 4: the rail's scroller
		   clips the dismiss's 24px hit area, so its centre needs 12px of room
		   above it. The row's height is the same. */
		padding: 10px 10px 7px;
		/* Dashed, not solid: the selected-row rail is a commitment, this isn't. */
		border-left: 2px dashed var(--accent);
		background: rgb(var(--accent-rgb) / 0.05);
	}

	.eyebrow {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.label {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.rule {
		flex: 1;
		height: 1px;
		background: rgb(var(--accent-rgb) / 0.25);
	}

	.dismiss {
		/* Over `.body`, whose opacity makes it a layer of its own that would
		   otherwise paint across the lower half of the hit area. */
		z-index: 1;
		display: grid;
		place-items: center;
		opacity: 0.35;
		transition: opacity var(--dur-hover) var(--ease);
	}

	.dismiss:hover {
		opacity: 1;
	}

	/* 0.85, not 0.78 (#317): at 0.78 `--down-text` over this row's wash is 4.29:1,
	   under AA's 4.5. 0.85 is 4.88 down and 7.25 up, and still quieter than a
	   selected row's full ink. */
	.body {
		opacity: 0.85;
	}

	/* The watchlist row's layout (#204): the symbol at 14px, the price over
	   the move against the right edge. */
	.grid {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 30px;
	}

	.ident {
		flex: 1;
		min-width: 0;
		line-height: 1;
	}

	.symbol {
		font-size: var(--text-control);
		font-weight: 600;
		letter-spacing: 0.01em;
	}

	.figures {
		flex: none;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 6px;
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

	.keep {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		width: 100%;
		height: 24px;
		margin-top: 7px;
		border: 1px solid var(--accent);
		border-radius: var(--r-chip);
		color: var(--accent);
		font-size: var(--text-small);
		font-weight: 600;
		transition: background var(--dur-hover) var(--ease);
	}

	.keep-on {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.keep:hover {
		background: var(--accent-chip);
	}

	/* The one size under the ladder's bottom step, and lifted it is still
	 * 10.5px — under the 11px floor. So wherever the type is lifted, below
	 * 1024, it takes the bottom step itself, which is 11 there. */
	@media (max-width: 1023px) {
		.label {
			font-size: var(--text-tag);
		}
	}
</style>
