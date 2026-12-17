<script lang="ts">
	/**
	 * A pin's note, read in place (`design/notes.md` §3 and §6): "Note 2 of 3",
	 * ‹ › through the notes in view oldest to newest, ✕; the date written; the
	 * text with its tag; the mono context line; then Edit, Delete and "Open in
	 * Notes →".
	 *
	 * Edit turns the card into the note's own editor, its draft the note's
	 * edit slot, the record dimmed under it as kept. Delete asks in place
	 * (`DeleteConfirm`); once the server has deleted it the card closes and its
	 * pin goes with the note. A failure keeps what was there and says so.
	 */
	import { goto } from '$app/navigation';
	import CaretLeft from 'phosphor-svelte/lib/CaretLeft';
	import CaretRight from 'phosphor-svelte/lib/CaretRight';
	import X from 'phosphor-svelte/lib/X';
	import { isApiError, type ApiNote } from '$lib/data/api';
	import { monthDay, readerClock } from '$lib/domain/format';
	import { notesHref } from '$lib/domain/notesLink';
	import DeleteConfirm from '$lib/notes/DeleteConfirm.svelte';
	import NoteEditor from '$lib/notes/NoteEditor.svelte';
	import NoteMeta from '$lib/notes/NoteMeta.svelte';
	import NoteText from '$lib/notes/NoteText.svelte';
	import { editSlot, notes } from '$lib/state/notes.svelte';

	let {
		symbol,
		note,
		position,
		total,
		headline,
		onstep,
		onclose
	}: {
		symbol: string;
		note: ApiNote;
		/** Its place among the notes in view, from 1, oldest first. */
		position: number;
		total: number;
		/** The header's price now, for "since". */
		headline?: number;
		/** −1 or +1 through the notes in view. */
		onstep: (by: -1 | 1) => void;
		onclose: () => void;
	} = $props();

	type Mode = 'read' | 'edit' | 'delete';
	let mode = $state<Mode>('read');
	let editText = $state('');
	let pending = $state(false);
	let failed = $state(false);

	/** The written stamp on the reader's clock: "Nov 12 · 16:41 PST · edited Nov 30". */
	const written = $derived.by(() => {
		const c = readerClock(note.writtenAt);
		const edited = note.editedAt ? ` · edited ${monthDay(readerClock(note.editedAt).date)}` : '';
		return `${monthDay(c.date)} · ${c.time} ${c.zone}${edited}`;
	});

	function startEdit() {
		editText = notes.draft(symbol, editSlot(note.id)) || note.text;
		failed = false;
		mode = 'edit';
	}

	function startDelete() {
		failed = false;
		mode = 'delete';
	}

	function back() {
		mode = 'read';
		failed = false;
	}

	async function saveEdit() {
		const text = editText.trim();
		if (!text || pending) return;
		pending = true;
		failed = false;
		const result = await notes.edit(symbol, note.id, text);
		pending = false;
		if (isApiError(result)) failed = true;
		else mode = 'read';
	}

	async function confirmDelete() {
		if (pending) return;
		pending = true;
		failed = false;
		const result = await notes.remove(symbol, note.id);
		pending = false;
		if (isApiError(result)) failed = true;
		else onclose();
	}

	function step(by: -1 | 1) {
		mode = 'read';
		failed = false;
		onstep(by);
	}
</script>

<div class="card" class:dim={mode === 'delete'}>
	<div class="head">
		<span class="count">{mode === 'edit' ? 'Editing note' : 'Note'} {position} of {total}</span>
		{#if mode === 'read'}
			<button type="button" class="icon target" aria-label="Earlier note" disabled={position <= 1} onclick={() => step(-1)}>
				<CaretLeft size="14" aria-hidden="true" />
			</button>
			<button type="button" class="icon target" aria-label="Later note" disabled={position >= total} onclick={() => step(1)}>
				<CaretRight size="14" aria-hidden="true" />
			</button>
		{/if}
		<button type="button" class="icon close target" aria-label="Close" onclick={onclose}>
			<X size="14" aria-hidden="true" />
		</button>
	</div>

	{#if mode === 'edit'}
		<NoteEditor
			bind:text={() => editText, (v) => {
				editText = v;
				notes.setDraft(symbol, v, editSlot(note.id));
			}}
			label="Edit note on {symbol}"
			{pending}
			{failed}
			autofocus
			onsave={saveEdit}
			oncancel={back}
		>
			{#snippet kept()}
				<NoteMeta {note} kept />
			{/snippet}
		</NoteEditor>
	{:else}
		<p class="written">{written}</p>
		<p class="text"><NoteText text={note.text} /></p>
		<NoteMeta {note} {headline} />
		{#if mode === 'delete'}
			<DeleteConfirm {pending} {failed} onkeep={back} ondelete={confirmDelete} />
		{:else}
			<div class="foot">
				<button type="button" class="action" onclick={startEdit}>Edit</button>
				<button type="button" class="action" onclick={startDelete}>Delete</button>
				<button type="button" class="action open" onclick={() => goto(notesHref(symbol, note.id))}>Open in Notes →</button>
			</div>
		{/if}
	{/if}
</div>

<style>
	.card {
		display: grid;
		gap: 8px;
		min-width: 0;
	}

	.head {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	.count {
		flex: 1;
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.icon {
		width: 24px;
		height: 24px;
		display: inline-grid;
		place-items: center;
		border-radius: var(--r-chip);
		color: var(--accent-text);
	}

	.icon:hover:not(:disabled) {
		background: var(--ink-hover);
	}

	.icon:disabled {
		color: var(--ink-label);
		opacity: 0.5;
	}

	.close {
		color: var(--ink-label);
	}

	p {
		margin: 0;
	}

	.written {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.text {
		font-size: var(--text-control);
		line-height: 1.5;
		color: var(--ink-body);
	}

	/* The note dims while its delete is asked; the confirm under it does not. */
	.dim .written,
	.dim .text,
	.dim :global(.meta) {
		opacity: 0.55;
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 6px;
		padding-top: 6px;
		border-top: 1px solid var(--ink-line-faint);
	}

	.action {
		min-height: var(--target);
		padding: 0 8px;
		border-radius: var(--r-control);
		font-size: var(--text-ui);
		color: var(--accent-text);
	}

	.action:hover {
		background: var(--accent-chip);
	}

	.open {
		margin-left: auto;
	}

	/* Touch: the 24px icons are drawn at the press they take, so they cannot overlap. */
	@media (max-width: 1023px) {
		.icon {
			width: var(--target);
			height: var(--target);
		}
	}
</style>
