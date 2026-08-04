<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<div class="desk">
	<div class="frame">
		{@render children()}
	</div>
</div>

<style>
	.desk {
		min-height: 100dvh;
		background: var(--desk);
		display: grid;
		place-items: center;
	}

	.frame {
		/* Design size is 1660×1010. `min()` keeps it usable on a smaller
		 * viewport until the real breakpoints land — see the Responsive
		 * section of DESIGN.md. */
		width: min(var(--frame-w), 100vw);
		height: min(var(--frame-h), 100dvh);
		background: var(--panel);
		border-radius: var(--r-frame);
		box-shadow: var(--frame-shadow);
		overflow: hidden;
		display: flex;
		flex-direction: column;
		/* Full-frame overlays — the search panel and its scrim — position
		 * against this, so they stay inside the radius rather than the viewport. */
		position: relative;
	}
</style>
