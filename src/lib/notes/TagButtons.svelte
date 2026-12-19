<script lang="ts">
	/**
	 * The three sentiment tags as buttons under a note's box (`design/notes.md`,
	 * section 5), drawn exactly as the tokens look in the text, dimmed until
	 * hovered — the fill, not the word, so the word keeps its contrast — and
	 * the selected one carries a 1.5px cyan ring.
	 *
	 * The selection is not state: it is `sentimentOf(text)`, so typing a whole
	 * tag selects its button and deleting it clears it. A click writes the tag
	 * (`insertTag`: at the end, or replacing the counted one in place) and a
	 * click on the selected one removes it (`removeTag`). Either way `onchange`
	 * gets the new text and where the caret goes, relative to `cursor`, so it
	 * stays where it was. Pressing a button with the pointer does not take
	 * focus from the textarea, so the caret keeps blinking where it was.
	 *
	 * A radio group: one stop in the tab order, the arrows (and Home, End) move
	 * focus between the three, and Space or Enter picks the focused one.
	 */
	import { insertTag, NOTE_TAGS, removeTag, sentimentOf, type NoteTag, type TagEdit } from '$lib/domain/notes';
	import { stepTag } from '$lib/domain/noteView';

	let {
		text,
		cursor,
		disabled = false,
		label = 'Sentiment',
		onchange
	}: {
		text: string;
		/** The textarea's caret; the end of the text when not given. */
		cursor?: number;
		disabled?: boolean;
		/** The group's accessible name. */
		label?: string;
		onchange: (edit: TagEdit) => void;
	} = $props();

	const selected = $derived(sentimentOf(text));
	/** The one button in the tab order: the selected tag, else the first. */
	const stop = $derived(selected ?? NOTE_TAGS[0]);

	let group = $state<HTMLDivElement>();

	function pick(tag: NoteTag) {
		if (disabled) return;
		const at = Math.min(cursor ?? text.length, text.length);
		onchange(tag === selected ? removeTag(text, at) : insertTag(text, tag, at));
	}

	function onkeydown(event: KeyboardEvent, index: number) {
		if (event.key === ' ' || event.key === 'Enter') {
			event.preventDefault();
			pick(NOTE_TAGS[index]);
			return;
		}
		const next = stepTag(index, event.key);
		if (next === undefined) return;
		event.preventDefault();
		group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
	}
</script>

<div class="tags" bind:this={group} role="radiogroup" aria-label={label} aria-disabled={disabled || undefined}>
	{#each NOTE_TAGS as tag, i (tag)}
		<button
			type="button"
			role="radio"
			class="tag"
			data-tag={tag}
			aria-checked={tag === selected}
			tabindex={tag === stop ? 0 : -1}
			{disabled}
			onmousedown={(e) => e.preventDefault()}
			onclick={() => pick(tag)}
			onkeydown={(e) => onkeydown(e, i)}>#{tag}</button
		>
	{/each}
</div>

<style>
	.tags {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	/* The token's own fill and ink (`NoteText.svelte`), at a button's size. */
	.tag {
		position: relative;
		padding: 3px 8px;
		border-radius: var(--r-chip);
		font-family: var(--font-ui);
		font-size: var(--text-ui);
		line-height: 1.4;
		white-space: nowrap;
		background: color-mix(in srgb, var(--tag-fill) 55%, transparent);
		color: var(--tag-ink);
		cursor: pointer;
		transition: background-color var(--dur-hover) var(--ease);
	}

	/* The hit area reaches `--target` without growing the token. */
	.tag::after {
		content: '';
		position: absolute;
		left: 50%;
		top: 50%;
		width: 100%;
		height: max(100%, var(--target));
		transform: translate(-50%, -50%);
	}

	.tag:hover:not(:disabled),
	.tag:focus-visible,
	.tag[aria-checked='true'] {
		background: var(--tag-fill);
	}

	.tag[aria-checked='true'] {
		box-shadow: 0 0 0 1.5px var(--accent);
	}

	.tag:disabled {
		cursor: default;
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

	@media (prefers-reduced-motion: reduce) {
		.tag {
			transition: none;
		}
	}
</style>
