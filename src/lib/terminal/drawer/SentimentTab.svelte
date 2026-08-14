<script lang="ts">
	import { monthDay, NONE, numOr, pctOr } from '$lib/domain/format';
	import type { Sentiment } from '$lib/domain/sentiment';
	import FearGreedDial from './FearGreedDial.svelte';

	let { s }: { s: Sentiment } = $props();

	/*
	 * All four `sim` tags that used to hang off these columns are gone.
	 *
	 * They were accurate: coverage went real when the recommendation endpoint
	 * answered, and the target, crowd and positioning columns could not, because
	 * the old vendor sold price targets and social sentiment and carried no
	 * options data at any price. Nasdaq publishes targets and short interest,
	 * Cboe publishes the chain, CNN the index and Stocktwits the crowd — none of
	 * them charging.
	 *
	 * What replaces the tags is the distinction real data actually has: a figure
	 * can be genuinely **absent**. A listing with no sell-side coverage has no
	 * consensus; one with no options has no put/call; a name nobody discusses has
	 * no crowd split. Each column says so where that happens.
	 */
	const covered = $derived(s.ratingCount !== undefined && s.ratingCount > 0);
	const hasCrowd = $derived(s.bull !== undefined && s.bear !== undefined);
</script>

<div class="columns">
	<!-- Coverage -->
	<div class="col">
		<span class="section-label">Coverage</span>

		{#if covered}
			<span class="verdict">{s.consensus ?? NONE}</span>
			<span class="sub">{s.ratingCount} firms · score {numOr(s.score)} / 5</span>

			<div class="bar">
				<span class="seg buy" style:width="{s.buyPct}%"></span>
				<span class="seg hold" style:width="{s.holdPct}%"></span>
				<span class="seg sell" style:width="{s.sellPct}%"></span>
			</div>
			<div class="counts">
				<span class="up-text">Buy {s.buy ?? 0}</span>
				<span class="dim">Hold {s.hold ?? 0}</span>
				<span class="down-text">Sell {s.sell ?? 0}</span>
			</div>
		{:else}
			<p class="none">No analyst coverage for this listing.</p>
		{/if}

		<div class="tile">
			<span class="tile-label">12-month target</span>
			<span class="tile-value">{numOr(s.ptAvg, 0)}</span>
			{#if s.upside !== undefined}
				<span class="tile-note" data-dir={s.upside >= 0 ? 'up' : 'down'}>
					{pctOr(s.upside, 1)} upside · range {numOr(s.ptLo, 0)}–{numOr(s.ptHi, 0)}
				</span>
			{:else}
				<span class="tile-note">No published target</span>
			{/if}
		</div>
	</div>

	<!-- Crowd. The dial is a market-wide index; the split below it is this
	     symbol's. Labelled so the two are not read as one reading. -->
	<div class="col">
		<span class="section-label">Crowd</span>
		<FearGreedDial {s} />
		<span class="sub centred dim">
			Fear &amp; greed is market-wide{s.fgAt ? ` · ${monthDay(new Date(s.fgAt).toISOString().slice(0, 10))}` : ''}
		</span>

		{#if hasCrowd}
			<div class="split">
				<span class="bull" style:width="{s.bull}%">{s.bull?.toFixed(0)}% bull</span>
				<span class="bear" style:width="{s.bear}%">{s.bear?.toFixed(0)}% bear</span>
			</div>
			<!-- What the split is *of*. 90% bullish over nine tagged messages and
			     over nine hundred are different claims. -->
			<span class="sub centred">
				{s.crowdTagged} tagged of {s.crowdSampled} sampled{s.buzzWindow ? ` · ${s.buzzWindow}` : ''}
			</span>
		{:else}
			<p class="none">No tagged messages for this name.</p>
		{/if}
	</div>

	<!-- Positioning -->
	<div class="col">
		<span class="section-label">Positioning</span>

		<div class="tile">
			<span class="tile-label">Put / call</span>
			<span class="tile-value" data-dir={s.pcr === undefined ? undefined : s.pcr > 1 ? 'down' : 'up'}>
				{numOr(s.pcr)}
			</span>
			<span class="tile-note">{s.pcrNote ?? 'No listed options'}</span>
		</div>

		<div class="tile">
			<span class="tile-label">Short interest</span>
			<span class="tile-value">{s.shortInterest ?? NONE}</span>
			<!-- Fortnightly reports, so the settlement date is the disclosure that
			     matters: this figure is legitimately weeks behind the price. -->
			<span class="tile-note">
				{s.shortAsOf ? `as of ${monthDay(s.shortAsOf)}` : (s.shortNote ?? 'Not reported')}
			</span>
		</div>

		<div class="tile">
			<span class="tile-label">Implied vol · 30d</span>
			<span class="tile-value">{s.iv30 ?? NONE}</span>
			<span class="tile-note">
				{s.ivRank === undefined ? 'No listed options' : `${s.ivRank.toFixed(0)}% vs realised`}
			</span>
		</div>
	</div>
</div>

<style>
	.columns {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
	}

	.col {
		padding: 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.col + .col {
		border-left: 1px solid var(--ink-rule-soft);
	}

	.verdict {
		font-family: var(--font-display);
		font-size: 25px;
		color: var(--accent-text);
	}

	.sub {
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.centred {
		text-align: center;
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
		background: var(--up);
	}

	.hold {
		background: rgb(var(--ink) / 0.35);
	}

	.sell {
		background: var(--down);
	}

	.counts {
		display: flex;
		gap: 14px;
		font-size: var(--text-row);
	}

	.up-text {
		color: var(--up);
	}

	.down-text {
		color: var(--down);
	}

	.dim {
		color: var(--ink-tertiary);
	}

	.split {
		display: flex;
		height: 22px;
		border-radius: var(--r-pill);
		overflow: hidden;
	}

	.bull,
	.bear {
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 10.5px;
		font-weight: 600;
		color: var(--panel);
	}

	.bull {
		background: var(--up);
	}

	.bear {
		background: var(--down);
	}

	.tile {
		background: var(--raised);
		border-radius: var(--r-control);
		padding: 9px 11px;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.tile-label {
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.4);
	}

	.tile-value {
		font-size: var(--text-hero-stat);
		font-weight: 600;
	}

	.tile-note {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	/* Below 768 the drawer's columns stack into one. */
	@media (max-width: 767px) {
		.columns {
			grid-template-columns: 1fr;
		}

		.col + .col {
			border-left: none;
			border-top: 1px solid var(--ink-rule-soft);
		}
	}

	/* An absence, stated. Reads as an answer rather than an error. */
	.none {
		margin: 0;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}
</style>
