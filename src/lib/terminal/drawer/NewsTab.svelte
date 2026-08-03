<script lang="ts">
	import { isDeskTag, news } from '$lib/data/mock/news';
	import { pct, direction } from '$lib/domain/format';
	import { terminal } from '$lib/state/terminal.svelte';

	let { symbol }: { symbol: string } = $props();

	const items = $derived(news(symbol));
	// Guard the index: switching symbols can leave it past the end of a shorter list.
	const active = $derived(items[terminal.newsIndex] ?? items[0]);
</script>

<div class="news">
	<div class="list">
		{#each items as item, i (item.title)}
			<button
				class="item"
				class:selected={item === active}
				onclick={() => (terminal.newsIndex = i)}
			>
				<span class="meta">
					<span class="tag" class:desk={isDeskTag(item.tag)}>{item.tag}</span>
					<span class="source">{item.src} · {item.time}</span>
					<span class="move" data-dir={direction(item.move)}>{pct(item.move, 1)}</span>
				</span>
				<span class="title">{item.title}</span>
				<span class="snippet">{item.snippet}</span>
			</button>
		{/each}
	</div>

	<article class="reader">
		<div class="meta">
			<span class="tag" class:desk={isDeskTag(active.tag)}>{active.tag}</span>
			<span class="source">{active.src} · {active.time}</span>
		</div>

		<h2>{active.title}</h2>

		{#each active.body.split('\n\n') as paragraph, i (i)}
			<p>{paragraph}</p>
		{/each}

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
	</article>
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
