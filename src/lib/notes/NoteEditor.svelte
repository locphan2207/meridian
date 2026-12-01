<script lang="ts">
	/**
	 * A note's box: the Notes tab's composer, an edit in place in the timeline,
	 * and the chart's composer (`design/notes.md`, sections 2, 3 and 6).
	 *
	 * Presentational. It fetches nothing and holds no draft: `text` is
	 * bindable, so the owner binds it to `notes.draft` / `notes.setDraft`, and
	 * Cancel, Esc and Save are callbacks. Whoever owns the draft keeps it on
	 * Cancel; a failed save leaves the text exactly as it was, with "Not saved.
	 * Your text is still here." and Retry.
	 *
	 * The tag in the text is drawn as its token while typing: the textarea's
	 * own glyphs are transparent over a backdrop that draws the same text with
	 * `NoteText` (`mirror`), cell for cell, and the backdrop is also what sizes
	 * the box to its text. The caret and the selection are the textarea's.
	 *
	 * Keys: ⌘↵ / Ctrl↵ saves; Esc closes the `#` list if it is open, else
	 * cancels; ↑ ↓ Enter Tab drive the `#` list while it is open.
	 *
	 * `kept` is edit mode's record — the meta line the note keeps as saved
	 * (`<NoteMeta … kept />`) — drawn dimmed under the box.
	 */
	import type { Snippet } from 'svelte';
	import { NOTE_MAX_CHARS, type TagEdit } from '$lib/domain/notes';
	import { tagQuery } from '$lib/domain/noteView';
	import NoteText from './NoteText.svelte';
	import TagButtons from './TagButtons.svelte';
	import TagSuggest from './TagSuggest.svelte';

	let {
		text = $bindable(''),
		label,
		placeholder = '',
		context,
		kept,
		pending = false,
		failed = false,
		saveLabel = 'Save',
		autofocus = false,
		onsave,
		oncancel,
		onretry
	}: {
		/** The text being written. Bind it to the owner's draft. */
		text?: string;
		/** The textarea's accessible name, e.g. "Note on AAPL". */
		label: string;
		placeholder?: string;
		/** What the note will save with: "Saves with 355.58 · Nov 28 close". */
		context?: Snippet | string;
		/** Edit mode: the record fields, kept as saved. */
		kept?: Snippet;
		/** A save is out: the box is read-only and Save says so. */
		pending?: boolean;
		/** The last save failed; the text is untouched. */
		failed?: boolean;
		saveLabel?: string;
		autofocus?: boolean;
		onsave: () => void;
		/** Drawn as Cancel, and what Esc does. No Cancel without it. */
		oncancel?: () => void;
		/** Retry after a failure; `onsave` when not given. */
		onretry?: () => void;
	} = $props();

	const id = $props.id();
	let area = $state<HTMLTextAreaElement>();
	let suggest = $state<ReturnType<typeof TagSuggest>>();
	let cursor = $state(0);
	let field = $state<HTMLDivElement>();
	let marker = $state<HTMLSpanElement>();
	/** Where the `#` list hangs: under the `#` being typed, kept inside the box. */
	let place = $state({ top: 0, left: 0 });

	/** The `#` list's `min-width` and its inset, so it is kept inside the box. */
	const SUGGEST_WIDTH = 188;

	/** Where the tag being typed starts; the `#` list opens under it. */
	const hash = $derived(tagQuery(text, cursor)?.start);

	const blank = $derived(!text.trim());
	const canSave = $derived(!blank && !pending);
	const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);

	/** Focuses the textarea, caret at the end. */
	export function focus() {
		if (!area) return;
		area.focus();
		area.setSelectionRange(text.length, text.length);
		cursor = text.length;
	}

	$effect(() => {
		// Synchronising an outside system: focus, once, when asked to.
		if (autofocus && area) focus();
	});

	$effect(() => {
		// Synchronising an outside system: the layout says where the `#` sits.
		if (hash === undefined || !marker || !field) return;
		void text;
		const line = parseFloat(getComputedStyle(marker).lineHeight) || 0;
		const room = field.clientWidth - SUGGEST_WIDTH;
		place = { top: marker.offsetTop + line + 2, left: Math.max(0, Math.min(marker.offsetLeft - 4, room)) };
	});

	function track() {
		if (area) cursor = area.selectionStart;
	}

	/** An edit from the tag buttons or the `#` list: the new text, and the caret where it was. */
	function apply(edit: TagEdit) {
		text = edit.text;
		cursor = edit.cursor;
		queueMicrotask(() => area?.setSelectionRange(edit.cursor, edit.cursor));
	}

	function save() {
		if (canSave) onsave();
	}

	function onkeydown(event: KeyboardEvent) {
		if (suggest?.keydown(event)) return;
		if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			save();
		} else if (event.key === 'Escape' && oncancel) {
			event.preventDefault();
			oncancel();
		}
	}
</script>

