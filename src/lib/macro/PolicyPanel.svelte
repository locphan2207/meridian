<script lang="ts">
	import type { ApiFomcMeeting, ApiPolicyRates } from '$lib/data/api';
	import { NONE, monthDay, numOr } from '$lib/domain/format';
	import { macroRange } from '$lib/domain/macro';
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
	}

	let { rates, next, sessions, pending }: Props = $props();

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
	Two masthead cells inside the unified Policy Masthead Strip (#493):
	target range and next decision stay semantically separate sections from
	separate publishers, separated by a 1px `--seam` hairline on desktop/tablet
	and an inner `--ink-line` rule two-up on a phone.
-->
<section class="block" aria-labelledby="macro-target">
	<h2 class="heading" id="macro-target">Target range</h2>
	{#if pending && !band}
		<div class="hero-loading"><Skeleton height="32px" width="72%" /></div>
	{:else}
		<p class="hero">
			{#if band}{band}<span class="unit">%</span>{:else}{NONE}{/if}
		</p>
	{/if}
	<p class="caption">
		{#if rates?.effectiveDate}
			Effective {monthDay(rates.effectiveDate)}
		{:else}
			&nbsp;
		{/if}
	</p>

	<dl class="rates">
		<div><dt class="mini">EFFR</dt><dd class="figure">{numOr(rates?.effr)}%</dd></div>
		<div><dt class="mini">SOFR</dt><dd class="figure">{numOr(rates?.sofr)}%</dd></div>
	</dl>
</section>

<section class="block" aria-labelledby="macro-next">
	<h2 class="heading" id="macro-next">Next decision</h2>
	{#if pending && !next}
		<div class="hero-loading"><Skeleton height="32px" width="80%" /></div>
	{:else}
		<p class="hero">
			{#if next}
				{macroRange(next.start, next.end)}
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
			<li class="plain">Rate decision</li>
		{/if}
		{#if next?.note}
			<li class="plain">{next.note}</li>
		{/if}
	</ul>
</section>

<style>
	/* A cell of the Policy Masthead Strip's horizontal band (`+page.svelte`). */
	.block {
		min-width: 0;
		display: flex;
		flex-direction: column;
		padding: 14px 16px;
		background: var(--panel);
	}

	.heading {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.hero {
		margin: 6px 0 0;
		font-family: var(--font-display);
		font-size: calc(38px * var(--type-scale) + var(--type-lift));
		font-weight: 500;
		line-height: 1.04;
		letter-spacing: -0.012em;
		white-space: nowrap;
	}

	.hero-loading {
		padding: 6px 0 4px;
	}

	.unit {
		font-size: var(--text-hero-stat);
		color: var(--ink-secondary);
	}

	.caption {
		margin: 5px 0 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	/* Anchored directly below the caption with a hairline rule rather than
	   `margin-top: auto` so the card never opens a ~120px void beside MedianPath (#519). */
	.rates {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
		margin: 14px 0 0;
		padding-top: 12px;
		border-top: 1px solid var(--ink-line-faint);
	}

	.rates dd {
		margin: 3px 0 0;
	}

	.mini {
		font-family: var(--font-num);
		font-size: var(--text-label);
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
		gap: 6px;
		margin: 14px 0 0;
		padding: 12px 0 0;
		border-top: 1px solid var(--ink-line-faint);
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

	/* At 1280–1439 the 3-column command band sits beside both left rails, so
	   the hero figure steps to `--text-member-name` (34px) to keep wide spans
	   like "Apr 30–May 1" and "3.50–3.75%" unclipped. */
	@media (min-width: 1280px) and (max-width: 1439px) {
		.block {
			padding: 14px 16px;
		}

		.hero {
			font-size: var(--text-member-name);
		}
	}

	/*
	 * The phone: two-up (#241). Regions run edge to edge below 768, so the
	 * page's grid puts these two side by side and draws the inner hairlines
	 * between them and along their foot.
	 */
	@media (max-width: 767px) {
		.block {
			padding: 14px;
			box-shadow: inset 0 -1px 0 var(--ink-line);
		}

		.block:first-child {
			box-shadow:
				inset -1px 0 0 var(--ink-line),
				inset 0 -1px 0 var(--ink-line);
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
