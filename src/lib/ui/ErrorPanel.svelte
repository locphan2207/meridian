<script lang="ts">
	import { feed } from '$lib/state/feed.svelte';
	import { errorForm, errorWords } from '$lib/domain/errorState';

	interface Props {
		title: string;
		detail: string;
		onretry?: () => void;
	}

	let { title, detail, onretry }: Props = $props();

	// The stale banner is the one loud message while the feed is down; a panel
	// then answers with a line. Rule and reasons: `domain/errorState.ts`.
	const form = $derived(errorForm(feed.stale));
	const words = $derived(errorWords(detail));
</script>

<!--
	Errors are scoped to the panel that failed — the rest of the terminal keeps
	working. That's why this is a component you drop inside a panel rather than
	a route-level +error.svelte boundary. Never red: red is a loss here (#446).
-->
{#if form === 'line'}
	<!-- The upstream's words ride on the title, as the banner's do. -->
	<div class="error line" data-error="line" role="status" title={words}>
		<span class="title">{title}</span>
		{#if onretry}
			<button class="retry" onclick={onretry}>Try again</button>
		{/if}
	</div>
{:else}
	<div class="error box" data-error="box" role="alert">
		<p class="title">{title}</p>
		{#if words}
			<p class="detail">{words}</p>
		{/if}
		{#if onretry}
			<button class="retry" onclick={onretry}>Try again</button>
		{/if}
	</div>
{/if}

<style>
	.line {
		margin: 12px 16px;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 12px;
		font-size: var(--text-ui);
		color: var(--ink-label);
	}

	.box {
		margin: 16px;
		padding: 24px;
		border: 1px solid var(--ink-line);
		border-radius: var(--r-tile);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		text-align: center;
	}

	.box .title {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-body);
		color: var(--ink-secondary);
	}

	.detail {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
		max-width: 44ch;
		line-height: 1.45;
	}

	/* A plain text link in the ink, never the accent and never a button's
	   outline: retrying is a quiet offer, not the screen's primary action. */
	.retry {
		font-size: var(--text-ui);
		color: var(--ink-secondary);
		text-decoration: underline;
		text-decoration-color: var(--ink-line-strong);
		text-underline-offset: 4px;
		padding: 4px 0;
		/* A tap target's floor on touch (`--target`, tokens.css). */
		min-height: var(--target);
		transition: color var(--dur-hover) var(--ease);
	}

	.retry:hover {
		color: var(--ink-body);
		text-decoration-color: currentColor;
	}
</style>
