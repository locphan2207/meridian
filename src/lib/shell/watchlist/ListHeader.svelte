<script lang="ts">
	import { tick } from 'svelte';
	import CaretDown from 'phosphor-svelte/lib/CaretDown';
	import Check from 'phosphor-svelte/lib/Check';
	import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
	import Plus from 'phosphor-svelte/lib/Plus';
	import Trash from 'phosphor-svelte/lib/Trash';
	import { MAX_LIST_NAME } from '$lib/domain/account';
	import { endedOn, listNames, lockedListLock, NEW_LIST_REASON } from '$lib/domain/plusKept';
	import { session } from '$lib/state/session.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';

	/**
	 * The rail's header (#317; design/notes.md, "Decided in the same round";
	 * mockups §4).
	 *
	 * Signed out there is one list, the browser's: its label and the + only.
	 * Signed in, the active list's name carries a caret that opens the
	 * switcher — a glass menu under it, or a glass sheet from the bottom on a
	 * phone — holding each list with its count, then "New list", disabled at
	 * the plan's cap (`watchlist.cap`) and saying "2 of 2". Rename (`PencilSimple`) and delete
	 * (`Trash`) are icons beside the +, and both happen in place: rename turns
	 * the name into a field, delete asks in a small glass confirm under its
	 * icon with Keep focused. The last list draws no delete icon.
	 *
	 * Plus (#362; canvas screen 6, A and C). At Free's cap "New list" keeps
	 * its place with a PLUS chip (`watchlist.newList`), and choosing it opens
	 * the reason under it — "Free keeps two lists" — never a modal. Lists kept
	 * past the cap after Plus ended follow the open ones, each with its count
	 * and a PLUS chip; choosing one opens the same lock under it, never its
	 * symbols, with Renew Plus and a delete that asks in place.
	 *
	 * Nothing here animates: the menu, sheet and confirm appear without an
	 * entrance, as the search panel does.
	 */
	interface Props {
		onadd: () => void;
	}

	let { onadd }: Props = $props();

	let menuOpen = $state(false);
	let renaming = $state(false);
	let draft = $state('');
	let renameError = $state('');
	let confirming = $state(false);
	let busy = $state(false);
	let failure = $state('');
	/** What is open under its item: `new` for "New list"'s reason, or a locked list's id. */
	let expanded = $state<string | null>(null);
	/** A locked list whose delete is being asked, in place under its lock. */
	let dropping = $state<string | null>(null);

	let root = $state<HTMLElement>();
	let switchButton = $state<HTMLButtonElement>();
	let renameButton = $state<HTMLButtonElement>();
	let trashButton = $state<HTMLButtonElement>();
	let field = $state<HTMLInputElement>();
	let keep = $state<HTMLButtonElement>();
	let menu = $state<HTMLElement>();

	const active = $derived(watchlist.active);
	const sheet = $derived(viewport.compact);
	const names = (n: number) => `${n} ${n === 1 ? 'name' : 'names'}`;

	/** Moves a node to `<body>`, so the phone's sheet sits above the tab bar. */
	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}

	async function openMenu() {
		confirming = false;
		failure = '';
		expanded = null;
		dropping = null;
		menuOpen = true;
		await tick();
		const items = menuItems();
		(items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0])?.focus();
	}

	function closeMenu(refocus = true) {
		menuOpen = false;
		if (refocus) switchButton?.focus();
	}

	function menuItems(): HTMLButtonElement[] {
		return menu ? [...menu.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')] : [];
	}

	function onmenukey(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			closeMenu();
			return;
		}
		if (event.key === 'Tab') {
			closeMenu(false);
			return;
		}
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		event.preventDefault();
		const items = menuItems();
		const at = items.indexOf(document.activeElement as HTMLButtonElement);
		const step = event.key === 'ArrowDown' ? 1 : -1;
		items[(at + step + items.length) % items.length]?.focus();
	}

	function choose(id: string) {
		watchlist.select(id);
		closeMenu();
	}

	function toggle(what: string) {
		failure = '';
		dropping = null;
		expanded = expanded === what ? null : what;
	}

	function renew() {
		closeMenu(false);
		plus.openSheet('lists');
	}

	async function dropLocked(id: string) {
		if (busy) return;
		busy = true;
		failure = '';
		const result = await watchlist.delete(id);
		busy = false;
		if (result) {
			failure = 'Not deleted. Try again.';
			return;
		}
		expanded = null;
		dropping = null;
		await tick();
		menuItems()[0]?.focus();
	}

	async function newList() {
		if (watchlist.newList === 'plus') return toggle('new');
		if (!watchlist.canAdd || busy) return;
		busy = true;
		failure = '';
		const result = await watchlist.create();
		busy = false;
		if ('error' in result) {
			failure = result.error;
			return;
		}
		menuOpen = false;
		// A new list is named "List 2"; its owner names it straight away.
		await startRename();
		field?.select();
	}

	async function startRename() {
		menuOpen = false;
		confirming = false;
		draft = active.name;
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
		const refused = watchlist.rename(draft);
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
		menuOpen = false;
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
		const result = await watchlist.delete(active.id);
		busy = false;
		if (result) {
			failure = 'Not deleted. Try again.';
			return;
		}
		confirming = false;
		await tick();
		switchButton?.focus();
	}

	function onconfirmkey(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			void keepList();
		}
	}

	/** A press outside the header closes the desk menu and the confirm. */
	function onwindowdown(event: PointerEvent) {
		const target = event.target as Node;
		if (menuOpen && !sheet && !root?.contains(target)) menuOpen = false;
		if (confirming && !root?.contains(target)) confirming = false;
	}
