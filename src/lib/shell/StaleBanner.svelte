<script lang="ts">
	import { feed } from '$lib/state/feed.svelte';
</script>

{#if feed.stale}
	<div class="banner" role="status">
		<span class="dot"></span>
		<span>Feed lost at {feed.asOf} ET · showing last known prices</span>
		<div class="spacer"></div>
		<button class="retry" onclick={() => feed.retry()}>Retry</button>
	</div>
{/if}

<style>
	.banner {
		flex: none;
		display: flex;
		align-items: center;
		gap: 9px;
		height: 30px;
		padding: 0 14px;
		background: oklch(0.65 0.2 25 / 0.16);
		border-bottom: 1px solid oklch(0.65 0.2 25 / 0.4);
		font-size: var(--text-ui);
	}

	.dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--down);
		display: block;
		flex: none;
		animation: pulse 1600ms linear infinite;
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

	.retry {
		font-size: var(--text-ui);
		color: var(--accent);
	}

	.retry:hover {
		color: var(--accent-text);
	}
</style>
