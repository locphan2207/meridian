<script lang="ts">
	import ArrowUpRight from 'phosphor-svelte/lib/ArrowUpRight';
	import { NONE, monthDay, numOr } from '$lib/domain/format';
	import { daysUntil, yieldAt } from '$lib/domain/relative';
	import { sessionDay } from '$lib/domain/session';
	import { macro } from '$lib/state/macro.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/*
	 * Rates: the 10- and 2-year par yields, the curve's date, and the next Fed
	 * decision, from `/api/macro` — the curve and the Board's schedule. The
	 * whole block is the way to the macro view. One implementation for the
	 * right rail from 1600 and the watchlist rail below it (#204).
	 *
	 * Free to everyone, Macro or not: it reads whatever `/api/macro` answered,
	 * and a locked answer carries exactly these figures (`macroLocked`).
	 */

	// Kicking off the fetch — idempotent and TTL-gated.
	$effect(() => {
		macro.load();
	});

	const m = $derived(macro.answer);
	const curve = $derived(m?.curve?.latest);
	const tenYear = $derived(yieldAt(curve?.points, '10Y'));
	const twoYear = $derived(yieldAt(curve?.points, '2Y'));
	const curveDay = $derived(curve?.date ? sessionDay(curve.date) : undefined);
	const next = $derived(m?.next);
	const countdown = $derived(m && next ? daysUntil(m.today, next.end) : undefined);
	const pending = $derived(!macro.settled);
	const failed = $derived(macro.settled && !m && macro.error !== null);

	const percent = (y: number | undefined) => (y === undefined ? NONE : `${numOr(y)}%`);
</script>

<section class="block island rates-block" aria-label="Rates">
	{#if failed}
		<div class="head">
			<span class="section-label">Rates</span>
		</div>
		<ErrorPanel title="Rates unavailable" detail={macro.error ?? ''} onretry={() => macro.load(true)} />
	{:else}
		<!-- The whole block is the way to the macro view, which is where every
		     figure here is drawn in full. -->
		<a class="rates" href="/macro">
			<span class="head">
				<span class="section-label">Rates</span>
				<span class="open-view">Macro <ArrowUpRight size={10} /></span>
			</span>

			<span class="line">
				<span class="k">10-year Treasury</span>
				{#if pending}
					<span class="v loading"><Skeleton width="40px" height="9px" /></span>
				{:else}
					<span class="v">{percent(tenYear)}</span>
				{/if}
			</span>
			<span class="line">
				<span class="k">2-year Treasury</span>
				{#if pending}
					<span class="v loading"><Skeleton width="40px" height="9px" /></span>
				{:else}
					<span class="v">{percent(twoYear)}</span>
				{/if}
			</span>
			<span class="dated">
				{#if pending}
					<Skeleton width="38%" height="8px" />
				{:else}
					{curveDay ? `Par yields, curve of ${curveDay}` : 'No curve published'}
				{/if}
			</span>

			<span class="line">
				<span class="k">Next Fed decision</span>
				{#if pending}
					<span class="v loading"><Skeleton width="76px" height="9px" /></span>
				{:else}
					<span class="v">{next ? monthDay(next.end) : NONE}{countdown ? ` · ${countdown}` : ''}</span>
				{/if}
			</span>
		</a>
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
		justify-content: space-between;
		gap: 8px;
		padding: 8px 12px 6px;
	}

	.rates {
		display: block;
		padding-bottom: 2px;
		color: inherit;
		text-decoration: none;
		transition: background var(--dur-hover) var(--ease);
	}

	.rates:hover {
		background: var(--surface-hover);
	}

	.open-view {
		display: flex;
		align-items: center;
		gap: 3px;
		font-size: var(--text-label);
		color: var(--ink-secondary);
	}

	.rates:hover .open-view {
		color: var(--ink-body);
	}

	.line {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		margin: 0 12px;
		padding: 4px 0;
		border-bottom: 1px solid var(--ink-line-faint);
		font-size: var(--text-row);
	}

	.k {
		color: var(--ink-tertiary);
	}

	.v {
		font-family: var(--font-num);
		color: var(--ink-body);
		white-space: nowrap;
	}

	.v.loading {
		display: flex;
		align-items: center;
	}

	.dated {
		display: block;
		margin: 0 12px;
		padding: 4px 0 6px;
		font-size: var(--text-caption);
		color: var(--ink-label);
		border-bottom: 1px solid var(--ink-line-faint);
	}
</style>
