<script lang="ts">
	/**
	 * A note's text with its counted tag drawn as a token (`design/notes.md`,
	 * section 5): `#bullish` on `--verdict-bull-pill`, `#neutral` on
	 * `--ink-hover`, `#bearish` on `--verdict-bear-pill`, each in its verdict
	 * text tone (cobalt and terracotta since 21 December 2026, never price green
	 * and red). An earlier,
	 * superseded tag is plain text, so what is coloured is what is counted
	 * (`tagSpans`). This is the only colour sentiment gets anywhere.
	 *
	 * `highlight` marks a search's matches (#320), in any letter case.
	 *
	 * `mirror` is for `NoteEditor`'s backdrop: the tokens keep their fill but
	 * take no padding and no smaller type, so every character sits exactly
	 * where the textarea above it draws its own.
	 */
	import { tagSpans } from '$lib/domain/notes';
	import { markSpans } from '$lib/domain/noteView';

	let {
		text,
		highlight,
		mirror = false
	}: {
		text: string;
		highlight?: string;
		mirror?: boolean;
	} = $props();

	const runs = $derived(markSpans(tagSpans(text), highlight));
</script>

{#snippet pieces(list: { text: string; mark: boolean }[])}
	{#each list as run, i (i)}{#if run.mark}<mark>{run.text}</mark>{:else}{run.text}{/if}{/each}
{/snippet}

<span class="note-text" class:mirror
	>{#each runs as { span, runs: list } (span.start)}{#if span.tag}<span class="tag" data-tag={span.tag}
				>{@render pieces(list)}</span
			>{:else}{@render pieces(list)}{/if}{/each}</span
>

<style>
	.note-text {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.tag {
		padding: 0 4px;
		border-radius: var(--r-tag);
		font-size: 0.92em;
		white-space: nowrap;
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

	/* Under a textarea: the fill drawn outside the glyphs, not around them, so
	 * the text's metrics are the textarea's own. */
	.mirror .tag {
		padding: 0;
		font-size: inherit;
		white-space: inherit;
		box-shadow: 0 0 0 2px var(--tag-fill);
	}

	mark {
		background: var(--accent-segment);
		color: inherit;
		border-radius: 2px;
	}
</style>
