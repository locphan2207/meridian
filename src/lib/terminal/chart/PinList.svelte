<script lang="ts">
	/**
	 * A stacked pin's notes, as a glass menu (`design/notes.md` §3): "Nov 12 ·
	 * 2 notes", then each note's first line, its tag drawn as a token and
	 * nothing else coloured. Choosing one opens its card.
	 */
	import type { ApiNote } from '$lib/data/api';
	import { stackLabel } from '$lib/domain/chartOverlays';
	import NoteText from '$lib/notes/NoteText.svelte';

	let { notes, onpick }: { notes: ApiNote[]; onpick: (id: string) => void } = $props();

	let list = $state<HTMLElement>();

	/** The first line, as written. */
	const firstLine = (text: string) => text.split('\n').find((l) => l.trim()) ?? text;

	$effect(() => {
		// Synchronising an outside system: focus the first choice, once, as the list opens.
		list?.querySelector('button')?.focus();
	});

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		const items = [...(list?.querySelectorAll('button') ?? [])];
		const at = items.indexOf(document.activeElement as HTMLButtonElement);
		const next = items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length];
		next?.focus();
		event.preventDefault();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="list" role="group" aria-label={stackLabel(notes)} bind:this={list} {onkeydown}>
	<p class="caption">{stackLabel(notes)}</p>
	{#each notes as note (note.id)}
		<button type="button" class="item" onclick={() => onpick(note.id)}>
			<span class="line"><NoteText text={firstLine(note.text)} /></span>
		</button>
	{/each}
</div>

<style>
	.list {
		display: grid;
		gap: 1px;
		margin: -6px -8px;
	}

	.caption {
		margin: 0;
		padding: 6px 10px 4px;
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.item {
		min-height: var(--target);
		padding: 7px 10px;
		border-radius: var(--r-control);
		text-align: left;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.item:hover,
	.item:focus-visible {
		background: var(--ink-hover);
	}

	.line {
		display: block;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.line :global(.note-text) {
		white-space: nowrap;
	}
</style>
