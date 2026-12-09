<script lang="ts">
	import { tick } from 'svelte';
	import Trash from 'phosphor-svelte/lib/Trash';
	import type { ApiLockedList } from '$lib/data/api';
	import { endedOn, listNames, lockedListLock } from '$lib/domain/plusKept';
	import { session } from '$lib/state/session.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import LockCard from '$lib/ui/LockCard.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * A list kept past the plan's cap after Plus ended (#362; canvas screen 6,
	 * C): its name, its count and a PLUS chip — never its symbols, which the
	 * server withholds. Choosing it opens the lock card under the row, as the
	 * rail's switcher does; renewing brings the list back as it was. Deleting
	 * it is allowed (`design/plus.md`, Settled 2) and asks in place, with the
	 * rail's words and Keep focused.
	 */
	let { list }: { list: ApiLockedList } = $props();

	let open = $state(false);
	let confirming = $state(false);
	let busy = $state(false);
	let failure = $state('');
	let keep = $state<HTMLButtonElement>();
	let trash = $state<HTMLButtonElement>();

	const lock = $derived(lockedListLock(list.name, list.count, endedOn(session.subscription?.endedAt)));

	async function askDelete() {
		open = false;
		failure = '';
		confirming = true;
		await tick();
		keep?.focus();
	}

	async function keepList() {
		confirming = false;
		failure = '';
		await tick();
		trash?.focus();
	}

	async function confirmDelete() {
		if (busy) return;
		busy = true;
		failure = '';
		const result = await watchlist.delete(list.id);
		busy = false;
		if (result) failure = 'Not deleted. Try again.';
	}
</script>

{#snippet controls()}
	<button
		class="show"
		aria-expanded={open}
		aria-label="{list.name}, {listNames(list.count)}, kept with Plus"
		onclick={() => {
			confirming = false;
			open = !open;
		}}
	>
		<PlusChip />
	</button>
	<button
		bind:this={trash}
		class="icon"
		aria-label="Delete {list.name}"
		aria-expanded={confirming}
		title="Delete list"
		onclick={() => (confirming ? keepList() : askDelete())}
	>
		<Trash size={16} />
	</button>
{/snippet}

<SettingRow label={list.name} value="{listNames(list.count)} · kept" control={controls}>
	{#if open}
		<LockCard
			question={lock.question}
			line={lock.line}
			heading="h3"
			action={{ label: 'Renew Plus', onclick: () => plus.openSheet('lists') }}
		/>
	{:else if confirming}
		<div class="confirm" role="group" aria-label="Delete {list.name}">
			<p class="ask">Delete <b>{list.name}</b> and its {listNames(list.count)}?</p>
			<span class="buttons">
				<button bind:this={keep} class="action" onclick={keepList}>Keep</button>
				<button class="action quiet" disabled={busy} onclick={confirmDelete}>Delete</button>
			</span>
			{#if failure}<p class="fail" role="alert">{failure}</p>{/if}
		</div>
	{/if}
</SettingRow>

<style>
	.show {
		display: grid;
		place-items: center;
		min-width: var(--target);
		height: var(--target);
		padding: 0 6px;
		border-radius: var(--r-chip);
	}

	.show:hover,
	.show[aria-expanded='true'] {
		background: var(--ink-hover);
	}

	.icon {
		display: grid;
		place-items: center;
		width: var(--target);
		height: var(--target);
		border-radius: var(--r-chip);
		color: var(--ink-mark);
		transition: background var(--dur-hover) var(--ease);
	}

	.icon:hover,
	.icon[aria-expanded='true'] {
		background: var(--ink-hover);
		color: var(--ink-body);
	}

	.confirm {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 16px;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.ask {
		margin: 0;
		flex: 1 1 220px;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.ask b {
		font-weight: 500;
	}

	.buttons {
		display: inline-flex;
		gap: 8px;
	}

	.fail {
		margin: 0;
		flex-basis: 100%;
	}
</style>
