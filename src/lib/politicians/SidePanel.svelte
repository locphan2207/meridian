<script lang="ts">
	import type { ApiCongressMember, ApiCongressTrade } from '$lib/data/api';
	import { FILING_LIMIT_DAYS } from '$lib/domain/congress';
	import {
		activityLabel,
		delayCaption,
		delaySentence,
		filingDelay,
		mostActive
	} from '$lib/domain/congressFeed';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import MemberMark from './MemberMark.svelte';

	interface Props {
		trades: ApiCongressTrade[];
		members: Record<string, ApiCongressMember>;
		/** `14 days`, for the eyebrow. */
		span: string;
		pending: boolean;
	}

	let { trades, members, span, pending }: Props = $props();

	const active = $derived(mostActive(trades, members));
	const delay = $derived(filingDelay(trades));
	/** The median against the limit, as a share of the bar; a late median fills it. */
	const share = $derived(delay ? Math.max(0, Math.min(1, delay.median / FILING_LIMIT_DAYS)) : 0);
</script>

<!--
	Beside the table: who disclosed the most in the window, and how long the
	filings took against the STOCK Act's 45 days. Both count the window's rows,
	never paper (owner, 1 November 2026), and neither follows the filters — they
	describe the window the header sentence describes.
-->
<aside class="side">
	<section class="card island" aria-labelledby="active-head">
		<h2 id="active-head" class="head">Most active <span class="span">· {span}</span></h2>
		{#if pending}
			{#each [0, 1, 2] as i (i)}
				<div class="person"><Skeleton width="26px" height="26px" radius="var(--r-round)" /><Skeleton width="60%" /></div>
			{/each}
		{:else if active.length}
			<ol class="list">
				{#each active as a (a.key)}
					<li>
						{#snippet row()}
							<MemberMark name={a.name} id={a.member} size="panel" />
							<span class="name">{a.name}</span>
							<span class="count">{activityLabel(a)}</span>
						{/snippet}
						{#if a.member}
							<a class="person" href="/politicians/{a.member}">{@render row()}</a>
						{:else}
							<span class="person">{@render row()}</span>
						{/if}
					</li>
				{/each}
			</ol>
		{:else}
			<p class="none">—</p>
		{/if}
	</section>

	<section class="card island" aria-labelledby="delay-head">
		<h2 id="delay-head" class="head">Filed after</h2>
		{#if pending}
			<Skeleton width="40%" height="19px" />
			<Skeleton height="6px" />
		{:else if delay}
			<p class="figure"><span class="value">{delay.median}</span><span class="caption">{delayCaption(delay)}</span></p>
			<div class="track" aria-hidden="true"><span class="fill" style:--share={share}></span></div>
			<p class="scale"><span>0</span><span>{FILING_LIMIT_DAYS} days — the limit</span></p>
			<p class="note">{delaySentence(delay)}</p>
		{:else}
			<p class="none">—</p>
		{/if}
	</section>
</aside>

<style>
	/* Two islands of their own beside the feed's (#246), on the board's
	 * surfaces: a plain heading, 44px rows, the delay's figure in the mono. */
	.side {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: var(--island-gap);
		background: var(--seam);
	}

	.card {
		padding: 14px 16px 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.card:last-child {
		flex: 1;
	}

	.head {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
	}

	.span {
		font-weight: 400;
		color: var(--ink-label);
	}

	.list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
	}

	.person {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		color: var(--ink-body);
		text-decoration: none;
	}

	a.person:hover .name {
		color: var(--accent-text);
	}

	.name {
		flex: 1;
		min-width: 0;
		font-size: var(--text-ui);
	}

	.count {
		font-family: var(--font-num);
		font-size: var(--text-small);
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.figure {
		margin: 0;
		display: flex;
		align-items: baseline;
		gap: 8px;
	}

	.value {
		font-family: var(--font-num);
		font-size: var(--text-page-title);
		line-height: 1;
	}

	.caption {
		font-size: var(--text-ui);
		color: var(--ink-secondary);
	}

	.track {
		position: relative;
		height: 8px;
		margin-top: 4px;
		border-radius: var(--r-tag);
		background: var(--ink-line);
	}

	.fill {
		position: absolute;
		inset: 0 auto 0 0;
		width: calc(var(--share) * 100%);
		border-radius: var(--r-tag);
		background: var(--ink-secondary);
	}

	.scale {
		font-family: var(--font-num);
		margin: 0;
		display: flex;
		justify-content: space-between;
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.note {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
		line-height: 1.45;
	}

	.none {
		margin: 0;
		color: var(--ink-tertiary);
	}

	/* Below 768 the islands touch (the gap is 0) and the column is the
	 * feed's width, so the cards keep the view's gutter. */
	@media (max-width: 767px) {
		.side {
			flex: none;
			background: var(--panel);
		}

		.card {
			padding: 14px 16px 16px;
		}

		.card:last-child {
			flex: none;
		}
	}
</style>
