<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<!--
	A view's body, header included: one scroller on a phone, nothing at all at
	768 and up.

	At desk width a view is a fixed header and filter block over a scroller of
	its own, and this is a transparent flex column that changes none of it. On
	a phone that arrangement pinned the header, its sentence and the filters
	over the content for good — measured at 390×844, Congress's pinned block
	was 60% of the view and the screener's left a 363px strip of rows between
	it and the pager. Below 768 this becomes the scroller instead, so the
	header and the filters scroll away with what they describe, and each view
	turns its own inner scroller into plain content (owner, 6 November 2026;
	`design/README.md`, History).

	Children do not shrink here: in a scrolling flex column a child that
	shrank would be squeezed to the viewport rather than scrolled past.
	`overflow-x` is stated so the column cannot quietly scroll sideways — see
	`sideways()` in `scripts/ui-check.mjs`.
-->
<div class="view-scroll">
	{@render children()}
</div>

<style>
	/* A view's panes, `--island-gap` apart over `--seam` from 768 up and
	   touching on `--panel` below it, where the gap is 0 (#193, #487). */
	.view-scroll {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: var(--island-gap);
		background: var(--seam);
		min-width: 0;
		min-height: 0;
	}

	@media (max-width: 767px) {
		.view-scroll {
			background: var(--panel);
			overflow-y: auto;
			overflow-x: hidden;
			/* The floating tab bar's room, so the last row scrolls clear of it
			   (#209). */
			padding-bottom: var(--dock-clear);
		}

		.view-scroll > :global(*) {
			flex-shrink: 0;
		}
	}
</style>
