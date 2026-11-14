<script lang="ts">
	import { linkName, type NewsRow } from '$lib/domain/news';

	interface Props {
		item: NewsRow;
	}

	let { item }: Props = $props();

	const uid = $props.id();

	/*
	 * Read from the snippet, not the whole row. The row's own text would make
	 * its name the tag, the age, the headline and the full summary in one
	 * breath; the headline and where it goes is the name, the summary is the
	 * description, and "new tab" is said because the reader is about to leave.
	 */
	const name = $derived(item.url ? linkName(item.url, item.source) : undefined);
	const label = $derived(`${item.title} — ${name ? `${name}, ` : ''}opens in a new tab`);
</script>

{#snippet contents()}
	<span class="meta">
		{#if item.tag}
			<span class="tag">{item.tag}</span>
		{/if}
		{#if item.url}
			<!-- The source is named once, in the link, rather than twice on one line. -->
			{#if item.age}<span class="age">{item.age}</span>{/if}
			<span class="go">{name ?? 'Read article'} ↗</span>
		{:else if item.source || item.age}
			<span class="age">{[item.source, item.age].filter(Boolean).join(' · ')}</span>
		{/if}
	</span>
	<span class="text">
		<span class="title">{item.title}</span>
		{#if item.snippet}
			<span class="snippet" id="{uid}-snippet">{item.snippet}</span>
		{/if}
	</span>
{/snippet}

{#if item.url}
	<a
		class="item"
		href={item.url}
		target="_blank"
		rel="noopener noreferrer"
		aria-label={label}
		aria-describedby={item.snippet ? `${uid}-snippet` : undefined}
	>
		{@render contents()}
	</a>
{:else}
	<!-- Nothing to open: the headline is still worth reading, but it is not a
	     link and does not take focus as though it were one. -->
	<div class="item">
		{@render contents()}
	</div>
{/if}

<style>
	.item {
		display: flex;
		flex-direction: column;
		gap: 3px;
		width: 100%;
		padding: 8px 12px;
		border-bottom: 1px solid var(--ink-rule-soft);
		border-left: 2px solid transparent;
		color: inherit;
		text-decoration: none;
		transition: background var(--dur-hover) var(--ease);
	}

	/* Scoped to the link: a row that opens nothing shouldn't light up as though
	   it might. */
	a.item:hover {
		background: var(--accent-hover);
	}

	/* Inset, because the row is flush with its scroller and an outline drawn
	   outside it would be clipped away on two sides. */
	a.item:focus-visible {
		outline-offset: -2px;
		border-left-color: var(--accent);
		background: var(--accent-hover);
	}

	.meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 2px 7px;
	}

	.tag {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		padding: 1px 5px;
		border-radius: var(--r-pill);
		color: rgb(var(--ink) / 0.75);
		background: rgb(var(--ink) / 0.12);
		white-space: nowrap;
	}

	.age {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.go {
		font-size: var(--text-label);
		color: var(--accent-text);
		min-width: 0;
		overflow-wrap: anywhere;
	}

	a.item:hover .go {
		text-decoration: underline;
	}

	.text {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.title {
		font-size: var(--text-ui);
		line-height: 1.3;
		text-wrap: pretty;
		overflow-wrap: anywhere;
	}

	.snippet {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
		line-height: 1.4;
		text-wrap: pretty;
		overflow-wrap: anywhere;
	}
</style>
