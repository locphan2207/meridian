<script lang="ts">
	import { NONE } from '$lib/domain/format';
	import type { Read } from '$lib/domain/theRead';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		read: Read;
		/** The checks are still waiting on their inputs — see the terminal page. */
		pending?: boolean;
	}

	let { read, pending = false }: Props = $props();

	/*
	 * The basis, stated where the number is.
	 *
	 * Conviction divides by the checks that *answered* — the module docblock in
	 * `domain/theRead.ts` argues that at length and it is right: dividing by seven
	 * when three answered reports uncertainty that isn't there. The cost is that
	 * one bullish check and six absent ones reads `100%`.
	 *
	 * The sentence already disclosed this, appending "(on 1 of 7 checks)". That
	 * was not enough: the disclosure sat in prose on the far left of the band
	 * while the number sat alone in a heavier face on the right, and a figure read
	 * at a glance is read without its footnote. So the denominator moves to the
	 * number it qualifies. The arithmetic is unchanged — this is a presentation
	 * fix for a presentation problem, and inventing a different divisor to make
	 * the number look humbler would be the worse answer.
	 *
	 * Shown only when something is actually missing; on a fully-answered name
	 * "on 7 of 7" is noise.
	 */
	const basis = $derived(
		read.absentCount > 0 ? `on ${read.answeredCount} of ${read.checks.length}` : undefined
	);

	/*
	 * Conviction over nothing is absent, not zero.
	 *
	 * `read()` returns `conviction: 0` when no check answered, which is the only
	 * sensible number for a numeric field — but rendering it as "0%" states a
	 * measurement. Zero conviction and no basis for a conviction are different
	 * claims, and this app's first rule is that a missing figure renders as NONE
	 * rather than as a plausible substitute. It showed a confident `0%` for every
	 * name whose reads had failed outright.
	 */
	const value = $derived(read.answeredCount === 0 ? NONE : `${read.conviction}%`);
</script>

<!-- Width is owned by CSS so the breakpoints can change it: 250 / 170 / auto. -->
<div class="conviction">
	<div class="top">
		<span class="label">Conviction</span>
		{#if pending}
			<Skeleton width="44px" height="15px" />
		{:else}
			<span class="value">
				{value}{#if basis}<span class="basis">{basis}</span>{/if}
			</span>
		{/if}
	</div>

	<!--
		One cell per check, in check order. Keyed by index rather than verdict so
		the cells animate in place when the symbol changes instead of being
		destroyed and recreated.

		While loading the cells stay — the board is always seven checks, and that
		is known before any of them answer — but they pulse rather than showing
		the flat grey of a settled ABSENT.
	-->
	<div class="meter">
		{#each read.meter as verdict, i (i)}
			{#if pending}
				<Skeleton width="100%" height="5px" radius="2px" variant="bar" />
			{:else}
				<span class="cell" data-verdict={verdict} style:animation-delay="{i * 50}ms"></span>
			{/if}
		{/each}
	</div>

	<div class="counts">
		{#if pending}
			<Skeleton width="38px" height="9px" />
			<Skeleton width="52px" height="9px" />
			<Skeleton width="34px" height="9px" />
		{:else}
			<span class="for">{read.forCount} for</span>
			<span class="against">{read.againstCount} against</span>
			<span>{read.flatCount} flat</span>
		{/if}
	</div>
</div>

<style>
	.conviction {
		flex: none;
		width: 250px;
		display: flex;
		flex-direction: column;
		gap: 7px;
	}

	/* 1280–1599 narrows the meter; below 768 it goes full width. */
	@media (max-width: 1599px) and (min-width: 768px) {
		.conviction {
			width: 170px;
		}
	}

	@media (max-width: 767px) {
		.conviction {
			width: auto;
		}
	}

	.top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	.label {
		font-size: var(--text-micro);
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.value {
		font-size: var(--text-control);
		font-weight: 600;
		display: flex;
		align-items: baseline;
		gap: 5px;
	}

	/* Quiet, and in the body face rather than the number's — it qualifies the
	   figure without competing with it. Sized so the pair still reads as one
	   value at a glance: "100% on 1 of 7". */
	.basis {
		font-size: var(--text-micro);
		font-weight: 400;
		color: var(--ink-caption-dim);
		white-space: nowrap;
	}

	.meter {
		display: flex;
		gap: 3px;
	}

	.cell {
		flex: 1;
		height: 5px;
		border-radius: 2px;
		display: block;
		background: rgb(var(--ink) / 0.18);
		transform-origin: left center;
		animation: fill var(--dur-meter) var(--ease) backwards;
	}

	.cell[data-verdict='BULLISH'] {
		background: var(--up);
	}

	.cell[data-verdict='BEARISH'] {
		background: var(--down);
	}

	@keyframes fill {
		from {
			transform: scaleX(0);
		}
		to {
			transform: scaleX(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.cell {
			animation: none;
		}
	}

	.counts {
		display: flex;
		gap: 14px;
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.for {
		color: var(--up);
	}

	.against {
		color: var(--down);
	}
</style>
