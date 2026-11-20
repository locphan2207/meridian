<script lang="ts">
	interface Props {
		title: string;
		detail: string;
		onretry?: () => void;
	}

	let { title, detail, onretry }: Props = $props();
</script>

<!--
	Errors are scoped to the panel that failed — the rest of the terminal keeps
	working. That's why this is a component you drop inside a panel rather than
	a route-level +error.svelte boundary.
-->
<div class="error" role="alert">
	<p class="title">{title}</p>
	<p class="detail">{detail}</p>
	{#if onretry}
		<button class="retry" onclick={onretry}>Try again</button>
	{/if}
</div>

<style>
	.error {
		margin: 16px;
		padding: 24px;
		border: 1px solid oklch(0.65 0.2 25 / 0.45);
		border-radius: var(--r-tile);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		text-align: center;
	}

	.title {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-body);
	}

	.detail {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
		max-width: 44ch;
		line-height: 1.45;
	}

	.retry {
		margin-top: 8px;
		font-size: var(--text-row);
		padding: 5px 11px;
		/* A tap target's floor on touch (`--target`, tokens.css). */
		min-height: var(--target);
		min-width: var(--target);
		border-radius: var(--r-control);
		border: 1px solid var(--accent);
		color: var(--accent-text);
		transition: background var(--dur-hover) var(--ease);
	}

	.retry:hover {
		background: var(--accent-hover);
	}
</style>
