<script lang="ts">
	import { tick } from 'svelte';
	import Trash from 'phosphor-svelte/lib/Trash';
	import { isApiError } from '$lib/data/api';
	import { notesCount } from '$lib/domain/accountPage';
	import { notes, type LockedIndexRow } from '$lib/state/notes.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * A name whose notes are kept after Plus ended: its symbol, how many and a
	 * PLUS chip — never a note's text or date, which the server does not send
	 * (owner, 10 December 2026: the whole feature is locked). Deleting them is
	 * allowed whatever the plan (`design/plus.md`, Settled 2) and asks in
	 * place, Keep focused, as a locked list's row does; it takes every note on
	 * the name (`DELETE /api/me/notes/{SYMBOL}`). They are always in the
	 * download under Your data.
	 */
	let { row }: { row: LockedIndexRow } = $props();

	let confirming = $state(false);
	let busy = $state(false);
	let failure = $state('');
	let keep = $state<HTMLButtonElement>();
	let trash = $state<HTMLButtonElement>();

	async function askDelete() {
		failure = '';
		confirming = true;
		await tick();
		keep?.focus();
	}

	async function keepNotes() {
		confirming = false;
		failure = '';
		await tick();
		trash?.focus();
	}

	async function confirmDelete() {
		if (busy) return;
		busy = true;
		failure = '';
		const result = await notes.removeName(row.symbol);
		busy = false;
		if (isApiError(result)) failure = 'Not deleted. Try again.';
	}
</script>

{#snippet controls()}
	<PlusChip />
	<button
		bind:this={trash}
		class="icon"
		aria-label="Delete the notes on {row.symbol}"
		aria-expanded={confirming}
		title="Delete notes"
		onclick={() => (confirming ? keepNotes() : askDelete())}
	>
		<Trash size={16} />
	</button>
{/snippet}

<SettingRow label={row.symbol} value="{notesCount(row.count)} · kept" control={controls}>
	{#if confirming}
		<div class="confirm" role="group" aria-label="Delete the notes on {row.symbol}">
			<p class="ask">Delete the {notesCount(row.count)} on <b>{row.symbol}</b>? This can't be undone.</p>
			<span class="buttons">
				<button bind:this={keep} class="action" onclick={keepNotes}>Keep</button>
				<button class="action quiet" disabled={busy} onclick={confirmDelete}>{busy ? 'Deleting…' : 'Delete'}</button>
			</span>
			{#if failure}<p class="fail" role="alert">{failure}</p>{/if}
		</div>
	{/if}
</SettingRow>

<style>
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
