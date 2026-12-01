<script lang="ts">
	import type { Snippet } from 'svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/**
	 * One section of the account page: its id (the URL hash), its eyebrow, and
	 * the three states it can be in before its rows (design §10).
	 *
	 * Loading draws the rows as skeletons while the navigation already works;
	 * a failed read is scoped to the section — "Your account did not load." and
	 * Retry — so it never takes the page's other sections or the shell with it.
	 */
	interface Props {
		id: string;
		title: string;
		status: 'loading' | 'failed' | 'ready';
		/** How many skeleton rows stand in while loading. */
		rows?: number;
		onretry?: () => void;
		children: Snippet;
	}

	let { id, title, status, rows = 2, onretry, children }: Props = $props();
</script>

<section {id} class="section" aria-labelledby="{id}-title">
	<h2 class="section-label" id="{id}-title">{title}</h2>

	{#if status === 'loading'}
		<div class="skeletons" aria-busy="true" aria-label="Loading {title}">
			{#each { length: rows } as _, i (i)}
				<div class="skeleton-row">
					<Skeleton width="30%" height="12px" />
					<Skeleton width="55%" height="10px" />
				</div>
			{/each}
		</div>
	{:else if status === 'failed'}
		<div class="failed" role="alert">
			<span>Your account did not load.</span>
			{#if onretry}
				<button class="action" onclick={onretry}>Retry</button>
			{/if}
		</div>
	{:else}
		<div class="rows">{@render children()}</div>
	{/if}
</section>

<style>
	.section {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 18px 20px 8px;
		/* Clear of the content island's top when a hash jumps here. */
		scroll-margin-top: 8px;
	}

	h2 {
		margin: 0;
		font-weight: 400;
	}

	.rows {
		display: flex;
		flex-direction: column;
	}

	.skeletons {
		display: flex;
		flex-direction: column;
	}

	.skeleton-row {
		display: flex;
		flex-direction: column;
		gap: 7px;
		padding: 16px 0;
		border-top: 1px solid var(--ink-rule-soft);
	}

	.skeleton-row:first-child {
		border-top: none;
	}

	.failed {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 16px;
		padding: 14px 0;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	@media (max-width: 767px) {
		.section {
			padding: 16px var(--phone-gutter) 6px;
		}
	}
</style>
