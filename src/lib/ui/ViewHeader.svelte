<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** 9.5px eyebrow in label ink, e.g. "SCREENER" — not the accent, which marks what can be pressed (#426). */
		eyebrow: string;
		/** The generated sentence — Newsreader, 25px; 20px below 768. */
		sentence: string;
		/** Label-type words beside the sentence, e.g. the screener's universe. */
		note?: string;
		/** Optional right-hand content: a reset button, a legend. */
		action?: Snippet;
	}

	let { eyebrow, sentence, note, action }: Props = $props();
</script>

<!--
	The header pattern Signal Read established, reused verbatim as the headline of
	Market map and Screener: an eyebrow in label ink over one Newsreader sentence. Plain:
	the accent header wash is retired (#193), and the view puts the header in an
	island of its own, or with the controls it heads.
-->
<header class="view-header">
	<div class="copy">
		<span class="eyebrow">{eyebrow}</span>
		{#if note}
			<span class="line"><span class="sentence">{sentence}</span><span class="note">{note}</span></span>
		{:else}
			<span class="sentence">{sentence}</span>
		{/if}
	</div>

	<div class="spacer"></div>

	{#if action}
		{@render action()}
	{/if}
</header>

<style>
	.view-header {
		flex: none;
		display: flex;
		align-items: flex-end;
		gap: 24px;
		padding: 13px 16px 12px;
	}

	.copy {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
	}

	.eyebrow {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.sentence {
		font-family: var(--font-display);
		font-size: var(--text-read);
		line-height: 1.15;
		letter-spacing: -0.012em;
		text-wrap: pretty;
	}

	/* The sentence and its note share a baseline, and the note wraps under
	   the sentence when the line is full. */
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 14px;
	}

	.note {
		font-size: var(--text-ui);
		color: var(--ink-label);
	}

	.spacer {
		flex: 1;
	}

	/*
	 * Below 768 the action drops to its own line.
	 *
	 * The row is `copy` + spacer + action, and the actions are unshrinkable —
	 * the map's 190px colour ramp, the screener's Reset button. On a 390px
	 * screen that left the sentence about ninety pixels, so a Newsreader
	 * headline set one word per line down a third of the view. Wrapping gives
	 * the sentence the full width and puts the legend under it, where it still
	 * reads as part of the header.
	 */
	@media (max-width: 767px) {
		.view-header {
			flex-wrap: wrap;
			align-items: flex-start;
			gap: 8px;
			padding: 10px 16px 10px;
		}

		.copy {
			flex: 1 0 100%;
			gap: 3px;
		}

		/*
		 * And the sentence a step down (owner, 6 November 2026): at 27px with
		 * the touch lift, two lines of it and the eyebrow were a sixth of an
		 * iPhone before a filter. `--text-read-narrow` is 22px on a phone —
		 * still the largest type in the view, still the whole sentence. The
		 * header no longer stays on screen either: each view scrolls it away
		 * with the content (`ViewScroll`).
		 */
		.sentence {
			font-size: var(--text-read-narrow);
			line-height: 1.2;
		}

		.spacer {
			display: none;
		}
	}
</style>
