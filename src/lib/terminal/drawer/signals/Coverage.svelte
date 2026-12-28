<script lang="ts">
	import { NONE, numOr, pctOr } from '$lib/domain/format';
	import { clampedLabelLeft, firmCount, type Sentiment } from '$lib/domain/sentiment';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		s: Sentiment;
		/**
		 * The company record is still out.
		 *
		 * Load-bearing here in a way it is not in a stat grid: the fallback below
		 * is a *sentence* — "No analyst coverage for this listing." — and an
		 * un-arrived record is indistinguishable from an uncovered one in `s`.
		 * Without this the panel spent the whole load asserting something false
		 * about names that turn out to have thirty analysts on them.
		 */
		pending?: boolean;
	}

	let { s, pending = false }: Props = $props();

	/*
	 * Both `sim` tags that used to live here are gone.
	 *
	 * One sat on the ratings bar, set whenever the recommendation counts had not
	 * been fetched; the other sat permanently on the 12-month target, because
	 * price targets were a premium endpoint on the old vendor and so were invented
	 * for every symbol on every tier. Nasdaq publishes both without a key.
	 *
	 * What replaces them is the distinction that is actually true of real data:
	 * a name can have **no analyst coverage at all**, which is ordinary for an
	 * ETF or a recent listing. That is an absence to state, not a simulation to
	 * apologise for.
	 */
	const covered = $derived(s.ratingCount !== undefined && s.ratingCount > 0);
	const hasTarget = $derived(s.ptAvg !== undefined);

	let scaleW = $state(0);
	let avgW = $state(0);
	const avgLeft = $derived(
		s.avgPct !== undefined && scaleW > 0 && avgW > 0
			? clampedLabelLeft(s.avgPct, scaleW, avgW)
			: undefined
	);

	/*
	 * The evidence behind the board's Analyst consensus check, and the one
	 * drawing of it. It used to be drawn three times — this panel on Overview,
	 * a Coverage column on the Sentiment tab, and a second target scale beside
	 * the board — and now lives only here, as Signals' Coverage group.
	 */
</script>

<div class="block">
	<span class="section-label">
		Coverage{covered && !pending ? ` · ${firmCount(s.ratingCount ?? 0)}` : ''}
	</span>

	{#if pending}
		<div class="verdict-line"><Skeleton width="86px" height="20px" /></div>
		<Skeleton width="100%" height="6px" radius="3px" variant="bar" />
		<Skeleton width="132px" height="10px" />
	{:else if covered}
		<div class="verdict-line">
			<!-- The published word or nothing. With firms on record and no word,
			     the buckets below are still real; a consensus is not, and one
			     derived from them would claim what the source never said. -->
			{#if s.consensus}
				<span class="verdict">{s.consensus}</span>
			{:else}
				<span class="verdict unpublished">No published consensus</span>
			{/if}
			<span class="score">score {numOr(s.score)} / 5</span>
		</div>

		<div class="bar">
			<span class="seg buy" style:width="{s.buyPct}%"></span>
			<span class="seg hold" style:width="{s.holdPct}%"></span>
			<span class="seg sell" style:width="{s.sellPct}%"></span>
		</div>

		<div class="counts">
			<span class="buy-text">Buy {s.buy ?? 0}</span>
			<span class="hold-text">Hold {s.hold ?? 0}</span>
			<span class="sell-text">Sell {s.sell ?? 0}</span>
		</div>
	{:else}
		<!-- Not a failure and not a placeholder: plenty of listings are simply not
		     covered by sell-side analysts. Saying so is the whole answer. -->
		<p class="none">No analyst coverage for this listing.</p>
	{/if}

	<!-- The target as a scale: the ends are the range, the bar the average,
	     the dot the price now — upside is the gap you can see, and the callout
	     sits directly beneath the average tick mark (edge-clamped so it never
	     overflows either end of the track, #518). -->
	<span class="section-label target-label">12-month target</span>

	{#if pending}
		<Skeleton width="100%" height="18px" radius="3px" />
		<Skeleton width="118px" height="10px" />
	{:else if hasTarget}
		<div class="target-scale">
			<div class="scale" bind:clientWidth={scaleW}>
				<span class="track"></span>
				{#if s.avgPct !== undefined}<span class="avg" style:left="{s.avgPct}%"></span>{/if}
				{#if s.nowPct !== undefined}<span class="now" style:left="{s.nowPct}%"></span>{/if}
			</div>

			<div class="avg-row">
				<span
					class="avg-text"
					class:positioned={avgLeft !== undefined}
					style:left={avgLeft !== undefined ? `${avgLeft}px` : undefined}
					bind:clientWidth={avgW}
				>
					avg {numOr(s.ptAvg, 0)}{#if s.upside !== undefined} · {pctOr(s.upside, 1)} upside{/if}
				</span>
			</div>

			<div class="scale-legend">
				<span>{numOr(s.ptLo, 0)}</span>
				<span>{numOr(s.ptHi, 0)}</span>
			</div>
		</div>
	{:else if s.ptWithheld}
		<!-- Published, but not shown in shares we can vouch for: absent, a dash. -->
		<p class="withheld">{NONE}</p>
	{:else}
		<p class="none">No published price target.</p>
	{/if}
</div>

<style>
	.block {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.verdict-line {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}

	.verdict {
		font-family: var(--font-display);
		font-size: calc(25px * var(--type-scale) + var(--type-lift));
		color: var(--ink-body);
	}

	.unpublished {
		font-family: inherit;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.score {
		font-family: var(--font-num);
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.bar {
		display: flex;
		height: 6px;
		border-radius: 3px;
		overflow: hidden;
		background: rgb(var(--ink) / 0.1);
	}

	.seg {
		display: block;
	}

	.buy {
		background: var(--verdict-bull-strong);
	}

	.hold {
		background: rgb(var(--ink) / 0.35);
	}

	.sell {
		background: var(--verdict-bear-strong);
	}

	.counts {
		display: flex;
		gap: 14px;
		font-size: var(--text-row);
	}

	.buy-text {
		color: var(--verdict-bull-text);
	}

	.hold-text {
		color: var(--ink-tertiary);
	}

	.sell-text {
		color: var(--verdict-bear-text);
	}

	.target-label {
		margin-top: 6px;
	}

	.target-scale {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.scale {
		position: relative;
		height: 16px;
	}

	.track {
		position: absolute;
		left: 0;
		right: 0;
		top: 7px;
		height: 2px;
		background: rgb(var(--ink) / 0.14);
		display: block;
	}

	.avg {
		position: absolute;
		top: 0;
		width: 2px;
		height: 16px;
		background: var(--ink-body);
		transform: translateX(-50%);
		display: block;
	}

	.now {
		position: absolute;
		top: 2px;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--ink-body);
		transform: translateX(-50%);
		display: block;
		box-shadow: 0 0 0 3px var(--panel);
	}

	.avg-row {
		position: relative;
		min-height: 16px;
		font-family: var(--font-num);
		font-size: var(--text-label);
	}

	.avg-text {
		display: inline-block;
		white-space: nowrap;
		color: var(--ink-tertiary);
	}

	.avg-text.positioned {
		position: absolute;
		top: 0;
	}

	.scale-legend {
		display: flex;
		justify-content: space-between;
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	/* An absence, stated. Same weight as a value so it reads as an answer rather
	   than an error. */
	.none,
	.withheld {
		margin: 0;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}
</style>