<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import BrandPanel from '$lib/auth/BrandPanel.svelte';
	import { metrics } from '$lib/state/metrics.svelte';

	let { children }: { children: Snippet } = $props();

	onMount(() => {
		metrics.resetLastPageView();
		metrics.trackVisitOnce();
	});
</script>

<!--
	The (auth) group has different chrome from (app): a flush split canvas
	divided by a 1px `--seam` — BrandPanel on `--panel` and the form pane on
	`--panel-chrome`, no top bar and no watchlist.

	The form comes first in the document and the brand panel second (#207), so
	a keyboard or a screen reader reaches the fields before anything a feed
	drew; from 1024 the panel is placed on the left, as the board draws it.
	Below 1024 the two stack in document order — the form, then the cards —
	because a phone that opened /signin came to sign in, and the panel's cards
	hold cleanly at 390 under it rather than being dropped (item 9).
-->
<div class="desk">
	<section class="form" aria-label="Account">
		<div class="inner">
			{@render children()}
		</div>
	</section>

	<BrandPanel />
</div>

<style>
	.desk {
		min-height: 100dvh;
		background: var(--seam);
		padding: 0;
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
		background: var(--panel-chrome);
		min-width: 0;
	}

	.inner {
		width: 100%;
		max-width: 400px;
	}

	@media (max-width: 1023px) {
		.desk {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: auto 1fr;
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
		.desk {
			background: var(--panel);
		}

		.form {
			padding: 32px var(--phone-gutter);
			box-shadow: inset 0 -1px 0 var(--seam);
		}
	}
</style>
