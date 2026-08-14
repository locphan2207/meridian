<script lang="ts">
	import Plus from 'phosphor-svelte/lib/Plus';
	import X from 'phosphor-svelte/lib/X';
	import type { SymbolView } from '$lib/data/view';
	import { direction, NONE, numOr, pctOr } from '$lib/domain/format';
	import { rangeMarker } from '$lib/domain/quote';

	interface Props {
		quote: SymbolView;
		onkeep: (symbol: string) => void;
		ondismiss: () => void;
	}

	let { quote, onkeep, ondismiss }: Props = $props();

	const dir = $derived(quote.pct === undefined ? undefined : direction(quote.pct));
	const dayPos = $derived(rangeMarker(quote));
</script>

<!--
	Provisional by construction: browsing pins the open symbol here, and only
	"Keep on watchlist" commits it to the list. Nothing else writes to the rail.
-->
<div class="viewing">
	<div class="eyebrow">
		<span class="label">Viewing</span>
		<span class="rule"></span>
		<button class="dismiss" aria-label="Stop viewing {quote.symbol}" onclick={ondismiss}>
			<X size={11} />
		</button>
	</div>

	<!-- Dimmed as a whole: these values are real, but this row isn't yours yet. -->
	<div class="body">
		<div class="grid">
			<span class="ident">
				<span class="symbol">{quote.symbol}</span>
				<span class="name">{quote.name ?? ''}</span>
			</span>
			<span class="last">{numOr(quote.px)}</span>
			<span class="pct" data-dir={dir}>{pctOr(quote.pct)}</span>
		</div>

		<span class="track">
			{#if dayPos !== undefined}
				<span class="marker" data-dir={dir} style:left="{dayPos}%"></span>
			{/if}
		</span>
	</div>

	<button class="keep" onclick={() => onkeep(quote.symbol)}>
		<Plus size={11} />Keep on watchlist
	</button>
</div>

<style>
	.viewing {
		padding: 6px 10px 7px;
		border-bottom: 1px solid var(--ink-rule-faint);
		/* Dashed, not solid: the selected-row rail is a commitment, this isn't. */
		border-left: 2px dashed var(--accent);
		background: rgb(var(--accent-rgb) / 0.05);
	}

	.eyebrow {
		display: flex;
		align-items: center;
		gap: 6px;
		padding-bottom: 4px;
	}

	.label {
		font-size: 8.5px;
		font-weight: 600;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--accent);
	}

	.rule {
		flex: 1;
		height: 1px;
		background: rgb(var(--accent-rgb) / 0.25);
	}

	.dismiss {
		display: grid;
		place-items: center;
		opacity: 0.35;
		transition: opacity var(--dur-hover) var(--ease);
	}

	.dismiss:hover {
		opacity: 1;
	}

	.body {
		opacity: 0.78;
	}

	.grid {
		display: grid;
		grid-template-columns: 1fr 62px 52px;
		gap: 0 6px;
		align-items: center;
	}

	.ident {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.symbol {
		font-size: var(--text-ui);
		font-weight: 600;
		letter-spacing: 0.01em;
	}

	.name {
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.last {
		font-size: 12px;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	.pct {
		font-size: var(--text-row);
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	.track {
		display: block;
		position: relative;
		margin-top: 5px;
		height: 3px;
		border-radius: 2px;
		background: rgb(var(--ink) / 0.13);
	}

	.marker {
		position: absolute;
		display: block;
		top: -1px;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		transform: translateX(-50%);
	}

	.marker[data-dir='up'] {
		background: var(--up);
	}

	.marker[data-dir='down'] {
		background: var(--down);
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
		font-size: 11px;
		font-weight: 600;
		transition: background var(--dur-hover) var(--ease);
	}

	.keep:hover {
		background: var(--accent-chip);
	}

	/* 1280–1599: the rail narrows and drops the company name, as the rows do. */
	@media (max-width: 1599px) and (min-width: 1280px) {
		.name {
			display: none;
		}

		.grid {
			grid-template-columns: 1fr 52px 46px;
		}
	}
</style>
