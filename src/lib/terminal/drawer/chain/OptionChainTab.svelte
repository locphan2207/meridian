<script lang="ts">
	import type { SymbolView } from '$lib/data/view';
	import { outcome } from '$lib/domain/failure';
	import { chainView, type ExpiryChip } from '$lib/domain/options';
	import { chain as chainStore } from '$lib/state/chain.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import ChainGrid from './ChainGrid.svelte';
	import ContextStrip from './ContextStrip.svelte';
	import ExpiryRow from './ExpiryRow.svelte';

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
	 * claim about the name; a Nasdaq failure or a paywall refusal makes no claim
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

	/*
	 * The expiry row outlives the read it chose (#244). Choosing an expiry
	 * starts a new read, and while it is pending the row keeps drawing the list
	 * this symbol's last chain carried, so the control the reader just used —
	 * and its focus — is not taken away under them. Everything below it is a
	 * skeleton until the new expiry answers. The list is remembered in a plain
	 * variable rather than state: it is a cache of a value already derived, and
	 * nothing needs to react to the memory itself.
	 */
	let last: { symbol: string; list: ExpiryChip[] } | undefined;
	const expiries = $derived.by(() => {
		if (data) {
			last = { symbol, list: data.expiries };
			return data.expiries;
		}
		return last?.symbol === symbol ? last.list : undefined;
	});
	const current = $derived(data?.expiry ?? terminal.expiry ?? '');
</script>

{#if expiries?.length && state !== 'failed' && state !== 'refused'}
	<div class="chain">
		<ExpiryRow {expiries} {current} />
		{#if data && state === 'data'}
			<ContextStrip {data} />
			<ChainGrid {data} {symbol} />
		{:else if state === 'none' && chainStore.settled(symbol, terminal.expiry)}
			<p class="none">No listed options for {symbol}.</p>
		{:else}
			<!-- Asked and not yet answered: for the moment between a chip and
			     the read it starts, the store has no entry and is not pending. -->
			<Skeleton height="96px" />
			<Skeleton height="180px" />
		{/if}
	</div>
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
	<!-- Settled with nothing and nothing failed: Nasdaq says "Options are not
	     available for this symbol" for most listings. An ordinary fact about it. -->
	<div class="placeholder">
		<p class="none">No listed options for {symbol}.</p>
	</div>
{/if}

<style>
	.chain {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 16px 20px 20px;
	}

	@media (max-width: 767px) {
		.chain {
			gap: 12px;
			padding: 12px;
		}
	}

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
