<script lang="ts">
	/**
	 * A note's mono line: "at 341.00 close · since +4.28% · Meridian then: tilt
	 * bearish · about Nov 19" (`design/notes.md`, sections 2 and 6). Each part
	 * is drawn only when the note has it — never a dash inside the line — by
	 * `noteMetaParts` in `domain/noteView.ts`.
	 *
	 * "since" is the move from the note's price to `headline`, signed and drawn
	 * in `--up-text` / `--down-text`: the one place a gain or loss colour
	 * belongs on a note. `kept` is edit mode's record, dimmed: "since" is left
	 * out, because it is not part of what the note keeps.
	 */
	import type { ApiNote } from '$lib/data/api';
	import { noteMetaParts } from '$lib/domain/noteView';

	let {
		note,
		headline,
		kept = false
	}: {
		note: Pick<ApiNote, 'price' | 'basis' | 'meridian' | 'about' | 'writtenAt'>;
		/** The header's price now; absent leaves "since" out. */
		headline?: number;
		kept?: boolean;
	} = $props();

	const parts = $derived(noteMetaParts(note, headline, { since: !kept }));
</script>

{#if parts.length}
	<p class="meta" class:kept>
		{#each parts as part (part.kind)}
			<span class="part">{part.label}
				<b class:up={part.kind === 'since' && part.direction === 'up'} class:down={part.kind === 'since' && part.direction === 'down'}
					>{part.value}</b
				></span
			>
		{/each}
	</p>
{/if}

<style>
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 14px;
		margin: 0;
		font-family: var(--font-num);
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-label);
	}

	b {
		font-weight: 400;
		color: var(--ink-value);
	}

	/* Edit mode's record, dimmed by ink rather than opacity, so it keeps AA. */
	.kept b {
		color: var(--ink-label);
	}

	b.up {
		color: var(--up-text);
	}

	b.down {
		color: var(--down-text);
	}
</style>
