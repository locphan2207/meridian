<script lang="ts">
	import type { Snippet } from 'svelte';
	import BrandPanel from '$lib/auth/BrandPanel.svelte';

	let { children }: { children: Snippet } = $props();
</script>

<!--
	The (auth) group has different chrome from (app): two islands on the desk,
	no top bar and no watchlist — same URL space, a different shell.

	The form comes first in the document and the brand panel second (#207), so
	a keyboard or a screen reader reaches the fields before anything a feed
	drew; from 1024 the panel is placed on the left, as the board draws it.
	Below 1024 the two stack in document order — the form, then the cards —
	because a phone that opened /signin came to sign in, and the panel's cards
	hold cleanly at 390 under it rather than being dropped (item 9).
-->
<div class="desk">
	<section class="form island" aria-label="Account">
		<div class="inner">
			{@render children()}
		</div>
	</section>

	<BrandPanel />
</div>

<style>
	.desk {
		min-height: 100dvh;
		background: var(--desk);
		padding: var(--island-gap);
		display: grid;
		grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
		gap: var(--island-gap);
	}

	/* The brand panel takes the left column from 1024; the form stays first in the DOM. */
	.desk > :global(.brand) {
		grid-column: 1;
		grid-row: 1;
	}

	.form {
		grid-column: 2;
		grid-row: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		padding: 48px 32px;
		min-width: 0;
	}

	.inner {
		width: 100%;
		max-width: 400px;
	}

	@media (max-width: 1023px) {
		.desk {
			grid-template-columns: minmax(0, 1fr);
			align-content: start;
		}

		.desk > :global(.brand),
		.form {
			grid-column: 1;
			grid-row: auto;
		}

		.form {
			padding: 40px 24px;
		}
	}

	@media (max-width: 767px) {
		.form {
			padding: 32px 16px;
		}
	}
</style>
