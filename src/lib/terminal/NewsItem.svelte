<script lang="ts">
	import { linkName, type NewsRow } from '$lib/domain/news';

	interface Props {
		item: NewsRow;
	}

	let { item }: Props = $props();

	/*
	 * One item, three lines: the headline, the summary, then a meta line. The
	 * headline is the link that opens the publisher's page, so its accessible
	 * name is the headline and where it goes — "new tab" is said because the
	 * reader is about to leave. The source on the meta line opens the same page.
	 */
	const name = $derived(item.url ? linkName(item.url, item.source) : undefined);
	const label = $derived(`${item.title} — ${name ? `${name}, ` : ''}opens in a new tab`);
	/* Plain text, and only where the wire names one — sentence case as tagOf makes it. */
	const section = $derived(item.tag || undefined);
</script>

<article class="item" class:linked={!!item.url}>
	<h3 class="title">
		{#if item.url}
			<a class="head" href={item.url} target="_blank" rel="noopener noreferrer" aria-label={label}>{item.title}</a>
		{:else}
			<!-- Nothing to open: the headline is still worth reading, but it is not a
			     link and does not take focus as though it were one. -->
			{item.title}
		{/if}
	</h3>
	{#if item.snippet}
		<p class="snippet">{item.snippet}</p>
	{/if}
	{#if item.url || item.source || item.age || section}
		<p class="meta">
			{#if item.url}
				<!-- The source is named once, in the link, rather than twice on one line. -->
				<a class="go" href={item.url} target="_blank" rel="noopener noreferrer" aria-label={label}>{name ?? 'Read article'} ↗</a>
			{:else if item.source}
				<span>{item.source}</span>
			{/if}
			{#if item.age}
				{#if item.url || item.source}<span aria-hidden="true">·</span>{/if}
				<span class="age">{item.age}</span>
			{/if}
			{#if section}
				{#if item.url || item.source || item.age}<span aria-hidden="true">·</span>{/if}
				<span class="section">{section}</span>
			{/if}
		</p>
	{/if}
</article>

<style>
	.item {
		padding: 14px 12px;
		border-top: 1px solid var(--ink-rule-soft);
		transition: background var(--dur-hover) var(--ease);
	}

	.item:first-child {
		border-top: 0;
	}

	/* Scoped to an item that opens something: one that doesn't shouldn't light up
	   as though it might. */
	.item.linked:hover,
	.item.linked:focus-within {
		background: var(--accent-hover);
	}

	.title {
		margin: 0;
		max-width: 78ch;
		font-size: var(--text-body);
		font-weight: 600;
		line-height: 1.4;
		text-wrap: pretty;
		overflow-wrap: anywhere;
	}

	.head {
		color: var(--ink-body);
		text-decoration: none;
	}

	.head:hover {
		text-decoration: underline;
	}

	.snippet {
		margin: 5px 0 0;
		max-width: 84ch;
		font-size: var(--text-ui);
		line-height: 1.45;
		color: var(--ink-secondary);
		text-wrap: pretty;
		overflow-wrap: anywhere;
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		margin: 8px 0 0;
		font-size: var(--text-caption);
		color: var(--ink-tertiary);
	}

	.go {
		font-weight: 500;
		color: var(--accent-text);
		text-decoration: none;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.go:hover {
		text-decoration: underline;
	}

	.age {
		font-family: var(--font-num);
	}

	a:focus-visible {
		outline-offset: 1px;
	}

	/* Touch: the drawer's reading lift is +3px on every step, which would take the
	   headline to 19px. One step down the ladder each (lead, small, label) keeps
	   the board's order — 17, 15, 14 — and the headline still a step over the
	   summary. */
	@media (max-width: 1023px) {
		.title {
			font-size: var(--text-lead);
		}

		.snippet {
			font-size: var(--text-small);
		}

		.meta {
			font-size: var(--text-label);
			margin-top: 0;
		}

		/* The touch floor (--target, 44px) met by the links' own boxes rather than
		   a larger hit area: two hit areas that overlap split the overlap, and a
		   headline sits a few pixels over its meta line. The item's padding gives
		   back what the links' height takes. */
		.item {
			padding-block: 6px;
		}

		.head,
		.go {
			display: flex;
			align-items: center;
			min-height: var(--target);
		}

		.go {
			width: fit-content;
		}
	}
</style>
