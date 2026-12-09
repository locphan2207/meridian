<script lang="ts">
	/**
	 * The drawer's Notes tab (#318; `design/notes.md`, sections 2, 6 and 8):
	 * the box, the timeline newest first, edit and delete in place, and the
	 * side card's tag counts.
	 *
	 * Wiring. What a note is lives in `domain/notes.ts`, how its line is drawn
	 * in `domain/noteView.ts`, what the tab decides in `domain/notesTab.ts`;
	 * the box, the text, the line and the confirm are `lib/notes/`. The store
	 * is `state/notes.svelte.ts`, which the page loads — this tab only asks
	 * again on Retry.
	 *
	 * What a new note saves with is the page's: `headline` is the header's
	 * price and basis, `stance` the band's stance word, both handed in rather
	 * than read again here, so the note records what was on screen.
	 *
	 * Design rules: no new motion — the menu, the editor and the confirm
	 * appear without an entrance, and a highlighted note is a still edge; the
	 * timeline's dots are one ink for every note, and the side card's tiles are
	 * the tag tokens themselves, the only colour sentiment gets; cyan for
	 * controls, never for direction; confirms in place, never a dialog. Every
	 * failure is this tab's alone.
	 *
	 * The Plus lock (#362; canvas screen 6, B and C). When the name's read
	 * answers a preview (`notes.status` is `locked`), the tab is the lock and
	 * nothing else: for a reader who never had notes here, "Keep a notebook on
	 * NVDA" with the box drawn disabled under it, so nothing is typed into a
	 * box that cannot save; for one whose Plus ended, "Your 3 notes on NVDA are
	 * kept" with Renew Plus and Download your data, and one locked row a kept
	 * note showing only its date — each still deletable, in place.
	 */
	import { tick } from 'svelte';
	import DotsThree from 'phosphor-svelte/lib/DotsThree';
	import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
	import Trash from 'phosphor-svelte/lib/Trash';
	import Lock from 'phosphor-svelte/lib/Lock';
	import { goto } from '$app/navigation';
	import { isApiError, type ApiNote } from '$lib/data/api';
	import { signInReturning } from '$lib/domain/accountPage';
	import { NOTE_TAGS, tagCounts } from '$lib/domain/notes';
	import { notesHref } from '$lib/domain/notesLink';
	import { keptNoteLabel, notesLock } from '$lib/domain/plusKept';
	import { dayOf } from '$lib/domain/plan';
	import {
		editedLabel,
		newNoteBody,
		noteContext,
		sentimentSubtitle,
		writtenLabel,
		type NoteHeadline
	} from '$lib/domain/notesTab';
	import { editSlot, NEW_NOTE, notes } from '$lib/state/notes.svelte';
	import { session } from '$lib/state/session.svelte';
	import { accountExport } from '$lib/state/accountExport.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import PlusLock from '$lib/plus/PlusLock.svelte';
	import LockCard from '$lib/ui/LockCard.svelte';
	import NoteEditor from '$lib/notes/NoteEditor.svelte';
	import NoteMeta from '$lib/notes/NoteMeta.svelte';
	import NoteText from '$lib/notes/NoteText.svelte';
	import DeleteConfirm from '$lib/notes/DeleteConfirm.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		symbol: string;
		/** The header's headline: what a new note saves as its price and basis. */
		headline: NoteHeadline;
		/** Meridian's stance word now, or absent while the read cannot say. */
		stance?: string;
		/** A note to mark, from `?tab=notes&note=<id>` (`domain/drawerTabs.ts`). */
		highlight?: string;
	}

	let { symbol, headline, stance, highlight }: Props = $props();

	const status = $derived(notes.status(symbol));
	const list = $derived(notes.notes(symbol));
	const counts = $derived(tagCounts(list ?? []));
	const contextLine = $derived(noteContext(headline, stance));
	const here = $derived(notesHref(symbol));
	const kept = $derived(notes.kept(symbol) ?? []);
	const endedAt = $derived(session.subscription?.endedAt);
	const lock = $derived(notesLock(symbol, kept.length, endedAt !== undefined ? dayOf(endedAt) : undefined));

	/** The account's download, as the avatar menu runs it: a failure is said on the account page. */
	async function download() {
		if (!(await accountExport.download())) await goto('/account#data');
	}

	/* ---- The box ---------------------------------------------------------- */

	let saving = $state(false);
	let saveFailed = $state(false);

	async function save() {
		const text = notes.draft(symbol, NEW_NOTE);
		if (!text.trim() || saving) return;
		saving = true;
		const result = await notes.create(symbol, newNoteBody(text, headline, stance, Date.now()));
		saving = false;
		saveFailed = isApiError(result);
	}

	/* ---- The `···` menu ---------------------------------------------------- */

	let menuFor = $state<string | null>(null);
	let menuButtons = $state<Record<string, HTMLButtonElement | null>>({});
	let menu = $state<HTMLElement | null>(null);

	const menuItems = () => [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

	async function openMenu(id: string) {
		menuFor = id;
		await tick();
		menuItems()[0]?.focus();
	}

	function closeMenu(refocus: boolean) {
		const id = menuFor;
		menuFor = null;
		if (refocus && id) menuButtons[id]?.focus();
	}

	function onMenuKey(event: KeyboardEvent) {
		const items = menuItems();
		const at = items.indexOf(document.activeElement as HTMLElement);
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			items[(at + step + items.length) % items.length]?.focus();
		} else if (event.key === 'Home' || event.key === 'End') {
			event.preventDefault();
			items[event.key === 'Home' ? 0 : items.length - 1]?.focus();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			closeMenu(true);
		} else if (event.key === 'Tab') {
			closeMenu(false);
		}
	}

	/** A press anywhere outside the open menu and its button closes it. */
	function onWindowPointer(event: PointerEvent) {
		if (!menuFor) return;
		const target = event.target as Node | null;
		if (menu?.contains(target) || menuButtons[menuFor]?.contains(target)) return;
		closeMenu(false);
	}

	/* ---- Edit in place ---------------------------------------------------- */

	let editing = $state<string | null>(null);
	let editPending = $state(false);
	let editFailed = $state(false);

	function startEdit(note: ApiNote) {
		closeMenu(false);
		confirming = null;
		// A draft kept from an earlier, unsaved edit carries on where it was.
		if (!notes.draft(symbol, editSlot(note.id))) notes.setDraft(symbol, note.text, editSlot(note.id));
		editFailed = false;
		editing = note.id;
	}

	async function finishEdit(id: string) {
		editing = null;
		editFailed = false;
		await tick();
		menuButtons[id]?.focus();
	}

	/** Cancel puts the note back as saved: the edit's text is dropped with it. */
	function cancelEdit(id: string) {
		notes.clearDraft(symbol, editSlot(id));
		void finishEdit(id);
	}

	async function saveEdit(note: ApiNote) {
		const text = notes.draft(symbol, editSlot(note.id));
		if (!text.trim() || editPending) return;
		// Nothing changed: no write, and no "edited" mark for an edit that was not one.
		if (text === note.text) return cancelEdit(note.id);
		editPending = true;
		const result = await notes.edit(symbol, note.id, text);
		editPending = false;
		if (isApiError(result)) editFailed = true;
		else void finishEdit(note.id);
	}

	/* ---- Delete in place -------------------------------------------------- */

	let confirming = $state<string | null>(null);
	let deleting = $state(false);
	let deleteFailed = $state(false);

	function askDelete(id: string) {
		closeMenu(false);
		editing = null;
		deleteFailed = false;
		confirming = id;
	}

	async function keep(id: string) {
		confirming = null;
		deleteFailed = false;
		await tick();
		menuButtons[id]?.focus();
	}

	async function remove(id: string) {
		if (deleting) return;
		deleting = true;
		const result = await notes.remove(symbol, id);
		deleting = false;
		if (isApiError(result)) deleteFailed = true;
		else confirming = null;
	}

	/** `E` edits the entry focus is in — not while typing, and not with a modifier. */
	function onEntryKey(event: KeyboardEvent, note: ApiNote) {
		if (event.key !== 'e' && event.key !== 'E') return;
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement;
		if (target.closest('textarea, input, [contenteditable="true"]')) return;
		if (editing === note.id) return;
		event.preventDefault();
		startEdit(note);
	}

	/* ---- The highlighted note --------------------------------------------- */

	let entries = $state<Record<string, HTMLElement | null>>({});
	let revealed: string | undefined;

	$effect(() => {
		// Synchronising an outside system: the column's scroll, once, when the
		// linked note is drawn.
		const el = highlight ? entries[highlight] : undefined;
		if (!el || revealed === highlight) return;
		revealed = highlight;
		el.scrollIntoView({ block: 'center' });
	});
