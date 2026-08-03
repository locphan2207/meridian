<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** 9.5px accent eyebrow, e.g. "SCREENER". */
		eyebrow: string;
		/** The generated sentence — Newsreader, 25px. */
		sentence: string;
		/** Optional right-hand content: a reset button, a legend. */
		action?: Snippet;
	}

	let { eyebrow, sentence, action }: Props = $props();
</script>

<!--
	The header pattern The read established, reused verbatim as the headline of
	Market map and Screener: accent eyebrow over one Newsreader sentence, on the
	accent header wash.
-->
<header class="view-header">
	<div class="copy">
		<span class="eyebrow">{eyebrow}</span>
		<span class="sentence">{sentence}</span>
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
		border-bottom: 1px solid var(--ink-rule-soft);
		background: var(--header-wash);
	}

	.copy {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
	}

	.eyebrow {
		font-size: var(--text-micro);
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--accent);
	}

	.sentence {
		font-family: var(--font-display);
		font-size: var(--text-read);
		line-height: 1.15;
		letter-spacing: -0.012em;
		text-wrap: pretty;
	}

	.spacer {
		flex: 1;
	}
</style>
