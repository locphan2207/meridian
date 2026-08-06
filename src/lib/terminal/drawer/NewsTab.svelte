<script lang="ts">
	import { isDeskTag } from '$lib/data/mock/news';
	import { pct, direction } from '$lib/domain/format';
	import { newsFeed } from '$lib/domain/news';
	import { company } from '$lib/state/company.svelte';
	import { terminal } from '$lib/state/terminal.svelte';

	let { symbol }: { symbol: string } = $props();

	const feed = $derived(newsFeed(symbol, company.get(symbol).news));
	const items = $derived(feed.items);
	// Guard the index: switching symbols can leave it past the end of a shorter list.
	const active = $derived(items[terminal.newsIndex] ?? items[0]);
</script>

<div class="news">
	<div class="list">
		{#each items as item, i (item.id)}
			<button class="item" class:selected={item === active} onclick={() => (terminal.newsIndex = i)}>
				<span class="meta">
					{#if item.tag}
						<span class="tag" class:desk={isDeskTag(item.tag)}>{item.tag}</span>
					{/if}
					<span class="source">{item.source} · {item.age}</span>
					{#if item.move !== undefined}
						<span class="move" data-dir={direction(item.move)}>{pct(item.move, 1)}</span>
					{/if}
				</span>
				<span class="title">{item.title}</span>
				{#if item.snippet}
					<span class="snippet">{item.snippet}</span>
				{/if}
			</button>
		{/each}
	</div>

	{#if active}
		<article class="reader">
			<div class="meta">
				{#if active.tag}
					<span class="tag" class:desk={isDeskTag(active.tag)}>{active.tag}</span>
				{/if}
				<span class="source">{active.source} · {active.age}</span>
				{#if !feed.real}
					<span
						class="sim-tag"
						title="Simulated — written for the prototype. Add an API key to read the live wire."
					>
						sim
					</span>
				{/if}
			</div>

			<h2>{active.title}</h2>

			{#each active.body as paragraph, i (i)}
				<p>{paragraph}</p>
			{/each}

			<!-- A real article is a summary and a link: this vendor never returns a
			     body, so the pane offers the publisher rather than pretending to
			     hold the full text. -->
			{#if active.url}
				<a class="source-link" href={active.url} target="_blank" rel="noopener noreferrer">
					Read at {active.source} ↗
				</a>
			{/if}

			<!-- Desk analytics exist only for the written set. Scoring a real
			     article on move, volume and sentiment would mean inventing three
			     numbers and printing them beside real reporting. -->
			{#if active.move !== undefined}
				<div class="stats">
					<div class="stat">
						<span class="k">Move since</span>
						<span class="v" data-dir={direction(active.move)}>{pct(active.move, 1)}</span>
					</div>
					<div class="stat">
						<span class="k">Volume vs avg</span>
						<span class="v">{active.rvol}</span>
					</div>
					<div class="stat">
						<span class="k">Sentiment</span>
						<span class="v">{active.senti}</span>
					</div>
				</div>
			{/if}
		</article>
	{/if}
</div>

<style>
	.news {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: 1.1fr 1fr;
	}

	.list {
		overflow: auto;
		min-height: 0;
		border-right: 1px solid var(--ink-rule-soft);
	}

	.item {
		display: flex;
		flex-direction: column;
		gap: 3px;
		width: 100%;
		text-align: left;
		padding: 8px 12px;
		border-bottom: 1px solid var(--ink-rule-soft);
		border-left: 2px solid transparent;
		transition: background var(--dur-hover) var(--ease);
	}

	.item:hover {
		background: rgb(var(--accent-rgb) / 0.07);
	}

	.item.selected {
		border-left-color: var(--accent);
		background: var(--accent-hover);
	}

	.meta {
		display: flex;
		align-items: center;
		gap: 7px;
	}

	.tag {
		font-size: 9px;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		padding: 1px 5px;
		border-radius: var(--r-pill);
		color: rgb(var(--ink) / 0.75);
		background: rgb(var(--ink) / 0.12);
		white-space: nowrap;
	}

	.tag.desk {
		color: var(--accent-text);
		background: var(--accent-chip-active);
	}

	.source {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.move {
		margin-left: auto;
		font-size: var(--text-label);
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	.title {
		font-size: var(--text-ui);
		line-height: 1.35;
		text-wrap: pretty;
	}

	.snippet {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
		line-height: 1.4;
		text-wrap: pretty;
	}

	.reader {
		padding: 10px 14px;
		overflow: auto;
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 7px;
	}

	.reader h2 {
		margin: 0;
		font-size: 16px;
		font-weight: 500;
		line-height: 1.25;
		text-wrap: pretty;
	}

	.reader p {
		margin: 0;
		font-size: 12px;
		color: rgb(var(--ink) / 0.72);
		line-height: 1.5;
		text-wrap: pretty;
	}

	.source-link {
		align-self: flex-start;
		margin-top: 4px;
		font-size: var(--text-label);
		color: var(--accent-text);
		text-decoration: none;
	}

	.source-link:hover {
		text-decoration: underline;
	}

	.stats {
		display: flex;
		gap: 14px;
		padding-top: 5px;
		margin-top: auto;
		border-top: 1px solid var(--ink-rule-soft);
	}

	.stat {
		display: flex;
		flex-direction: column;
	}

	.k {
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.4);
	}

	.v {
		font-size: var(--text-ui);
	}

	/* Below 768 the reading pane drops; the list is the tab. */
	@media (max-width: 767px) {
		.news {
			grid-template-columns: 1fr;
		}

		.list {
			border-right: none;
		}

		.reader {
			display: none;
		}
	}
</style>
