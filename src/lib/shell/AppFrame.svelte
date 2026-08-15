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
		/* Full-frame overlays — the search panel and its scrim — position
		 * against this rather than the viewport. */
		position: relative;
	}
</style>
