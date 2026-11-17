<script lang="ts">
	import { newsFeed } from '$lib/domain/news';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import NewsItem from '../NewsItem.svelte';

	interface Props {
		symbol: string;
		record: CompanyRecord;
	}

	let { symbol, record }: Props = $props();

	const feed = $derived(newsFeed(symbol, record.news));
	const items = $derived(feed.items);

	/*
	 * News settles on its own clock, ten minutes against the record's thirty, so
	 * it is tracked by its own flag rather than the record's `settled`.
	 *
	 * Both of the states below were previously drawn the same way — as an empty
	 * list. A reader could not tell a name whose wire had not answered yet from
	 * one with no coverage at all, and the first of those resolves into a full
	 * list a moment later while the second never does. `newsSettled` is what
	 * separates them.
	 */
	const pending = $derived(!record.newsSettled);
	const empty = $derived(record.newsSettled && items.length === 0);
</script>

<!--
	One list, and the rows are the links.

	There was a reading pane beside it. The wire carries no article bodies, so
	the pane's "body" was the summary the row already printed in full: it
	repeated the selected row's source, age, title and summary word for word and
	added only a link — and below 768 it was hidden, link and all, so on a phone
	no article could be opened. A headline that opens its article does the
	pane's one real job from the row itself.

	One column at every width rather than CSS columns, and no side column: a
	gutter for the age and source pushed every headline well in from the tab's
	edge. An item is the headline, the summary and one meta line, and the width
	goes to capped measures (78ch, 84ch) rather than to a gutter. Columns flowing
	down then across would put the sixth headline at the top of the second column
	and the twentieth below the fold of the first, so "newest first" would depend
	on spotting where a column breaks.
-->
<div class="news">
	{#if pending}
		<!-- Six, because that is roughly what fills the pane at this height: the
		     placeholder should suggest the shape of the answer, not a count. -->
		{#each Array.from({ length: 6 }, (_, i) => i) as i (i)}
			<div class="placeholder">
				<Skeleton width="38%" height="9px" />
				<Skeleton width="92%" height="11px" />
				<Skeleton width="64%" height="11px" />
			</div>
		{/each}
	{:else if empty}
		<!-- An absence, stated. The wire answered; it had nothing for this name. -->
		<p class="none">No recent coverage for {symbol}.</p>
	{/if}

	{#each items as item (item.id)}
		<NewsItem {item} />
	{/each}

	{#if feed.cites}
		<!-- GDELT's terms: any use cites the project and links to it. Once, under
		     the list, rather than on every row it contributed. -->
		<p class="cite">
			Further coverage collected from
			<a href="https://www.gdeltproject.org/" target="_blank" rel="noopener noreferrer">the GDELT Project</a>.
		</p>
	{/if}
</div>

<style>
	.news {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}

	/* Shares a row's box so the list doesn't reflow when the real headlines
	   replace it. */
	.placeholder {
		display: flex;
		flex-direction: column;
		gap: 5px;
		padding: 14px 12px;
		border-top: 1px solid var(--ink-rule-soft);
	}

	.cite {
		margin: 0;
		padding: 14px 12px;
		border-top: 1px solid var(--ink-rule-soft);
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.cite a {
		color: var(--accent-text);
	}

	/* An absence, stated. Reads as an answer rather than an error. */
	.none {
		margin: 0;
		padding: 12px;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}
</style>
