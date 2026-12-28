<script lang="ts">
	import { pctOr } from '$lib/domain/format';
	import { closeTag } from '$lib/domain/session';
	import { MAP_UNIVERSE } from '$lib/data/api';
	import { tape } from '$lib/state/tape.svelte';

	let { onselect }: { onselect: (symbol: string) => void } = $props();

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

<section class="movers island" aria-label="{MAP_UNIVERSE} movers">
	<!-- "Movers" is said by the two columns under it; the room goes to which
	     index and which session, which are the things that could be wrong. -->
	<a class="section-label heading" href="/map">
		{tag ? `${MAP_UNIVERSE} · ${tag}` : `${MAP_UNIVERSE} movers`}
		<span class="more" aria-hidden="true">→</span>
	</a>

	<div class="cols">
		<div class="col">
			<span class="col-label" data-dir="up">Gainers</span>
			{#each gainers as row (row.symbol)}
				<button class="line" onclick={() => onselect(row.symbol)}>
					<span>{row.symbol}</span>
					<span class="pct" data-dir="up">{pctOr(row.pct)}</span>
				</button>
			{/each}
		</div>

		<div class="col">
			<span class="col-label" data-dir="down">Losers</span>
			{#each losers as row (row.symbol)}
				<button class="line" onclick={() => onselect(row.symbol)}>
					<span>{row.symbol}</span>
					<span class="pct" data-dir="down">{pctOr(row.pct)}</span>
				</button>
			{/each}
		</div>
	</div>
</section>

<style>
	/* Recessed chrome section, last in the rail's column (#204, #484). */
	.movers {
		flex: none;
		background: var(--panel-chrome);
	}

	/* The heading and each line are a target's height and no more (#189):
	   at 14px with 3px between them, five lines took a press over 17px each,
	   and a desk's 24 needs the pitch as well as the line. */
	.heading {
		display: flex;
		justify-content: space-between;
		align-items: center;
		min-height: var(--target);
		padding: 4px 12px 2px;
		text-decoration: none;
		transition: background var(--dur-hover) var(--ease);
	}

	.heading:hover {
		background: var(--surface-hover);
	}

	.more {
		color: var(--ink-secondary);
	}

	.heading:hover .more {
		color: var(--ink-body);
	}

	.cols {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0 8px;
		padding: 0 12px 10px;
	}

	.col {
		display: flex;
		flex-direction: column;
	}

	.col-label {
		font-family: var(--font-num);
		font-size: var(--text-micro);
	}

	.line {
		display: flex;
		justify-content: space-between;
		align-items: center;
		min-height: var(--target);
		font-size: var(--text-small);
		text-align: left;
		transition: background var(--dur-hover) var(--ease);
	}

	.pct {
		font-family: var(--font-num);
	}

	.line:hover {
		background: var(--surface-hover);
	}

	[data-dir='up'] {
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
	}
</style>
