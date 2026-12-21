<script lang="ts">
	interface Props {
		/** "House filings could not be read · 503". */
		title: string;
		/** The source's own words. */
		words?: string;
		/** What still stands, so the reader knows the rest of the feed is sound. */
		note?: string;
		onretry?: () => void;
	}

	let { title, words, note, onretry }: Props = $props();
</script>

<!--
	One chamber that could not be read, scoped to that chamber: the states
	board's failed card. The rest of the feed stays drawn under it — the other
	chamber's rows, and the sentence counting only what it has.
-->
<div class="notice" role="alert">
	<svg class="icon" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
		<path d="M9 2.25 1.5 15.75h15z"></path>
		<path d="M9 7.5v3.75M9 13.5v.375"></path>
	</svg>
	<div class="copy">
		<p class="title">{title}</p>
		{#if words}<p class="words">“{words}”</p>{/if}
		{#if note}<p class="note">{note}</p>{/if}
	</div>
	{#if onretry}
		<button type="button" class="retry" onclick={onretry}>Retry</button>
	{/if}
</div>

<style>
	.notice {
		display: flex;
		align-items: flex-start;
		gap: 14px;
		padding: 16px;
		border: 1px solid var(--ink-line-strong);
		border-radius: var(--r-tile);
	}

	.icon {
		flex: none;
		margin-top: 2px;
		stroke: var(--down);
	}

	.copy {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	p {
		margin: 0;
	}

	.title {
		font-size: var(--text-ui);
		font-weight: 500;
	}

	.words {
		font-size: var(--text-row);
		color: var(--ink-secondary);
		overflow-wrap: anywhere;
	}

	.note {
		font-size: var(--text-small);
		color: var(--ink-tertiary);
	}

	.retry {
		flex: none;
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--ink-line-strong);
		border-radius: var(--r-control);
		font-size: var(--text-row);
		color: var(--ink-body);
		transition: background var(--dur-hover) var(--ease);
	}

	.retry:hover {
		background: var(--ink-hover);
	}
</style>
