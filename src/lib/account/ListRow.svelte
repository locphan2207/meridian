<script lang="ts">
	import { tick } from 'svelte';
	import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
	import Trash from 'phosphor-svelte/lib/Trash';
	import type { RailList } from '$lib/state/watchlist.svelte';
	import { MAX_LIST_NAME } from '$lib/domain/account';
	import { namesCount } from '$lib/domain/accountPage';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * One watchlist on the account page (design/account.md §6): its name, its
	 * count, "opens first" on the active one, and the rail's rename
	 * (`PencilSimple`) and delete (`Trash`) — the same state methods and the
	 * same rules, so a rename here is the rail's name in the same frame.
	 *
	 * Rename turns the row's line under it into a field: Enter saves, Esc
	 * cancels, leaving it keeps a valid name, and a refused one says why in the
	 * words `normaliseListName` gives the rail. Delete asks in place with the
	 * rail's words and Keep focused; the last list draws no delete icon
	 * (`watchlist.canDelete`), and deleting the active one hands the rail to
	 * the other, as the rail's own delete does (`watchlist.delete`).
	 *
	 * Not shared with `ListHeader`: the rail's field and confirm are glass
	 * popovers sized to a 24px header, these are a settings row's line under
	 * it. What they share is everything that decides — the methods and rules.
	 */
	let { list }: { list: RailList } = $props();

	const n = $derived(list.symbols.length);
	const opensFirst = $derived(list.id === watchlist.active.id);

	let renaming = $state(false);
	let draft = $state('');
	let renameError = $state('');
	let confirming = $state(false);
	let busy = $state(false);
	let failure = $state('');

	let renameButton = $state<HTMLButtonElement>();
	let trashButton = $state<HTMLButtonElement>();
	let field = $state<HTMLInputElement>();
	let keep = $state<HTMLButtonElement>();

	const hintId = $props.id();

	async function startRename() {
		confirming = false;
		failure = '';
		draft = list.name;
		renameError = '';
		renaming = true;
		await tick();
		field?.focus();
		field?.select();
	}

	async function endRename(refocus: boolean) {
		renaming = false;
		renameError = '';
		if (refocus) {
			await tick();
			renameButton?.focus();
		}
	}

	function save(): boolean {
		const refused = watchlist.rename(draft, list.id);
		if (refused) {
			renameError = refused;
			return false;
		}
		return true;
	}

	function onrenamekey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			if (save()) void endRename(true);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			void endRename(true);
		}
	}

	/** Leaving the field keeps a valid name and drops one that is refused. */
	function onrenameblur() {
		if (!renaming) return;
		save();
		void endRename(false);
	}

	async function askDelete() {
		renaming = false;
		failure = '';
		confirming = true;
		await tick();
		keep?.focus();
	}

	async function keepList() {
		confirming = false;
		failure = '';
		await tick();
		trashButton?.focus();
	}

	async function confirmDelete() {
		if (busy) return;
		busy = true;
		failure = '';
		const result = await watchlist.delete(list.id);
		busy = false;
		if (result) failure = 'Not deleted. Try again.';
		// On success this row is gone with its list.
	}

	function onconfirmkey(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			void keepList();
		}
	}
</script>

{#snippet controls()}
	<button
		bind:this={renameButton}
		class="icon"
		aria-label="Rename {list.name}"
		aria-expanded={renaming}
		title="Rename list"
		onclick={() => (renaming ? endRename(true) : startRename())}
	>
		<PencilSimple size={16} />
	</button>
	{#if watchlist.canDelete}
		<button
			bind:this={trashButton}
			class="icon"
			aria-label="Delete {list.name}"
			aria-expanded={confirming}
			title="Delete list"
			onclick={() => (confirming ? keepList() : askDelete())}
		>
			<Trash size={16} />
		</button>
	{/if}
{/snippet}

<SettingRow label={list.name} value="{namesCount(n)}{opensFirst ? ' · opens first' : ''}" control={controls}>
	{#if renaming}
		<div class="rename">
			<input
				bind:this={field}
				bind:value={draft}
				class="input"
				aria-label="List name"
				aria-invalid={renameError ? true : undefined}
				aria-describedby="{hintId}-hint"
				maxlength={MAX_LIST_NAME}
				autocomplete="off"
				spellcheck="false"
				oninput={() => (renameError = '')}
				onkeydown={onrenamekey}
				onblur={onrenameblur}
			/>
			<p id="{hintId}-hint" class="hint" class:error={renameError}>
				{#if renameError}
					{renameError}
				{:else}
					Enter saves · Esc cancels · {MAX_LIST_NAME} characters
				{/if}
			</p>
		</div>
	{:else if confirming}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div class="confirm" role="group" aria-label="Delete {list.name}" onkeydown={onconfirmkey}>
			<p class="ask">
				{#if n}
					Delete <b>{list.name}</b> and its {namesCount(n)}?
				{:else}
					Delete <b>{list.name}</b>?
				{/if}
			</p>
			<span class="buttons">
				<button bind:this={keep} class="action" onclick={keepList}>Keep</button>
				<button class="action quiet" disabled={busy} onclick={confirmDelete}>Delete</button>
			</span>
			{#if failure}<p class="fail" role="alert">{failure}</p>{/if}
		</div>
	{/if}
</SettingRow>

<style>
	/* The rail's icons at the page's size: mark ink at rest, the ink-hover
	   fill under the pointer, the global cyan ring on keyboard focus. A box of
	   `--target` itself, so two side by side never share a press. */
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

	/* A grid, not a column of flex items: the page's `.input` takes a flex
	   basis meant for a row, which a column would read as its height. */
	.rename {
		display: grid;
		gap: 6px;
		max-width: 420px;
	}

	.hint {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.hint.error {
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