</script>

<svelte:window onpointerdown={onwindowdown} />

{#snippet items()}
	{#each watchlist.lists as list (list.id)}
		{@const on = list.id === active.id}
		<button
			class="item"
			class:on
			role="menuitemradio"
			aria-checked={on}
			onclick={() => choose(list.id)}
		>
			<span class="item-name">{list.name}</span>
			<span class="num">
				{list.symbols.length}
				{#if on}<Check size={12} />{/if}
			</span>
		</button>
	{/each}
	{#each watchlist.locked as list (list.id)}
		{@const lock = lockedListLock(list.name, list.count, endedOn(session.subscription?.endedAt))}
		<button
			class="item locked"
			role="menuitem"
			aria-expanded={expanded === list.id}
			aria-controls={expanded === list.id ? `list-lock-${list.id}` : undefined}
			aria-label="{list.name}, {listNames(list.count)}, Plus"
			onclick={() => toggle(list.id)}
		>
			<span class="item-name">{list.name}</span>
			<span class="num">{list.count} <PlusChip /></span>
		</button>
		{#if expanded === list.id}
			<div class="why" id="list-lock-{list.id}">
				<span class="why-title">{lock.question}</span>
				<span class="why-line">{lock.line}</span>
				<button class="why-go" role="menuitem" onclick={renew}>Renew Plus</button>
				{#if dropping === list.id}
					<p class="why-line">Delete <b>{list.name}</b> and its {listNames(list.count)}?</p>
					<div class="actions">
						<button class="keep" role="menuitem" onclick={() => (dropping = null)}>Keep</button>
						<button class="delete" role="menuitem" disabled={busy} onclick={() => dropLocked(list.id)}>Delete</button>
					</div>
				{:else}
					<button class="why-drop" role="menuitem" onclick={() => (dropping = list.id)}>Delete list</button>
				{/if}
			</div>
		{/if}
	{/each}
	<div class="sep" role="separator"></div>
	<button
		class="item"
		role="menuitem"
		disabled={(watchlist.newList !== 'plus' && !watchlist.canAdd) || busy}
		aria-expanded={watchlist.newList === 'plus' ? expanded === 'new' : undefined}
		aria-controls={expanded === 'new' ? 'list-why' : undefined}
		onclick={newList}
	>
		<span>New list</span>
		{#if watchlist.newList === 'plus'}
			<PlusChip />
		{:else if watchlist.canAdd}
			<span class="num"><Plus size={12} /></span>
		{:else}
			<span class="num">{watchlist.lists.length} of {watchlist.cap}</span>
		{/if}
	</button>
	{#if expanded === 'new' && watchlist.newList === 'plus'}
		<div class="why" id="list-why">
			<span class="why-title">{NEW_LIST_REASON.title}</span>
			<span class="why-line">{NEW_LIST_REASON.line}</span>
			<button class="why-go" role="menuitem" onclick={renew}>Unlock with Plus</button>
		</div>
	{/if}
	{#if failure && menuOpen}
		<p class="fail" role="alert">{failure}</p>
	{/if}
{/snippet}

<div class="header" bind:this={root}>
	{#if renaming}
		<div class="rename">
			<input
				bind:this={field}
				bind:value={draft}
				class="field"
				aria-label="List name"
				aria-invalid={renameError ? true : undefined}
				aria-describedby="list-rename-hint"
				maxlength={MAX_LIST_NAME}
				autocomplete="off"
				spellcheck="false"
				oninput={() => (renameError = '')}
				onkeydown={onrenamekey}
				onblur={onrenameblur}
			/>
			<p id="list-rename-hint" class="hint" class:error={renameError}>
				{#if renameError}
					{renameError}
				{:else}
					<kbd>↵</kbd> save · <kbd>esc</kbd> cancel · {MAX_LIST_NAME} characters
				{/if}
			</p>
		</div>
	{:else}
		{#if watchlist.switchable}
			<button
				bind:this={switchButton}
				class="switch section-label"
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				aria-label="{active.name}, {names(watchlist.count)}. Switch lists"
				onclick={() => (menuOpen ? closeMenu() : openMenu())}
			>
				<span class="name">{active.name}</span>
				<span class="count">· {watchlist.count}</span>
				<CaretDown size={10} />
			</button>
		{:else}
			<span class="section-label">Watchlist · {watchlist.count}</span>
		{/if}

		<span class="icons">
			{#if watchlist.switchable}
				<button
					bind:this={renameButton}
					class="icon target"
					aria-label="Rename {active.name}"
					title="Rename list"
					onclick={startRename}
				>
					<PencilSimple size={14} />
				</button>
				{#if watchlist.canDelete}
					<button
						bind:this={trashButton}
						class="icon target"
						aria-label="Delete {active.name}"
						aria-expanded={confirming}
						title="Delete list"
						onclick={() => (confirming ? keepList() : askDelete())}
					>
						<Trash size={14} />
					</button>
				{/if}
			{/if}
			<button
				class="icon add target"
				aria-label="Add a symbol"
				aria-haspopup="dialog"
				onclick={onadd}
			>
				<Plus size={13} />
			</button>
		</span>
	{/if}

	{#if menuOpen && !sheet}
		<!-- svelte-ignore a11y_interactive_supports_focus -->
		<div
			bind:this={menu}
			class="menu glass"
			role="menu"
			aria-label="Watchlists"
			onkeydown={onmenukey}
		>
			{@render items()}
		</div>
	{/if}

	{#if confirming}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div class="confirm glass" role="group" aria-label="Delete {active.name}" onkeydown={onconfirmkey}>
			<p>
				{#if watchlist.count}
					Delete <b>{active.name}</b> and its {names(watchlist.count)}?
				{:else}
					Delete <b>{active.name}</b>?
				{/if}
			</p>
			{#if failure}<p class="fail" role="alert">{failure}</p>{/if}
			<div class="actions">
				<button bind:this={keep} class="keep" onclick={keepList}>Keep</button>
				<button class="delete" disabled={busy} onclick={confirmDelete}>Delete</button>
			</div>
		</div>
	{/if}
</div>

{#if menuOpen && sheet}
	<div class="sheet-layer" use:portal>
		<button class="scrim" aria-label="Close watchlists" tabindex="-1" onclick={() => closeMenu()}></button>
		<!-- svelte-ignore a11y_interactive_supports_focus -->
		<div
			bind:this={menu}
			class="sheet glass"
			role="menu"
			aria-label="Watchlists"
			onkeydown={onmenukey}
		>
			<span class="grab" aria-hidden="true"></span>
			<p class="sheet-title">Watchlists</p>
			{@render items()}
		</div>
	</div>
{/if}

<style>
	.header {
		position: relative;
		min-height: 36px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 0 8px 0 12px;
		border-bottom: 1px solid var(--ink-line-faint);
	}

	.switch {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		height: 24px;
		padding: 0 4px;
		margin-left: -4px;
		border-radius: var(--r-chip);
		color: var(--ink-body);
	}

	.switch:hover {
		background: var(--ink-hover);
	}

	.switch :global(svg) {
		flex: none;
		color: var(--ink-mark);
	}

	.name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.count {
		flex: none;
	}

	.icons {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}

	/* 24px, the + 's own box; mark ink at rest, the ink-hover fill under the
	   pointer, and the global cyan ring on keyboard focus. */
	.icon {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: var(--r-chip);
		color: var(--ink-mark);
		transition: background var(--dur-hover) var(--ease);
	}

	.icon:hover {
		background: var(--ink-hover);
		color: var(--ink-body);
	}

	/* Ink, as the other icons, a step brighter so the + is found (#446 A2). */
	.icon.add {
		color: var(--ink-secondary);
	}

	/* ---- Rename -------------------------------------------------------- */

	.rename {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 6px 0 6px;
	}

	.field {
		width: 100%;
		height: 28px;
		padding: 0 8px;
		background: var(--panel);
		border: 0;
		border-radius: var(--r-chip);
		box-shadow: inset 0 0 0 1px var(--accent);
		color: var(--ink-body);
		font-size: var(--text-input);
		outline: none;
	}

	.hint {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.hint.error {
		color: var(--down-text);
	}

	kbd {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		padding: 0 4px;
		border-radius: var(--r-tag);
		background: var(--search-kbd);
		color: var(--ink-secondary);
	}

	/* ---- Glass: the menu, the sheet, the confirm ------------------------- */

	.glass {
		background: var(--glass);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		box-shadow: var(--glass-shadow);
	}

	.menu {
		position: absolute;
		top: calc(100% + 2px);
		left: 0;
		z-index: 4;
		width: min(250px, 100%);
		padding: 6px;
		display: flex;
		flex-direction: column;
		gap: 1px;
		border-radius: var(--r-glass);
	}

	.item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		min-height: max(32px, var(--target));
		padding: 0 10px;
		border-radius: var(--r-control);
		font-size: var(--text-control);
		color: var(--ink-body);
		text-align: left;
	}

	.item:hover:not(:disabled) {
		background: var(--ink-hover);
	}

	.item.on {
		color: var(--accent-text);
	}

	.item:disabled {
		color: var(--ink-label);
		cursor: default;
	}

	.item-name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.num {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-family: var(--font-num);
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.item.on .num {
		color: var(--accent-text);
	}

	.item.locked {
		color: var(--ink-secondary);
	}

	/* What opens under an item — the reason, a locked list's lock — in place, never a modal. */
	.why {
		margin: 2px 2px 4px;
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-radius: var(--r-control);
		background: var(--raised);
	}

	.why-title {
		font-size: var(--text-control);
		font-weight: 600;
		color: var(--ink-body);
	}

	.why-line {
		margin: 0;
		font-size: var(--text-ui);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.why-line b {
		color: var(--ink-body);
		font-weight: 500;
	}

	.why-go {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: max(36px, var(--target));
		border-radius: var(--r-control);
		background: var(--accent);
		color: var(--desk);
		font-size: var(--text-ui);
		font-weight: 600;
	}

	.why-go:hover {
		background: var(--accent-text);
	}

	.why-drop {
		align-self: flex-start;
		min-height: var(--target);
		font-size: var(--text-ui);
		color: var(--ink-label);
	}

	.why-drop:hover {
		color: var(--ink-body);
	}

	.sep {
		height: 1px;
		margin: 4px 2px;
		background: var(--ink-line-faint);
	}

	.fail {
		margin: 4px 10px 2px;
		font-size: var(--text-caption);
		color: var(--down-text);
	}

	.confirm {
		position: absolute;
		top: calc(100% + 2px);
		right: 0;
		z-index: 4;
		width: min(240px, 100%);
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		border-radius: var(--r-glass);
		font-size: var(--text-ui);
		color: var(--ink-secondary);
	}

	.confirm p {
		margin: 0;
		line-height: 1.4;
	}

	.confirm b {
		color: var(--ink-body);
		font-weight: 500;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}

	.keep,
	.delete {
		height: max(28px, var(--target));
		padding: 0 12px;
		border-radius: var(--r-control);
		font-size: var(--text-ui);
	}

	.keep {
		background: var(--accent-chip);
		color: var(--accent-text);
	}

	.delete {
		background: var(--down-pill);
		color: var(--down-text);
	}

	/* ---- The phone's sheet ---------------------------------------------- */

	.sheet-layer {
		position: fixed;
		inset: 0;
		z-index: 25;
	}

	.scrim {
		position: absolute;
		inset: 0;
		background: var(--search-scrim);
		backdrop-filter: var(--search-scrim-blur);
		-webkit-backdrop-filter: var(--search-scrim-blur);
		cursor: default;
	}

	.sheet {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		padding: 8px 14px calc(18px + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: 2px;
		border-radius: var(--r-search) var(--r-search) 0 0;
	}

	.grab {
		align-self: center;
		width: 36px;
		height: 4px;
		margin-bottom: 8px;
		border-radius: 2px;
		background: var(--ink-line-strong);
	}

	.sheet-title {
		margin: 0 0 6px;
		padding: 0 10px;
		font-size: var(--text-body);
		font-weight: 600;
		color: var(--ink-body);
	}

	/* Touch: every control in the header takes the 44px floor as its box,
	   because three 24px boxes with 44px presses would overlap (#189). */
	@media (max-width: 1023px) {
		.header {
			min-height: var(--target);
			padding-right: 0;
		}

		.icon {
			width: var(--target);
			height: var(--target);
		}

		.switch {
			height: var(--target);
		}
	}
</style>
