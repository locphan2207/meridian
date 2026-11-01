<script lang="ts">
	import type { ApiCongressMember, ApiCongressTrade } from '$lib/data/api';
	import { FILING_LIMIT_DAYS } from '$lib/domain/congress';
	import {
		activityLabel,
		delayCaption,
		delaySentence,
		filingDelay,
		initials,
		mostActive
	} from '$lib/domain/congressFeed';
	import Skeleton from '$lib/ui/Skeleton.svelte';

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
	<section class="card" aria-labelledby="active-head">
		<h2 id="active-head" class="eyebrow">Most active · {span}</h2>
		{#if pending}
			{#each [0, 1, 2] as i (i)}
				<div class="person"><Skeleton width="26px" height="26px" radius="var(--r-round)" /><Skeleton width="60%" /></div>
			{/each}
		{:else if active.length}
			<ol class="list">
				{#each active as a (a.key)}
					<li>
						{#snippet row()}
							<span class="mark" aria-hidden="true">{initials(a.name)}</span>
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

	<section class="card" aria-labelledby="delay-head">
		<h2 id="delay-head" class="eyebrow">Filed after</h2>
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
	.side {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}

	.card {
		background: var(--raised);
		border-radius: var(--r-tile);
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.eyebrow {
		margin: 0;
		font-size: var(--text-micro);
		font-weight: 400;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.person {
		display: flex;
		align-items: center;
		gap: 10px;
		color: var(--ink-body);
		text-decoration: none;
	}

	a.person:hover .name {
		color: var(--accent-text);
	}

	.mark {
		flex: none;
		width: 26px;
		height: 26px;
		border-radius: var(--r-round);
		border: 1px solid var(--ink-border-soft);
		display: grid;
		place-items: center;
		font-size: var(--text-label);
		color: var(--ink-secondary);
	}

	.name {
		flex: 1;
		min-width: 0;
		font-size: var(--text-ui);
	}

	.count {
		font-size: var(--text-small);
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.figure {
		margin: 0;
		display: flex;
		align-items: baseline;
		gap: 6px;
	}

	.value {
		font-size: var(--text-hero-stat);
	}

	.caption {
		font-size: var(--text-small);
		color: var(--ink-tertiary);
	}

	.track {
		position: relative;
		height: 6px;
		border-radius: var(--r-round);
		background: var(--ink-rule);
	}

	.fill {
		position: absolute;
		inset: 0 auto 0 0;
		width: calc(var(--share) * 100%);
		border-radius: var(--r-round);
		background: var(--ink-tertiary);
	}

	.scale {
		margin: 0;
		display: flex;
		justify-content: space-between;
		font-size: var(--text-label);
		color: var(--ink-caption);
	}

	.note {
		margin: 0;
		font-size: var(--text-small);
		color: var(--ink-secondary);
		line-height: 1.45;
	}

	.none {
		margin: 0;
		color: var(--ink-tertiary);
	}
</style>
