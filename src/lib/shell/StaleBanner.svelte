<script lang="ts">
	import { feed } from '$lib/state/feed.svelte';
	import { live } from '$lib/state/live.svelte';
</script>

<!-- The failure's own words ride on the title, as they did on the top bar's
     FEED ERROR chip before it was removed (November 2026). -->
{#if feed.stale}
	<div class="banner" role="status" title={live.error}>
		<span class="dot"></span>
		<span>Feed lost at {feed.asOf} · showing last known prices</span>
		<div class="spacer"></div>
		<button class="retry" onclick={() => feed.retry()}>Retry</button>
	</div>
{/if}

<style>
	.banner {
		flex: none;
		display: flex;
		align-items: center;
		gap: 8px;
		/* Grows rather than clips: at 390px the sentence takes two lines. */
		min-height: 32px;
		padding: 4px 16px;
		background: var(--notice-wash);
		border-bottom: 1px solid var(--notice-edge);
		font-size: var(--text-ui);
	}

	/* On the desk, a pane like the regions around it (#193): the same wash,
	   its edge drawn inside rather than as a rule under the top bar. */
	@media (min-width: 768px) {
		.banner {
			border-bottom: none;
			border-radius: var(--r-frame);
			box-shadow: inset 0 0 0 1px var(--notice-edge);
		}
	}

	.dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--notice);
		display: block;
		flex: none;
		animation: pulse var(--dur-pulse) linear infinite;
	}

	@keyframes pulse {
		0%,
		100% {
			opacity: 0.35;
		}
		50% {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.dot {
			animation: none;
		}
	}

	.spacer {
		flex: 1;
	}

	/* Ink, as ErrorPanel's "Try again" is (#446 A1, A2): the accent is kept
	   for the selection and the primary action. */
	.retry {
		font-size: var(--text-ui);
		color: var(--ink-body);
		text-decoration: underline;
		text-decoration-color: var(--ink-line-strong);
		text-underline-offset: 4px;
	}

	.retry:hover {
		text-decoration-color: currentColor;
	}
</style>
