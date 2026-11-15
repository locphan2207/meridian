<script lang="ts">
	import { pctOr } from '$lib/domain/format';
	import { INDEX_FUNDS } from '$lib/domain/relative';
	import { wholeInside } from '$lib/domain/stripFit';
	import { live } from '$lib/state/live.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/*
	 * The four index funds in the top bar, from 1280 up (#203): each its symbol
	 * and its day move, linking to its terminal.
	 *
	 * The figures are `live`'s — the price store's snapshot, `/api/snapshots`,
	 * all four funds in its fast tier — the same state the right rail's index
	 * block reads, so the bar, the rail and a terminal opened on SPY cannot
	 * disagree, and there is no read of its own. Outside the session that
	 * snapshot's move is the last close's, by the store's own basis; the bar
	 * says no date (8 November 2026).
	 *
	 * The funds go on the poll with `hold` for as long as the strip is mounted,
	 * and come off with `release` — which drops only what nothing else holds, so
	 * the rail and the open name keep theirs.
	 *
	 * A fund that does not fit is dropped whole, from the end. The browser
	 * decides it: the strip is one line tall and wraps, right-aligned, so a fund
	 * that would not fit on the line goes to a second one the strip does not
	 * show, and a first fund wider than the whole strip runs past its left
	 * edge. What is left here is to read that back (`domain/stripFit.ts`) and
	 * hide every fund not drawn whole from sight, the keyboard and the
	 * accessibility tree — a clipped link that takes focus would scroll the
	 * strip to show itself.
	 */

	const OWNER = 'top-bar';
	const SYMBOLS = INDEX_FUNDS.map((f) => f.symbol);

	// As the rail does: the hold and its release in effects of their own, so a
	// rerun of the first can never release what it is about to hold again.
	$effect(() => {
		live.hold(OWNER, SYMBOLS);
	});
	$effect(() => () => live.release(OWNER));

	const funds = $derived(
		INDEX_FUNDS.map((f) => {
			const pct = live.get(f.symbol)?.pct;
			return {
				...f,
				pending: live.pending(f.symbol),
				pct,
				dir: pct === undefined ? undefined : pct >= 0 ? 'up' : 'down'
			};
		})
	);

	let strip: HTMLElement | undefined = $state();
	/** How many funds sit on the strip's one line. */
	let shown = $state<number>(INDEX_FUNDS.length);

	// Synchronising an outside system: the browser's layout, read back.
	$effect(() => {
		if (!strip) return;
		const el = strip;
		const measure = () => {
			const items = [...el.children].map((item) => item.getBoundingClientRect());
			shown = wholeInside(items, el.getBoundingClientRect());
		};
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		for (const item of el.children) observer.observe(item);
		measure();
		return () => observer.disconnect();
	});
</script>

<div class="strip" bind:this={strip} role="group" aria-label="Index funds">
	{#each funds as fund, i (fund.symbol)}
		<a
			href={`/terminal/${fund.symbol}`}
			class="fund target"
			class:dropped={i >= shown}
			title={`${fund.index} fund`}
		>
			<span class="symbol">{fund.symbol}</span>
			{#if fund.pending}
				<span class="move"><Skeleton width="44px" height="9px" /></span>
			{:else}
				<span class="move" data-dir={fund.dir}>{pctOr(fund.pct)}</span>
			{/if}
		</a>
	{/each}
</div>

<style>
	/* The remaining width, right-aligned, one line tall. */
	.strip {
		flex: 1 1 0;
		min-width: 0;
		height: 24px;
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		align-items: center;
		gap: 24px 16px;
		overflow: hidden;
		font-size: var(--text-caption);
		white-space: nowrap;
	}

	/* 24px tall in the box itself, so the strip's clip never cuts the press. */
	.fund {
		height: 24px;
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--ink-body);
		text-decoration: none;
		border-radius: var(--r-control);
	}

	.fund:hover .symbol {
		color: var(--accent-text);
	}

	.dropped {
		visibility: hidden;
	}

	.symbol {
		font-weight: 600;
		letter-spacing: 0.01em;
		transition: color var(--dur-hover) var(--ease);
	}

	.move {
		font-family: var(--font-num);
		color: var(--ink-tertiary);
	}

	.move[data-dir='up'] {
		color: var(--up-text);
	}

	.move[data-dir='down'] {
		color: var(--down-text);
	}
</style>
