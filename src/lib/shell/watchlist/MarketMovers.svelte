<script lang="ts">
	import { pctOr } from '$lib/domain/format';
	import { closeTag } from '$lib/domain/session';
	import { MAP_UNIVERSE } from '$lib/data/api';
	import { tape } from '$lib/state/tape.svelte';

	/*
	 * The real movers, from the map's own rows.
	 *
	 * This used to rank `quotesOf(COVERED)` — the thirteen names in the fixture —
	 * and call the result "Market movers". It was the biggest mover *of thirteen
	 * hand-picked symbols*, which is not a fact about the market.
	 *
	 * It ranks the S&P 500 the map draws, by the same last-session move, so the
	 * rail and the map cannot disagree about who led. The label says both
	 * things: which index, and — outside the session — which session's close,
	 * because a "gainer" at six in the morning is yesterday's. A name with no
	 * established move is neither a gainer nor a loser and is left out.
	 */
	const names = $derived(
		(tape.overview?.sectors.flatMap((sector) => sector.names) ?? []).filter(
			(n): n is typeof n & { pct: number } => n.pct !== undefined
		)
	);
	const ranked = $derived(names.toSorted((a, b) => b.pct - a.pct));
	const tag = $derived(closeTag(tape.overview?.session, tape.overview?.lastSession));
	const gainers = $derived(ranked.slice(0, 5));
	const losers = $derived(ranked.slice(-5).reverse());
</script>

<div class="movers">
	<!-- "Movers" is said by the two columns under it; the room goes to which
	     index and which session, which are the things that could be wrong. -->
	<div class="section-label heading">{tag ? `${MAP_UNIVERSE} · ${tag}` : `${MAP_UNIVERSE} movers`}</div>

	<div class="cols">
		<div class="col">
			<span class="col-label" data-dir="up">GAINERS</span>
			{#each gainers as row (row.symbol)}
				<div class="line">
					<span>{row.symbol}</span>
					<span data-dir="up">{pctOr(row.pct)}</span>
				</div>
			{/each}
		</div>

		<div class="col">
			<span class="col-label" data-dir="down">LOSERS</span>
			{#each losers as row (row.symbol)}
				<div class="line">
					<span>{row.symbol}</span>
					<span data-dir="down">{pctOr(row.pct)}</span>
				</div>
			{/each}
		</div>
	</div>
</div>

<style>
	.movers {
		flex: none;
		border-top: 1px solid var(--ink-rule);
	}

	.heading {
		padding: 7px 10px 4px;
	}

	.cols {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0 8px;
		padding: 0 10px 9px;
	}

	.col {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.col-label {
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
	}

	.line {
		display: flex;
		justify-content: space-between;
		font-size: var(--text-small);
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}
</style>
