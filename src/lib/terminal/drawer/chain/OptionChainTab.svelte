<script lang="ts">
	import type { SymbolView } from '$lib/data/view';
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
	 * Three states, where the simulated chain only had one.
	 *
	 * It could always produce a surface for any symbol, so this tab always drew a
	 * grid. Real chains exist for a minority of listings, so the tab has to be
	 * able to say which of three things is true — and drawing an empty grid for
	 * the middle two, which is what would happen if they were conflated, reads as
	 * a bug in both cases.
	 */
	const api = $derived(chainStore.get(symbol, terminal.expiry));
	const data = $derived(chainView(api));
	// No symbol is the terminal waiting to learn which one to open: a wait, not an answer.
	const pending = $derived(!symbol || chainStore.pending(symbol, terminal.expiry));
	const settled = $derived(chainStore.settled(symbol, terminal.expiry));
	const error = $derived(chainStore.error);
</script>

{#if data}
	<ContextStrip {data} />
	<ChainGrid {data} {symbol} />
{:else if pending}
	<!-- The design asks for skeleton blocks rather than spinners. Until the data
	     was real there was never a moment where anything was loading, which is
	     why `Skeleton` sat unused. -->
	<div class="placeholder">
		<Skeleton height="28px" />
		<Skeleton height="180px" />
	</div>
{:else if error && !settled}
	<ErrorPanel
		title="Option chain unavailable"
		detail={error}
		onretry={() => chainStore.load(symbol, terminal.expiry)}
	/>
{:else}
	<!-- Settled with nothing: Cboe serves chains per options root, and most
	     listings have none. An ordinary fact about the symbol, not a failure. -->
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
