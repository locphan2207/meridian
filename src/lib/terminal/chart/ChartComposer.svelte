<script lang="ts">
	/**
	 * Writing a note by clicking a price (`design/notes.md` §3): "New note ·
	 * about Nov 19 · at 352.40 close", then the shared `NoteEditor`, its text
	 * the name's draft for that day (`notes.draft(symbol, day)`), so Cancel and
	 * Esc keep it and only a save that succeeded clears it.
	 *
	 * Enter saves and Shift+Enter starts a new line — the composer is a quick
	 * note on a point; ⌘↵ saves too, as everywhere. The `#` list answers Enter
	 * first while it is open (it marks the key handled).
	 *
	 * What the note keeps is the point's: the day, the price as the chart draws
	 * it and what that price is (`pointNote`), and Meridian's stance now.
	 */
	import { isApiError } from '$lib/data/api';
	import type { PointNote } from '$lib/domain/chartOverlays';
	import { monthDay } from '$lib/domain/format';
	import { noteMetaParts } from '$lib/domain/noteView';
	import NoteEditor from '$lib/notes/NoteEditor.svelte';
	import { notes } from '$lib/state/notes.svelte';

	let {
		symbol,
		record,
		stance,
		onclose
	}: {
		symbol: string;
		record: PointNote;
		/** Meridian's stance word now, absent while the read is pending. */
		stance?: string;
		onclose: () => void;
	} = $props();

	const slot = $derived(record.about);
	let pending = $state(false);
	let failed = $state(false);

	/** "at 352.40 close", worded as the note's own line will word it. */
	const at = $derived(
		noteMetaParts({ ...record, writtenAt: Date.now() }, undefined, { since: false }).find((p) => p.kind === 'at')
	);
	const heading = $derived(`New note · about ${monthDay(record.about)}${at ? ` · at ${at.value}` : ''}`);

	async function save() {
		const text = notes.draft(symbol, slot).trim();
		if (!text || pending) return;
		pending = true;
		failed = false;
		const result = await notes.create(
			symbol,
			{ text, about: record.about, price: record.price, basis: record.basis, ...(stance ? { meridian: stance } : {}) },
			slot
		);
		pending = false;
		if (isApiError(result)) {
			failed = true;
			return;
		}
		// A list that had not loaded (or failed) learns of the note from the server.
		if (!notes.notes(symbol)) notes.load(symbol, true);
		onclose();
	}

	/** Plain Enter saves, once the editor and its `#` list have had the key. */
	function onkeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		event.preventDefault();
		void save();
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="composer" {onkeydown}>
	<p class="heading">{heading}</p>
	<NoteEditor
		bind:text={() => notes.draft(symbol, slot), (v) => notes.setDraft(symbol, v, slot)}
		label="New note on {symbol} about {monthDay(record.about)}"
		placeholder="What do you see here?"
		{pending}
		{failed}
		autofocus
		onsave={save}
		oncancel={onclose}
	/>
</div>

<style>
	.composer {
		display: grid;
		gap: 10px;
		min-width: 0;
	}

	.heading {
		margin: 0;
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-label);
	}
</style>
