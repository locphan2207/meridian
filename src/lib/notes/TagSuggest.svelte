<script lang="ts">
	/**
	 * Typing `#` in a note's box opens a glass list of the tags that could
	 * follow; choosing one completes it (`design/notes.md`, section 5). It
	 * appears without an entrance, as every floating surface in Notes does.
	 *
	 * Focus never leaves the textarea, so the owner forwards its keys here:
	 * `keydown(event)` takes ↑ / ↓ to move, Enter or Tab to complete and Esc to
	 * close, and returns whether it used the key — when it did, the textarea
	 * must not. Esc closes the list until the fragment changes. `isOpen()` and
	 * `activeId()` give the textarea its `aria-expanded` and
	 * `aria-activedescendant`; both read derived state, so a template that
	 * calls them follows the list.
	 *
	 * What matches and how it completes are `tagQuery` and `completeTag` in
	 * `domain/noteView.ts`.
	 */
	import type { NoteTag, TagEdit } from '$lib/domain/notes';
	import { completeTag, tagQuery } from '$lib/domain/noteView';

	let {
		text,
		cursor,
		id,
		onpick
	}: {
		text: string;
		/** The textarea's caret. */
		cursor: number;
		/** The listbox's id, for the textarea's `aria-controls`. */
		id: string;
		onpick: (edit: TagEdit) => void;
	} = $props();

	const query = $derived(tagQuery(text, cursor));
	/** The fragment Esc closed the list on; typing past it opens it again. */
	let dismissed = $state<string | undefined>(undefined);
	const where = $derived(query ? `${query.start}:${query.query}` : undefined);
	/** The highlighted match, held against the fragment it was moved on, so a new fragment starts on its first. */
	let moved = $state<{ where: string; index: number } | undefined>(undefined);

	const shown = $derived(query !== undefined && where !== dismissed);
	const index = $derived(
		query && moved && moved.where === where ? Math.min(moved.index, query.matches.length - 1) : 0
	);

	/** Whether the list is drawn: the textarea's `aria-expanded`. */
	export function isOpen(): boolean {
		return shown;
	}

	/** The highlighted option's id: the textarea's `aria-activedescendant`. */
	export function activeId(): string | undefined {
		return shown && query ? `${id}-${query.matches[index]}` : undefined;
	}

	function choose(tag: NoteTag) {
		if (!query) return;
		dismissed = undefined;
		onpick(completeTag(text, query, tag));
	}

	export function keydown(event: KeyboardEvent): boolean {
		if (!shown || !query) return false;
		const n = query.matches.length;
		switch (event.key) {
			case 'ArrowDown':
				moved = { where: where!, index: (index + 1) % n };
				break;
			case 'ArrowUp':
				moved = { where: where!, index: (index - 1 + n) % n };
				break;
			case 'Enter':
			case 'Tab':
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
				choose(query.matches[index]);
				break;
			case 'Escape':
				dismissed = where;
				break;
			default:
				return false;
		}
		event.preventDefault();
		return true;
	}
</script>

{#if shown && query}
	<ul class="suggest" role="listbox" {id} aria-label="Tags">
		{#each query.matches as tag, i (tag)}
			<!-- The keys are the textarea's (`keydown` above): a combobox's options never take focus. -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<li
				id="{id}-{tag}"
				role="option"
				aria-selected={i === index}
				class:active={i === index}
				onmousedown={(e) => e.preventDefault()}
				onclick={() => choose(tag)}
			>
				<span class="tag" data-tag={tag}>#{tag}</span>
				{#if i === index}<kbd>↵</kbd>{/if}
			</li>
		{/each}
	</ul>
{/if}

<style>
	.suggest {
		position: absolute;
		z-index: 5;
		min-width: 180px;
		margin: 0;
		padding: 4px;
		list-style: none;
		display: grid;
		gap: 1px;
		background: var(--glass);
		backdrop-filter: var(--glass-blur);
		box-shadow: var(--glass-shadow);
		border-radius: var(--r-glass);
	}

	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		min-height: var(--target);
		padding: 4px 8px;
		border-radius: var(--r-control);
		cursor: pointer;
	}

	li.active,
	li:hover {
		background: var(--ink-hover);
	}

	/* The token, as it will read in the text. */
	.tag {
		padding: 0 4px;
		border-radius: var(--r-tag);
		font-size: var(--text-ui);
		background: var(--tag-fill);
		color: var(--tag-ink);
	}

	.tag[data-tag='bullish'] {
		--tag-fill: var(--verdict-bull-pill);
		--tag-ink: var(--verdict-bull-text);
	}

	.tag[data-tag='neutral'] {
		--tag-fill: var(--ink-hover);
		--tag-ink: var(--ink-secondary);
	}

	.tag[data-tag='bearish'] {
		--tag-fill: var(--verdict-bear-pill);
		--tag-ink: var(--verdict-bear-text);
	}

	kbd {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		padding: 1px 5px;
		border-radius: var(--r-tag);
		background: var(--search-kbd);
		color: var(--ink-secondary);
	}
</style>
