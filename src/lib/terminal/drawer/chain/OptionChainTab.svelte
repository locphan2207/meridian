<script lang="ts">
	import type { SymbolView } from '$lib/data/view';
	import { outcome } from '$lib/domain/failure';
	import { chainView } from '$lib/domain/options';
	import { chain as chainStore } from '$lib/state/chain.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import ChainGrid from './ChainGrid.svelte';
	import ContextStrip from './ContextStrip.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
	}

	let { symbol }: Props = $props();

	/*
	 * Five states, where the simulated chain only had one.
	 *
	 * It could always produce a surface for any symbol, so this tab always drew a
	 * grid. Real chains exist for a minority of listings, and a real read can
	 * fail, so the tab has to say which is true — and the two that leave nothing
	 * behind are the ones that must not be confused. "No listed options" is a
	 * claim about the name; a Cboe outage or a paywall refusal makes no claim
	 * about it at all. `domain/failure.ts` holds the order.
	 */
	const api = $derived(chainStore.get(symbol, terminal.expiry));
	const data = $derived(chainView(api));
	const failure = $derived(chainStore.failure(symbol, terminal.expiry));
	const state = $derived(
		outcome(
			!!data,
			// No symbol is the terminal waiting to learn which one to open: a wait, not an answer.
			!symbol || chainStore.pending(symbol, terminal.expiry),
			failure
		)
	);
</script>

{#if data && state === 'data'}
	<ContextStrip {data} />
	<ChainGrid {data} {symbol} />
{:else if state === 'pending'}
	<!-- The design asks for skeleton blocks rather than spinners. Until the data
	     was real there was never a moment where anything was loading, which is
	     why `Skeleton` sat unused. -->
	<div class="placeholder">
		<Skeleton height="28px" />
		<Skeleton height="180px" />
	</div>
{:else if failure && state === 'refused'}
	<!-- The server's sentence, verbatim — it names what is behind the wall.
	     Nothing is drawn behind it: a blurred grid would be a chain we did not
	     fetch, and no Retry, because retrying cannot change a plan. -->
	<div class="placeholder">
		<p class="none">{failure.message}</p>
	</div>
{:else if failure && state === 'failed'}
	<ErrorPanel
		title="Option chain unavailable"
		detail={failure.message}
		onretry={() => chainStore.load(symbol, terminal.expiry, true)}
	/>
{:else}
	<!-- Settled with nothing and nothing failed: Cboe serves chains per options
	     root, and most listings have none. An ordinary fact about the symbol. -->
	<div class="placeholder">
		<p class="none">No listed options for {symbol}.</p>
	</div>
{/if}

<style>
	.placeholder {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px;
	}

	.none {
		margin: 0;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}
</style>