<div class="editor" class:pending>
	<div class="field" bind:this={field}>
		<div class="mirror" aria-hidden="true"><NoteText text={`${text}\n`} mirror /></div>
		{#if hash !== undefined}
			<!-- The text up to the `#`, laid out as the mirror lays it out, to find where the `#` is. -->
			<div class="mirror measure" aria-hidden="true">{text.slice(0, hash)}<span bind:this={marker}>#</span></div>
		{/if}
		<textarea
			bind:this={area}
			bind:value={text}
			id="{id}-text"
			aria-label={label}
			{placeholder}
			maxlength={NOTE_MAX_CHARS}
			readonly={pending}
			aria-busy={pending || undefined}
			aria-invalid={failed || undefined}
			aria-describedby={failed ? `${id}-failed` : undefined}
			role="combobox"
			aria-autocomplete="list"
			aria-controls="{id}-tags"
			aria-expanded={suggest?.isOpen() ?? false}
			aria-activedescendant={suggest?.activeId()}
			oninput={track}
			onkeyup={track}
			onclick={track}
			onselect={track}
			onfocus={track}
			{onkeydown}
		></textarea>
		<div class="anchor" style:top="{place.top}px" style:left="{place.left}px">
			<TagSuggest bind:this={suggest} {text} {cursor} id="{id}-tags" onpick={apply} />
		</div>
	</div>

	<div class="foot">
		<TagButtons {text} {cursor} disabled={pending} onchange={apply} />
		{#if context}
			<p class="context">
				{#if typeof context === 'string'}{context}{:else}{@render context()}{/if}
			</p>
		{/if}
		<span class="actions">
			{#if oncancel}
				<button type="button" class="cancel" disabled={pending} onclick={oncancel}>Cancel</button>
			{/if}
			<button
				type="button"
				class="save"
				disabled={!canSave}
				aria-keyshortcuts={mac ? 'Meta+Enter' : 'Control+Enter'}
				onclick={save}
			>
				{pending ? 'Saving…' : saveLabel}
				<kbd>{mac ? '⌘↵' : 'Ctrl↵'}</kbd>
			</button>
		</span>
	</div>

	{#if kept}
		<div class="kept">
			{@render kept()}
			<span class="kept-word">kept as saved</span>
		</div>
	{/if}

	{#if failed}
		<p class="failure" id="{id}-failed" role="alert">
			Not saved. Your text is still here.
			<button type="button" class="retry" disabled={pending} onclick={() => (onretry ?? onsave)()}>Retry</button>
		</p>
	{/if}
</div>

<style>
	.editor {
		display: grid;
		gap: 10px;
		min-width: 0;
	}

	/* The textarea and its backdrop share one cell, so the backdrop's text
	 * sizes the box and sits exactly under the textarea's. */
	.field {
		position: relative;
		display: grid;
		border-radius: var(--r-field);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--ink-border-faint);
	}

	.field:focus-within {
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.mirror,
	textarea {
		grid-area: 1 / 1;
		box-sizing: border-box;
		min-height: 96px;
		margin: 0;
		padding: 12px 13px;
		border: 0;
		font-family: var(--font-ui);
		font-size: var(--text-input);
		line-height: 1.5;
		letter-spacing: normal;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		word-break: normal;
		tab-size: 4;
	}

	.mirror {
		color: var(--ink-body);
		pointer-events: none;
	}

	textarea {
		width: 100%;
		height: 100%;
		overflow: hidden;
		resize: none;
		background: transparent;
		color: transparent;
		caret-color: var(--ink-body);
		outline: none;
	}

	textarea::placeholder {
		color: var(--ink-label);
	}

	textarea::selection {
		background: var(--accent-segment);
		color: transparent;
	}

	.measure {
		visibility: hidden;
	}

	.anchor {
		position: absolute;
		z-index: 5;
	}

	.kept {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 14px;
	}

	.kept-word {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
	}

	.context {
		flex: 1 1 200px;
		min-width: 0;
		margin: 0;
		font-family: var(--font-num);
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-label);
	}

	.actions {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin-left: auto;
	}

	.cancel,
	.retry {
		min-height: var(--target);
		padding: 0 8px;
		border-radius: var(--r-control);
		font-size: var(--text-ui);
	}

	.cancel {
		color: var(--ink-label);
	}

	.cancel:hover:not(:disabled) {
		color: var(--ink-body);
	}

	.save {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: var(--target);
		padding: 5px 14px;
		border-radius: var(--r-control);
		background: var(--accent);
		color: var(--desk);
		font-size: var(--text-control);
		font-weight: 500;
		white-space: nowrap;
	}

	.save:disabled {
		opacity: 0.45;
	}

	.save kbd {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		padding: 1px 5px;
		border-radius: var(--r-pill);
		background: color-mix(in srgb, var(--desk) 16%, transparent);
		color: inherit;
	}

	/* A touch screen has no ⌘. */
	@media (hover: none), (pointer: coarse) {
		.save kbd {
			display: none;
		}
	}

	.failure {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 10px;
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.retry {
		background: var(--accent-chip);
		color: var(--accent-text);
	}
</style>
