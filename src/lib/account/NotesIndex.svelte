<script lang="ts">
	import NoteText from '$lib/notes/NoteText.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import { notePreview, notesCount, writtenDay } from '$lib/domain/accountPage';
	import { sortNoteIndex } from '$lib/domain/notes';
	import { notesHref } from '$lib/domain/notesLink';
	import { notes } from '$lib/state/notes.svelte';

	/**
	 * The notes half of Lists and notes (design/account.md §6, design/notes.md
	 * §7): every name with notes, the name with the newest note first — its
	 * symbol, its latest note's first line with the tag that counts drawn as a
	 * token (`NoteText`, the only colour sentiment gets), the day it was
	 * written on the reader's clock, and how many. The whole row is a link to
	 * the name's Notes tab (`notesHref`).
	 *
	 * Its states are its own, under the section's: the index read is not the
	 * account read, so a failure here is "Your notes did not load." with Retry
	 * and leaves the lists above it alone. An index that has not answered is
	 * never "No notes yet" — absent is not none (`notes.indexStatus`).
	 *
	 * The page's load effect asks for the index (`notes.loadIndex()`); this
	 * draws whatever has answered.
	 *
	 * Behind the Plus lock (#362) the index answers counts and dates only
	 * (`notes.lockedIndex`): each name is drawn with its day and count and a
	 * PLUS chip where its first line was — kept, never shown — and links to
	 * the name's Notes tab, which draws the lock.
	 */

	const status = $derived(notes.indexStatus);
	const rows = $derived(notes.index ? sortNoteIndex(notes.index) : undefined);
	const lockedRows = $derived(notes.lockedIndex ? [...notes.lockedIndex].sort((a, b) => b.latestAt - a.latestAt) : undefined);
	const now = Date.now();
	/** "Notes · 3 names"; just "Notes" until there is a name to count. */
	const named = $derived(rows?.length ?? lockedRows?.length ?? 0);
	const eyebrow = $derived(named ? `Notes · ${named} ${named === 1 ? 'name' : 'names'}` : 'Notes');
</script>

<div class="half">
	<h3 class="section-label eyebrow">{eyebrow}</h3>

	{#if rows}
		{#if rows.length === 0}
			<p class="quiet">No notes yet. Write one from a name's Notes tab or its chart.</p>
		{:else}
			<ul class="index">
				{#each rows as row (row.symbol)}
					{@const preview = notePreview(row.latest.text)}
					<li>
						<a class="note" href={notesHref(row.symbol)}>
							<span class="symbol">{row.symbol}</span>
							<span class="first">
								{#if preview.tag}
									<span class="line">{preview.line}</span>
									<span class="tag"><NoteText text="#{preview.tag}" /></span>
								{:else}
									<span class="line"><NoteText text={preview.line} /></span>
								{/if}
							</span>
							<span class="day">{writtenDay(row.latest.writtenAt, now)}</span>
							<span class="count">{notesCount(row.count)}</span>
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	{:else if lockedRows}
		{#if lockedRows.length === 0}
			<p class="quiet">No notes yet.</p>
		{:else}
			<ul class="index">
				{#each lockedRows as row (row.symbol)}
					<li>
						<a class="note" href={notesHref(row.symbol)}>
							<span class="symbol">{row.symbol}</span>
							<span class="first"><span class="line kept">Kept</span><PlusChip /></span>
							<span class="day">{writtenDay(row.latestAt, now)}</span>
							<span class="count">{notesCount(row.count)}</span>
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	{:else if status === 'failed'}
		<div class="failed" role="alert">
			<span>Your notes did not load.</span>
			<button class="action" onclick={() => notes.loadIndex(true)}>Retry</button>
		</div>
	{:else}
		<div class="skeletons" aria-busy="true" aria-label="Loading notes">
			{#each { length: 2 } as _, i (i)}
				<div class="skeleton-row">
					<Skeleton width="20%" height="12px" />
					<Skeleton width="60%" height="10px" />
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.half {
		display: flex;
		flex-direction: column;
		padding-top: 10px;
	}

	.eyebrow {
		margin: 0 0 4px;
		font-weight: 400;
	}

	.quiet {
		margin: 0;
		padding: 14px 0;
		font-size: var(--text-ui);
		color: var(--ink-label);
	}

	.index {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li + li {
		border-top: 1px solid var(--ink-rule-soft);
	}

	/*
	 * Symbol, the line, the day, the count — one line from 768; below it the
	 * first line takes a line of its own under the symbol, so a long note is
	 * cut by its own ellipsis rather than pushing the row sideways.
	 */
	.note {
		display: grid;
		grid-template-columns: 72px minmax(0, 1fr) auto auto;
		grid-template-areas: 'symbol first day count';
		align-items: baseline;
		gap: 4px 16px;
		min-height: var(--target);
		padding: 12px 8px;
		margin: 0 -8px;
		border-radius: var(--r-control);
		font-size: var(--text-ui);
		color: var(--ink-body);
		text-decoration: none;
		transition: background var(--dur-hover) var(--ease);
	}

	.note:hover {
		background: var(--ink-hover);
	}

	.symbol {
		grid-area: symbol;
		font-family: var(--font-num);
		color: var(--ink-body);
	}

	.first {
		grid-area: first;
		display: flex;
		align-items: baseline;
		gap: 6px;
		min-width: 0;
		color: var(--ink-value);
	}

	.line {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* One line, cut by the ellipsis: the note's own wrapping is for its tab. */
	.line :global(.note-text) {
		white-space: nowrap;
	}

	.tag {
		flex: none;
	}

	.line.kept {
		color: var(--ink-label);
	}

	.day,
	.count {
		font-size: var(--text-caption);
		color: var(--ink-label);
		white-space: nowrap;
	}

	.day {
		grid-area: day;
	}

	.count {
		grid-area: count;
		text-align: right;
	}

	.skeletons {
		display: flex;
		flex-direction: column;
	}

	.skeleton-row {
		display: flex;
		flex-direction: column;
		gap: 7px;
		padding: 16px 0;
	}

	.skeleton-row + .skeleton-row {
		border-top: 1px solid var(--ink-rule-soft);
	}

	.failed {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 16px;
		padding: 14px 0;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	@media (max-width: 767px) {
		.note {
			grid-template-columns: minmax(0, 1fr) auto auto;
			grid-template-areas:
				'symbol day count'
				'first first first';
		}
	}
</style>