</script>

<svelte:window onpointerdown={onWindowPointer} />

<div class="tab" data-notes-state={!session.settled ? 'loading' : status}>
	{#if session.settled && status === 'signed-out'}
		<div class="signed-out">
			<p class="prompt">Sign in to keep notes on a name.</p>
			<span class="auth">
				<a class="primary" href="/signup?next={encodeURIComponent(here)}">Create account</a>
				<a class="secondary" href={signInReturning(here)}>Sign in</a>
			</span>
		</div>
	{:else if status === 'locked'}
		<div class="locked">
			{#if kept.length === 0}
				<PlusLock feature="notes" question={lock.question} line={lock.line} heading="h3">
					{#snippet slice()}
						<label class="composer-off">
							<span>New note</span>
							<!-- Disabled: an inactive control, exempt from text contrast (WCAG 1.4.3), drawn dimmed on purpose. -->
							<textarea disabled placeholder="Write a note on {symbol}…" data-contrast-exempt></textarea>
						</label>
					{/snippet}
				</PlusLock>
			{:else}
				<LockCard
					question={lock.question}
					line={lock.line}
					heading="h3"
					action={{ label: 'Renew Plus', onclick: () => plus.openSheet('notes') }}
					secondary={{ label: 'Download your data', onclick: () => void download() }}
				/>
				<ol class="kept" aria-label="Kept notes on {symbol}, locked">
					{#each kept as note (note.id)}
						<li class="kept-row">
							<div class="kept-line">
								<span class="kept-date">{keptNoteLabel(note.writtenAt)}</span>
								<Lock size={12} aria-hidden="true" />
								{#if confirming !== note.id}
									<button
										type="button"
										class="kept-delete"
										bind:this={menuButtons[note.id]}
										aria-label="Delete the note of {keptNoteLabel(note.writtenAt)}"
										onclick={() => askDelete(note.id)}
									>
										<Trash size={14} aria-hidden="true" />
									</button>
								{/if}
							</div>
							{#if confirming === note.id}
								<DeleteConfirm
									pending={deleting}
									failed={deleteFailed}
									onkeep={() => keep(note.id)}
									ondelete={() => remove(note.id)}
								/>
							{/if}
						</li>
					{/each}
				</ol>
			{/if}
		</div>
	{:else}
		<div class="layout" class:split={status !== 'failed'}>
			<div class="main">
				<section class="box" aria-label="New note on {symbol}">
					<NoteEditor
						bind:text={() => notes.draft(symbol, NEW_NOTE), (text) => notes.setDraft(symbol, text, NEW_NOTE)}
						label="Note on {symbol}"
						placeholder="What do you think about {symbol}, and what would change your mind?"
						pending={saving}
						failed={saveFailed}
						onsave={save}
					>
						{#snippet context()}
							<span class="line">{contextLine.saves}</span>
							{#if contextLine.meridian}<span class="line">{contextLine.meridian}</span>{/if}
						{/snippet}
					</NoteEditor>
					{#if status === 'ready' && list?.length === 0}
						<p class="hint">Or click a price on the chart to write about that day.</p>
					{/if}
				</section>

				{#if status === 'failed'}
					<div class="failed" role="alert">
						<p>Your notes did not load.</p>
						<button type="button" class="retry" onclick={() => notes.load(symbol, true)}>Retry</button>
					</div>
				{:else if status !== 'ready' || !list}
					<ol class="timeline" aria-busy="true" aria-label="Your notes, loading">
						{#each [0, 1, 2] as i (i)}
							<li class="entry">
								<span class="spine"><i class="dot"></i></span>
								<div class="body">
									<Skeleton width="38%" height="11px" />
									<Skeleton width={i === 1 ? '72%' : '92%'} height="14px" />
									<Skeleton width="55%" height="11px" />
								</div>
							</li>
						{/each}
					</ol>
				{:else if list.length}
					<ol class="timeline" aria-label="Your notes on {symbol}, newest first">
						{#each list as note (note.id)}
							{@const edited = editedLabel(note.editedAt)}
							<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
							<li
								class="entry"
								class:highlighted={note.id === highlight}
								data-note-id={note.id}
								bind:this={entries[note.id]}
								onkeydown={(e) => onEntryKey(e, note)}
							>
								<span class="spine"><i class="dot"></i></span>
								<div class="body">
									<div class="top">
										<span class="date"
											>{writtenLabel(note.writtenAt)}{#if edited}<span class="edited">{` · ${edited}`}</span>{/if}</span
										>
										{#if editing === note.id}
											<span class="editing">Editing</span>
										{:else}
											<span class="more">
												<button
													type="button"
													class="menu-button"
													bind:this={menuButtons[note.id]}
													aria-label="Actions for the note of {writtenLabel(note.writtenAt)}"
													aria-haspopup="menu"
													aria-expanded={menuFor === note.id}
													aria-controls={menuFor === note.id ? `note-menu-${note.id}` : undefined}
													aria-keyshortcuts="E"
													onclick={() => (menuFor === note.id ? closeMenu(false) : openMenu(note.id))}
												>
													<DotsThree size={18} weight="bold" aria-hidden="true" />
												</button>
												{#if menuFor === note.id}
													<div
														bind:this={menu}
														id="note-menu-{note.id}"
														class="menu"
														role="menu"
														tabindex="-1"
														aria-label="Note actions"
														onkeydown={onMenuKey}
													>
														<button type="button" role="menuitem" tabindex="-1" class="item" onclick={() => startEdit(note)}>
															<PencilSimple size={15} aria-hidden="true" />Edit<kbd>E</kbd>
														</button>
														<button type="button" role="menuitem" tabindex="-1" class="item" onclick={() => askDelete(note.id)}>
															<Trash size={15} aria-hidden="true" />Delete
														</button>
													</div>
												{/if}
											</span>
										{/if}
									</div>

									{#if editing === note.id}
										<NoteEditor
											bind:text={
												() => notes.draft(symbol, editSlot(note.id)), (text) => notes.setDraft(symbol, text, editSlot(note.id))
											}
											label="Edit note of {writtenLabel(note.writtenAt)}"
											pending={editPending}
											failed={editFailed}
											autofocus
											onsave={() => saveEdit(note)}
											oncancel={() => cancelEdit(note.id)}
										>
											{#snippet kept()}<NoteMeta {note} kept />{/snippet}
										</NoteEditor>
									{:else}
										<p class="text" class:dim={confirming === note.id} data-contrast-exempt={confirming === note.id || undefined}>
											<NoteText text={note.text} />
										</p>
										<NoteMeta {note} headline={headline.price} />
										{#if confirming === note.id}
											<DeleteConfirm
												pending={deleting}
												failed={deleteFailed}
												onkeep={() => keep(note.id)}
												ondelete={() => remove(note.id)}
											/>
										{/if}
									{/if}
								</div>
							</li>
						{/each}
					</ol>
				{/if}
			</div>

			{#if status === 'ready' && list}
				<aside class="card" aria-label="Your sentiment">
					<p class="card-head"><b>Your sentiment</b> <span>{sentimentSubtitle(symbol, list.length)}</span></p>
					<div class="tiles">
						{#each NOTE_TAGS as tag (tag)}
							<div class="tile">
								<NoteText text="#{tag}" />
								<span class="count" class:zero={counts[tag] === 0}>{counts[tag]}</span>
							</div>
						{/each}
					</div>
					<p class="fine">Only you can see your notes. They are in Download your data, and deleted with your account.</p>
				</aside>
			{/if}
		</div>
	{/if}
</div>

<style>
	.tab {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 20px;
		min-width: 0;
	}

	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
		align-items: start;
	}

	/* From 1024 the side card stands beside the box and the timeline; below
	   it, it follows them. The column is kept while the notes load, so the
	   box does not change width under someone already typing; a failed read
	   has no card, and the failure takes the width. */
	@media (min-width: 1024px) {
		.layout.split {
			grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
		}
	}

	.main {
		display: grid;
		gap: 18px;
		min-width: 0;
	}

	/* The box: a raised card, as Overview's and Signals' are. */
	.box {
		display: grid;
		gap: 8px;
		padding: 16px;
		border-radius: var(--r-tile);
		background: var(--raised);
		min-width: 0;
	}

	.line {
		display: block;
	}

	.hint {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	/* ---- The timeline: a spine, one grey dot a note --------------------- */

	.timeline {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
	}

	.entry {
		display: grid;
		grid-template-columns: 14px minmax(0, 1fr);
		gap: 0 12px;
		/* A linked note scrolled to stops clear of the sticky tab bar. */
		scroll-margin-top: calc(var(--condensed-h) + var(--island-gap) + 60px);
		border-radius: var(--r-field);
	}

	.spine {
		display: grid;
		grid-template-rows: 14px 1fr;
		justify-items: center;
	}

	.spine::after {
		content: '';
		width: 1px;
		background: var(--ink-rule);
	}

	.entry:last-child .spine::after {
		background: transparent;
	}

	.dot {
		width: 8px;
		height: 8px;
		margin-top: 5px;
		border-radius: 50%;
		background: var(--ink-mark);
	}

	.body {
		display: grid;
		gap: 7px;
		min-width: 0;
		padding-bottom: 18px;
	}

	/* The note a link named: a still cyan edge and the selected row's tint,
	   as the rail marks its selected row. No motion. */
	.entry.highlighted .body {
		margin-left: -10px;
		padding: 8px 10px 14px;
		margin-bottom: 4px;
		border-radius: var(--r-field);
		background: var(--accent-selected);
		box-shadow: inset 2px 0 0 var(--accent);
	}

	.top {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: var(--target);
	}

	.date {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.editing {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--accent-text);
	}

	.more {
		position: relative;
		margin-left: auto;
		display: flex;
	}

	.menu-button {
		display: grid;
		place-items: center;
		width: var(--target);
		height: var(--target);
		border-radius: var(--r-chip);
		color: var(--ink-mark);
	}

	.menu-button:hover,
	.menu-button[aria-expanded='true'] {
		background: var(--ink-hover);
		color: var(--ink-body);
	}

	/* A menu floats, so it is glass. It appears without an entrance. */
	.menu {
		position: absolute;
		top: calc(100% + 4px);
		right: 0;
		z-index: 20;
		display: flex;
		flex-direction: column;
		min-width: 160px;
		padding: 4px;
		border-radius: var(--r-glass);
		background: var(--glass);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		box-shadow: var(--glass-shadow);
	}

	.item {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: max(32px, var(--target));
		padding: 0 10px;
		border-radius: var(--r-control);
		font-size: var(--text-control);
		color: var(--ink-body);
		text-align: left;
	}

	.item:hover,
	.item:focus-visible {
		background: var(--ink-hover);
	}

	.item kbd {
		margin-left: auto;
		font-family: var(--font-num);
		font-size: var(--text-label);
		padding: 1px 5px;
		border-radius: var(--r-pill);
		background: var(--ink-hover);
		color: var(--ink-label);
	}

	@media (hover: none), (pointer: coarse) {
		.item kbd {
			display: none;
		}
	}

	.text {
		margin: 0;
		font-size: var(--text-body);
		line-height: 1.55;
		color: var(--ink-body);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	/* The note under a delete question dims (design §6). */
	.text.dim {
		opacity: 0.55;
	}

	/* ---- The side card ----------------------------------------------------- */

	.card {
		display: grid;
		gap: 12px;
		padding: 16px;
		border-radius: var(--r-tile);
		background: var(--raised);
		min-width: 0;
	}

	.card-head {
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 10px;
		font-size: var(--text-body);
	}

	.card-head b {
		font-weight: 600;
	}

	.card-head span {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.tiles {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
	}

	.tile {
		display: grid;
		gap: 4px;
		justify-items: start;
		padding: 10px 12px;
		border-radius: var(--r-field);
		background: var(--panel);
		min-width: 0;
	}

	.count {
		font-family: var(--font-num);
		font-size: var(--text-hero-stat);
		line-height: 1.1;
		color: var(--ink-body);
	}

	.count.zero {
		color: var(--ink-label);
	}

	.fine {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	/* ---- The Plus lock (#362) ----------------------------------------------- */

	.locked {
		display: grid;
		gap: 12px;
		min-width: 0;
	}

	/* The box, drawn as it would be and disabled: what the reader would get. */
	.composer-off {
		display: grid;
		gap: 6px;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.composer-off textarea {
		height: 96px;
		resize: none;
		padding: 12px;
		border: 0;
		border-radius: var(--r-field);
		background: var(--panel);
		color: var(--ink-body);
		font: inherit;
		font-size: var(--text-body);
		opacity: 0.6;
		cursor: not-allowed;
	}

	.kept {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 6px;
	}

	.kept-row {
		display: grid;
		gap: 6px;
		padding: 0 4px 4px 12px;
		border-radius: var(--r-control);
		box-shadow: inset 0 0 0 1px var(--ink-rule);
		color: var(--ink-label);
		font-size: var(--text-ui);
	}

	.kept-line {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: var(--target);
	}

	.kept-date {
		flex: 1;
		min-width: 0;
		font-family: var(--font-num);
		font-size: var(--text-caption);
	}

	.kept-delete {
		display: grid;
		place-items: center;
		width: var(--target);
		height: var(--target);
		border-radius: var(--r-chip);
		color: var(--ink-mark);
	}

	.kept-delete:hover {
		background: var(--ink-hover);
		color: var(--ink-body);
	}

	/* ---- States ------------------------------------------------------------ */

	.failed {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.failed p {
		margin: 0;
	}

	.retry {
		min-height: var(--target);
		padding: 0 10px;
		border-radius: var(--r-control);
		background: var(--accent-chip);
		color: var(--accent-text);
		font-size: var(--text-ui);
	}

	.signed-out {
		display: grid;
		gap: 14px;
		justify-items: start;
		padding: 8px 0;
	}

	.prompt {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-read-card);
		line-height: 1.35;
		color: var(--ink-body);
	}

	.auth {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.auth a {
		display: inline-flex;
		align-items: center;
		min-height: var(--target);
		padding: 5px 14px;
		border-radius: var(--r-control);
		font-size: var(--text-control);
		text-decoration: none;
		white-space: nowrap;
	}

	.primary {
		background: var(--accent);
		color: var(--desk);
		font-weight: 500;
	}

	.secondary {
		background: var(--accent-chip);
		color: var(--accent-text);
	}

	@media (max-width: 767px) {
		.tab {
			padding: 16px 12px;
		}

		.box {
			padding: 12px;
		}
	}
</style>
