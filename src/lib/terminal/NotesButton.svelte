<script lang="ts">
	import Note from 'phosphor-svelte/lib/Note';
	import { notes } from '$lib/state/notes.svelte';

	/**
	 * The band's Notes button (`design/notes.md` §4): the Phosphor `Note` in
	 * the corner beside Share. Its name carries the count — "Notes on AAPL · 3"
	 * — and a small cyan dot says there is something to open.
	 *
	 * The dot is the one place in the notes feature a dot means "there is
	 * something" (owner, 1 December 2026: kept, though chart pins were refused
	 * theirs as reading like notifications). It is drawn only for a count above
	 * zero. `count` is `undefined` signed out, before the index answers and
	 * when a read failed, and `0` when the server said none: all of those draw
	 * the icon alone, rather than claim there are none.
	 */
	interface Props {
		symbol: string;
		/** Opens the drawer — see `openNotes` on the terminal page. */
		onopen: () => void;
	}

	let { symbol, onopen }: Props = $props();

	const count = $derived(notes.count(symbol));
	const has = $derived(count !== undefined && count > 0);
	const label = $derived(has ? `Notes on ${symbol} · ${count}` : `Notes on ${symbol}`);
</script>

<button type="button" class="button target" title={label} aria-label={label} onclick={onopen}>
	<Note size={14} />
	{#if has}<span class="dot" data-notes-dot aria-hidden="true"></span>{/if}
</button>

<style>
	.button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		border-radius: var(--r-control);
		color: var(--ink-mark);
	}

	.button:hover {
		background: var(--ink-hover);
		color: var(--ink-body);
	}

	/* A control's mark, so cyan; never a direction. */
	.dot {
		position: absolute;
		top: 3px;
		right: 3px;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		pointer-events: none;
	}
</style>
