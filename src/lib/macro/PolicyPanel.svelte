<script lang="ts">
	import type { ApiFomcMeeting, ApiPolicyRates } from '$lib/data/api';
	import { NONE, monthDay, numOr } from '$lib/domain/format';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/**
	 * Where the rate is set, and when it is next decided.
	 *
	 * The band comes from the New York Fed's own reference-rate feed rather than
	 * from a constant, and the date from the Board's calendar rather than from
	 * the release wire — the two facts a policy panel exists to state, each from
	 * the institution that publishes it.
	 */
	interface Props {
		rates: ApiPolicyRates | undefined;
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

<div class="panel island">
	<section class="block">
		<span class="label">Target range</span>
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

		<div class="rates">
			<div><span class="mini">EFFR</span><span class="figure">{numOr(rates?.effr)}%</span></div>
			<div><span class="mini">SOFR</span><span class="figure">{numOr(rates?.sofr)}%</span></div>
		</div>
	</section>

	<section class="block">
		<span class="label">Next decision</span>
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

		<div class="chips">
			{#if next?.projections}
				<span class="chip accent">Projections</span>
				<span class="chip accent">Press conference</span>
			{:else if next}
				<span class="chip">Decision only</span>
			{/if}
			{#if next?.note}
				<span class="chip">{next.note}</span>
			{/if}
		</div>
	</section>
</div>

<style>
	.panel {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.block {
		display: flex;
		flex-direction: column;
		padding: 13px 16px 15px;
	}

	/* The rule between the two halves; the island's edge is the outer one. */
	.block:not(:last-child) {
		border-right: 1px solid var(--ink-rule-faint);
	}

	.label {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.hero {
		margin: 7px 0 0;
		font-family: var(--font-display);
		font-size: var(--text-price);
		line-height: 1.1;
		letter-spacing: -0.015em;
	}

	.hero-loading {
		padding: 9px 0 4px;
	}

	.unit {
		font-size: var(--text-hero-stat);
		color: var(--ink-tertiary);
	}

	.caption {
		margin: 3px 0 0;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.rates {
		display: flex;
		gap: 18px;
		margin-top: auto;
		padding-top: 11px;
	}

	.rates div {
		display: flex;
		flex-direction: column;
		gap: 3px;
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
		color: var(--ink-value);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
		margin-top: auto;
		padding-top: 11px;
	}

	.chip {
		font-family: var(--font-num);
		padding: 3px 7px;
		border-radius: var(--r-chip);
		background: var(--ink-hover);
		color: var(--ink-tertiary);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.chip.accent {
		background: var(--accent-chip);
		color: var(--accent-text);
	}

	/*
	 * The phone: the target range and the next decision stack.
	 *
	 * Two `1fr` columns put a 32px serif figure and a 32px serif date in 178px
	 * each, so `3.50-3.75%` and `Sep 15-16` both sat one character from
	 * wrapping, and the meeting's two chips — the phone's whole answer to "does
	 * this one carry projections" — went to one per line under a half-width
	 * block. These are the two facts the view is opened for and they are worth
	 * the full width each.
	 *
	 * `margin-top: auto` on `.rates` and `.chips` is what held the two blocks'
	 * feet level while they were side by side. Stacked there is nothing to
	 * level against, so it collapses to nothing and the padding below does the
	 * spacing.
	 */
	@media (max-width: 767px) {
		.panel {
			grid-template-columns: minmax(0, 1fr);
		}

		.block {
			padding: 12px 12px 13px;
			border-right: none;
		}

		.block:not(:last-child) {
			border-bottom: 1px solid var(--ink-rule-faint);
		}

		.rates,
		.chips {
			padding-top: 9px;
		}
	}
</style>
