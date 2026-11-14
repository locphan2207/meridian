<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<div class="frame">
	{@render children()}
</div>

<style>
	.frame {
		/* The app fills the window. It used to be a 1660×1010 card centred on the
		 * desk background with a radius, a hairline ring and a drop shadow —
		 * which read as a border around the whole product on any display wider
		 * than the design size, and wasted the space outside it. A terminal is
		 * the window, so the frame is the viewport now and `--desk` survives only
		 * as the (auth) card's backdrop. */
		width: 100%;
		height: 100dvh;
		background: var(--panel);
		overflow: hidden;
		display: flex;
		flex-direction: column;
		/* From 768 up the frame is the desk the regions sit on as islands
		 * (#193): the desk's own colour, `--island-gap` of it round the edge
		 * and between the bar, the banner and the workspace. It still fills
		 * the window — a margin, not a card round the product. Below 768 the
		 * gap is 0 and the views run edge to edge on the panel. */
		padding: var(--island-gap);
		gap: var(--island-gap);
		/* Full-frame overlays — the search panel and its scrim — position
		 * against this rather than the viewport. */
		position: relative;
	}

	@media (min-width: 768px) {
		.frame {
			background: var(--desk);
		}
	}
</style>
