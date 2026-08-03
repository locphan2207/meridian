<script lang="ts">
	import ArrowUpRight from 'phosphor-svelte/lib/ArrowUpRight';
	import { sentiment } from '$lib/domain/sentiment';
	import { isDeskTag, news } from '$lib/data/mock/news';
	import { pct, direction } from '$lib/domain/format';
	import { terminal } from '$lib/state/terminal.svelte';

	let { symbol }: { symbol: string } = $props();

	const s = $derived(sentiment(symbol));
	const items = $derived(news(symbol));

	const summary = $derived([
		{ k: 'Analyst consensus', v: s.consensus, tone: 'accent' as const },
		{ k: 'Fear / greed', v: `${s.fg} · ${s.fgLabel}`, tone: s.fgTone },
		{ k: 'Retail crowd', v: `${s.bull}% bull`, tone: 'up' as const },
		{ k: 'Put / call', v: `${s.pcr.toFixed(2)} · ${s.pcrNote}`, tone: s.pcr > 1 ? 'down' : 'up' },
		{ k: 'Short interest', v: s.shortInterest, tone: 'plain' as const },
		{ k: 'Social buzz 14d', v: s.buzzDelta, tone: 'up' as const }
	]);

	function openSentiment() {
		terminal.selectTab('sentiment');
	}
</script>

<aside class="rail">
	<div class="head">
		<span class="section-label">Sentiment · {symbol}</span>
		<button class="open-tab" onclick={openSentiment}>
			Open tab <ArrowUpRight size={10} />
		</button>
	</div>

	<div class="summary">
		{#each summary as row (row.k)}
			<div class="line">
				<span class="k">{row.k}</span>
				<span class="v" data-tone={row.tone}>{row.v}</span>
			</div>
		{/each}
	</div>

	<div class="head bordered">
		<span class="section-label">Latest on {symbol}</span>
		<span class="hint">Newest first</span>
	</div>

	<div class="news">
		{#each items as item, i (item.title)}
			<button
				class="item"
				class:selected={i === terminal.newsIndex && terminal.tab === 'news'}
				onclick={() => {
					terminal.newsIndex = i;
					terminal.selectTab('news');
				}}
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
</aside>

<style>
	.rail {
		width: var(--right-rail-w);
		flex: none;
		border-left: 1px solid var(--ink-rule);
		display: flex;
		flex-direction: column;
		min-height: 0;
	}

	.head {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px 6px;
	}

	.bordered {
		border-top: 1px solid var(--ink-rule-soft);
		margin-top: 4px;
	}

	.open-tab {
		display: flex;
		align-items: center;
		gap: 3px;
		font-size: var(--text-label);
		color: var(--accent);
	}

	.hint {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.summary {
		flex: none;
		padding: 0 12px 8px;
	}

	.line {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 5px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
		font-size: var(--text-row);
	}

	.k {
		color: var(--ink-tertiary);
	}

	.v[data-tone='accent'] {
		color: var(--accent-text);
	}

	.v[data-tone='up'] {
		color: var(--up);
	}

	.v[data-tone='down'] {
		color: var(--down);
	}

	.v[data-tone='neutral'],
	.v[data-tone='plain'] {
		color: var(--ink-body);
	}

	.news {
		flex: 1;
		overflow: auto;
		min-height: 0;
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
		line-height: 1.3;
		text-wrap: pretty;
	}

	.snippet {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
		line-height: 1.4;
		text-wrap: pretty;
	}
</style>
