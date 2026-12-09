<script lang="ts">
	import type { ApiFomcMeeting, ApiPolicyRates } from '$lib/data/api';
	import { NONE, monthDay, numOr } from '$lib/domain/format';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import Diamond from './Diamond.svelte';

	/**
	 * Where the rate is set, and when it is next decided.
	 *
	 * The band comes from the New York Fed's own reference-rate feed rather than
	 * from a constant, and the date from the Board's calendar rather than from
	 * the release wire — the two facts a policy panel exists to state, each from
	 * the institution that publishes it.
	 */
	interface Props {
		rates: Partial<ApiPolicyRates> | undefined;
		next: ApiFomcMeeting | undefined;
		sessions: number | undefined;
		pending: boolean;
		/**
		 * The free slice (#361): the band dated by the day it was set, and no
		 * EFFR or SOFR, which the server withheld — not drawn as dashes, which
		 * would say the desk published none.
		 */
		preview?: boolean;
	}

	let { rates, next, sessions, pending, preview = false }: Props = $props();

	/**
	 * "Set Sep 17", from the New York Fed's history (`rangeSince`); the year
	 * too when it is not the effective date's. Absent, the card keeps
	 * "Effective {date}" — never a guessed date.
	 */
	const set = $derived.by(() => {
		const since = rates?.rangeSince;
		if (!preview || !since) return undefined;
		const year = since.slice(0, 4);
		return rates?.effectiveDate?.startsWith(year) ? monthDay(since) : `${monthDay(since)}, ${year}`;
	});

	const band = $derived(
		rates?.targetLow !== undefined && rates?.targetHigh !== undefined
			? `${rates.targetLow.toFixed(2)}–${rates.targetHigh.toFixed(2)}`
			: undefined
	);

	const countdown = $derived(
		sessions === undefined
			? NONE
			: sessions === 0
				? 'Today'
				: sessions === 1
					? '1 session away'
					: `${sessions} sessions away`
	);
</script>

<!--
	Two islands, not one panel split by a rule (#241): the target range and the
	next decision are separate facts from separate publishers. Both are flex
	items of the page's top row, which wraps; on a phone they sit two-up.
-->
<section class="block island" aria-labelledby="macro-target">
	<h2 class="heading" id="macro-target">Target range</h2>
	{#if pending && !band}
		<div class="hero-loading"><Skeleton height="32px" width="72%" /></div>
	{:else}
		<p class="hero">
			{#if band}{band}<span class="unit">%</span>{:else}{NONE}{/if}
		</p>
	{/if}
	<p class="caption">
		{#if set}
			Set {set}
		{:else if rates?.effectiveDate}
			Effective {monthDay(rates.effectiveDate)}
		{:else}
			&nbsp;
		{/if}
	</p>

	{#if !preview}
		<dl class="rates">
			<div><dt class="mini">EFFR</dt><dd class="figure">{numOr(rates?.effr)}%</dd></div>
			<div><dt class="mini">SOFR</dt><dd class="figure">{numOr(rates?.sofr)}%</dd></div>
		</dl>
	{/if}
</section>

<section class="block island" aria-labelledby="macro-next">
	<h2 class="heading" id="macro-next">Next decision</h2>
	{#if pending && !next}
		<div class="hero-loading"><Skeleton height="32px" width="80%" /></div>
	{:else}
		<p class="hero">
			{#if next}
				<!-- Month once, on the first day: `Sep 15–16`, not `15–Sep 16`. A
				     meeting spanning a month end carries both. -->
				{monthDay(next.start)}–{next.start.slice(5, 7) === next.end.slice(5, 7)
					? next.end.slice(8)
					: monthDay(next.end)}
			{:else}
				{NONE}
			{/if}
		</p>
	{/if}
	<p class="caption">{next ? countdown : 'No meeting on the published calendar'}</p>

	<!-- A mark and words, not chips (#241): nothing here can be pressed, so
	     nothing here is drawn as a control. -->
	<ul class="marks">
		{#if next?.projections}
			<li><Diamond tone="ink" />Carries projections</li>
			<li><Diamond tone="ink" />Press conference</li>
		{:else if next}
			<li class="plain">Decision only</li>
		{/if}
		{#if next?.note}
			<li class="plain">{next.note}</li>
		{/if}
	</ul>
</section>

<style>
	/* A flex item of the page's top row, which wraps (`+page.svelte`). */
	.block {
		flex: 1 1 250px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		padding: 18px 20px;
	}

	.heading {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.hero {
		margin: 10px 0 0;
		font-family: var(--font-display);
		font-size: var(--text-price);
		font-weight: 500;
		line-height: 1;
		letter-spacing: -0.01em;
		white-space: nowrap;
	}

	.hero-loading {
		padding: 10px 0 4px;
	}

	.unit {
		font-size: var(--text-hero-stat);
		color: var(--ink-secondary);
	}

	.caption {
		margin: 8px 0 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.rates {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
		margin: auto 0 0;
		padding-top: 22px;
	}

	.rates dd {
		margin: 4px 0 0;
	}

	.mini {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.figure {
		font-family: var(--font-num);
		font-size: var(--text-body);
		color: var(--ink-body);
	}

	.marks {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin: auto 0 0;
		padding: 22px 0 0;
		list-style: none;
		font-size: var(--text-ui);
	}

	.marks li {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.marks li.plain {
		color: var(--ink-secondary);
	}

	/*
	 * The phone: two-up (#241). Islands run edge to edge below 768, so the
	 * page's grid puts these two side by side and the left one draws the rule
	 * between them. A 46px serif in a half-width block would wrap, so the hero
	 * steps down to the symbol's size.
	 */
	@media (max-width: 767px) {
		.block {
			padding: 14px;
		}

		.block:first-child {
			box-shadow:
				inset -1px 0 0 var(--ink-rule-soft),
				inset 0 -1px 0 var(--ink-rule-soft);
		}

		.hero {
			margin-top: 8px;
			font-size: var(--text-symbol);
		}

		.unit {
			font-size: var(--text-control);
		}

		.caption {
			margin-top: 6px;
		}

		.rates {
			gap: 8px;
			padding-top: 14px;
		}

		.rates dd {
			margin-top: 3px;
		}

		.marks {
			gap: 6px;
			padding-top: 14px;
		}
	}
</style>
