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

	let side = $state<'gainers' | 'losers'>('gainers');
	const rows = $derived(side === 'gainers' ? gainers : losers);
	const dir = $derived<'up' | 'down'>(side === 'gainers' ? 'up' : 'down');
</script>

<section class="movers island" aria-label="{MAP_UNIVERSE} movers">
	<!-- The heading names the index and session; the segmented toggle below
	     switches between gainers and losers so symbols and percentages never
	     collide inside the narrow watchlist rail (#518). -->
	<a class="section-label heading" href="/map">
		{tag ? `${MAP_UNIVERSE} · ${tag}` : `${MAP_UNIVERSE} movers`}
		<span class="more" aria-hidden="true">→</span>
	</a>

	<div class="toggle" role="group" aria-label="Mover direction">
		<button
			type="button"
			class="seg"
			aria-pressed={side === 'gainers'}
			onclick={() => (side = 'gainers')}
		>
			Gainers
		</button>
		<button
			type="button"
			class="seg"
			aria-pressed={side === 'losers'}
			onclick={() => (side = 'losers')}
		>
			Losers
		</button>
	</div>

	<div class="rows">
		{#each rows as row (row.symbol)}
			<button type="button" class="line" onclick={() => onselect(row.symbol)}>
				<span class="sym">{row.symbol}</span>
				<span class="pct" data-dir={dir}>{pctOr(row.pct)}</span>
			</button>
		{/each}
	</div>
</section>

<style>
	/* Recessed chrome section, last in the rail's column (#204, #484). */
	.movers {
		flex: none;
		background: var(--panel-chrome);
		padding-bottom: 6px;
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

	/* Segmented Gainers | Losers switch on the raised track, chosen by surface
	   and weight (#446 A2, #518). Each button clears `--target` at every width. */
	.toggle {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 2px;
		margin: 4px 12px 6px;
		padding: 2px;
		border-radius: var(--r-field);
		background: var(--raised);
	}

	.seg {
		min-height: var(--target);
		padding: 0 8px;
		border-radius: var(--r-control);
		font-size: var(--text-small);
		color: var(--ink-secondary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.seg:hover {
		color: var(--ink-body);
	}

	.seg[aria-pressed='true'] {
		background: var(--surface-active);
		color: var(--ink-body);
		font-weight: 500;
	}

	.rows {
		display: flex;
		flex-direction: column;
	}

	.line {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		min-height: var(--target);
		padding: 0 12px;
		font-size: var(--text-small);
		text-align: left;
		transition: background var(--dur-hover) var(--ease);
	}

	.sym {
		font-weight: 500;
		color: var(--ink-body);
	}

	.pct {
		font-family: var(--font-num);
		white-space: nowrap;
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
