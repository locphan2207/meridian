<script lang="ts">
	import { outcome, type Failure } from '$lib/domain/failure';
	import type { Sentiment } from '$lib/domain/sentiment';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		s: Sentiment;
		/**
		 * Two reads, two flags. Stocktwits and Reddit settle on their own
		 * schedules, so each block waits on its own and neither holds the other
		 * dark. (Fear & greed, the market-wide index, is a card of its own on the
		 * Signals tab since #201.)
		 */
		crowdPending: boolean;
		socialPending: boolean;
		/**
		 * Why a read failed, per read. A failed read settles with nothing, and
		 * nothing is exactly what "no messages sampled" and "not being
		 * discussed" are drawn from — so without these an ApeWisdom outage told
		 * readers that SPY, third on Reddit that morning, was not being
		 * discussed. See `domain/failure.ts` for the order.
		 */
		crowdFailure?: Failure;
		socialFailure?: Failure;
	}

	let { s, crowdPending, socialPending, crowdFailure, socialFailure }: Props = $props();

	/*
	 * The evidence behind the board's Retail sentiment check, and the two
	 * readings that sit beside it without feeding it.
	 *
	 * Stocktwits comes first because it is the one the check reads. The split
	 * and the histogram are one sample — the same thirty-a-page messages over
	 * the same window — so they are one block with one caption, rather than two
	 * panels each restating what they were drawn from.
	 */
	const hasSplit = $derived(s.bull !== undefined && s.bear !== undefined);
	const sampled = $derived(hasSplit || s.buzz.length > 0);

	/*
	 * Require at least four hourly buckets to draw a histogram shape: a high-volume
	 * name whose 90-message sample spans minutes across one hour boundary yields
	 * only two buckets, which stretched across the card as two giant grey blocks
	 * resembling stuck skeletons (#518). Fewer than four hours is stated honestly
	 * in the caption instead.
	 */
	const HISTOGRAM_MIN_BARS = 4;

	/*
	 * Every hour in the histogram empty: the sample reaches back further than
	 * the bars do, and nobody has posted in the hours they cover. A row of
	 * zero-height bars reads as a chart that failed to draw, so say it.
	 */
	const quiet = $derived(s.buzz.length >= HISTOGRAM_MIN_BARS && s.buzz.every((bar) => bar.height === 0));

	/*
	 * What the sample *is*. 90% bullish over nine tagged messages and over nine
	 * hundred are different claims, so the counts travel with the split; the
	 * window says how much time those messages cover; the delta is the newest
	 * hour against the mean of the rest. Any part the read did not answer is
	 * left out rather than filled.
	 */
	const caption = $derived(
		[
			s.crowdSampled === undefined
				? undefined
				: s.crowdTagged === undefined
					? `${s.crowdSampled} sampled`
					: `${s.crowdTagged} tagged of ${s.crowdSampled} sampled`,
			s.buzzWindow,
			s.buzzDelta === undefined ? undefined : `latest hour ${s.buzzDelta} vs mean`
		]
			.filter(Boolean)
			.join(' · ')
	);

	/*
	 * Mentioned at all, which is a weaker claim than "has a series".
	 *
	 * Most listings are never mentioned, and that is the ordinary state rather
	 * than a gap — the server holds a complete snapshot of the hour and can say
	 * the name is verifiably not in it. So this branches on the count being
	 * present, never on it being non-zero.
	 */
	const mentioned = $derived(s.reddit.mentions !== undefined);

	const stocktwits = $derived(outcome(sampled, crowdPending, crowdFailure));
	const reddit = $derived(outcome(mentioned, socialPending, socialFailure));
</script>

<span class="section-label">Crowd</span>

<!-- Stocktwits: the bull/bear split of tagged messages, and how many there were
     hour by hour. -->
<div class="block">
	<span class="block-label">Stocktwits</span>

	{#if stocktwits === 'pending'}
		<Skeleton width="100%" height="22px" radius="var(--r-tag)" />
		<!-- Bars pulse rather than shimmer; a row of them reads as a histogram
		     waiting rather than as a histogram of zeros. -->
		<div class="buzz">
			{#each Array.from({ length: 14 }, (_, i) => i) as i (i)}
				<Skeleton width="100%" height="{28 + ((i * 37) % 55)}%" radius="2px" variant="bar" />
			{/each}
		</div>
		<Skeleton width="80%" height="9px" />
	{:else if stocktwits === 'data'}
		{#if hasSplit && s.bull !== undefined && s.bear !== undefined}
			<div class="split-head">
				<span class="split-bull">{s.bull.toFixed(0)}% bull</span>
				<span class="split-bear">{s.bear.toFixed(0)}% bear</span>
			</div>
			<div class="split" role="img" aria-label="{s.bull.toFixed(0)}% bullish, {s.bear.toFixed(0)}% bearish">
				{#if s.bull > 0}
					<span class="bull" style:width="{s.bull}%"></span>
				{/if}
				{#if s.bear > 0}
					<span class="bear" style:width="{s.bear}%"></span>
				{/if}
			</div>
		{:else}
			<p class="none">None of the sampled messages was tagged bull or bear.</p>
		{/if}

		<!-- Hours, not days. The real source pages thirty messages at a time,
		     so an active name covers a few hours of chatter — the caption states
		     whatever window was actually sampled rather than asserting one. -->
		{#if quiet}
			<p class="none">No messages in the last {s.buzz.length} hours.</p>
		{:else if s.buzz.length >= HISTOGRAM_MIN_BARS}
			<div class="buzz" aria-hidden="true">
				{#each s.buzz as bar, i (i)}
					<span class="bar" class:recent={bar.recent} style:height="{Math.max(bar.height, 4)}%"></span>
				{/each}
			</div>
			<!-- An hour per bar, ending at the hour of the read. The left end is
			     the first bar rather than "oldest": the sample can reach back
			     further than the bars do. -->
			<div class="axis"><span>{s.buzz.length}h ago</span><span>now</span></div>
		{/if}

		{#if caption}
			<span class="sub">{caption}</span>
		{/if}
	{:else if crowdFailure && stocktwits === 'refused'}
		<p class="none">{crowdFailure.message}</p>
	{:else if crowdFailure && stocktwits === 'failed'}
		<!-- The upstream's own words. A failure is not an empty sample. -->
		<p class="none">Stocktwits unavailable · {crowdFailure.message}</p>
	{:else}
		<p class="none">No messages sampled for this name.</p>
	{/if}
</div>

<!-- Reddit chatter. A second, independent crowd: Stocktwits above is a
     bull/bear split of tagged messages, this is mention volume across the
     investing subreddits. Kept in one group because they answer the same
     question, labelled separately because they are not the same sample. -->
<div class="block ruled">
	<span class="block-label">Reddit</span>

	{#if reddit === 'pending'}
		<Skeleton width="52%" height="18px" />
		<Skeleton width="100%" height="28px" radius="var(--r-tag)" />
		<Skeleton width="70%" height="9px" />
	{:else if reddit === 'data'}
		<div class="mention-row">
			<span class="mention-count">{s.reddit.mentions}</span>
			<span class="sub">
				mention{s.reddit.mentions === 1 ? '' : 's'}{s.reddit.rank ? ` · #${s.reddit.rank}` : ''}
			</span>
			{#if s.reddit.delta}
				<span class="delta">{s.reddit.delta}</span>
			{/if}
		</div>

		{#if s.reddit.bars.length >= 2}
			<div class="ticks" aria-hidden="true">
				{#each s.reddit.bars as bar, i (i)}
					<span class="tick" class:recent={bar.recent} style:height="{Math.max(bar.height, 3)}%"></span>
				{/each}
			</div>
			{#if s.reddit.window}
				<span class="sub">Mentions per hour · {s.reddit.window}</span>
			{/if}
		{/if}

		<!-- Tone is absent for most names. It must never render as a centred
		     needle: on a -1..1 scale, 0 is a reading of "balanced", not the
		     lack of one. -->
		{#if s.reddit.scoreLabel}
			<span class="sub">
				{s.reddit.scoreLabel} tone{s.reddit.comments
					? ` · ${s.reddit.comments} comment${s.reddit.comments === 1 ? '' : 's'}`
					: ''}
			</span>
		{/if}
	{:else if socialFailure && reddit === 'refused'}
		<!-- The server's sentence, verbatim: it names what is behind the wall. -->
		<p class="none">{socialFailure.message}</p>
	{:else if socialFailure && reddit === 'failed'}
		<!-- In the upstream's own words. "Not being discussed" is a claim about
		     the name, and a failed read makes no claim about it at all. -->
		<p class="none">Reddit chatter unavailable · {socialFailure.message}</p>
	{:else}
		<!-- Only an answered read with no mentions in it. -->
		<p class="none">Not being discussed on Reddit this hour.</p>
	{/if}

	{#if reddit !== 'pending' && s.reddit.note}
		<span class="sub dim">{s.reddit.note}</span>
	{/if}
</div>

<style>
	.block {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	/*
	 * Set off by a rule rather than a heading alone, because the three readings
	 * share a group and must not be read as one number.
	 */
	.ruled {
		padding-top: 12px;
		margin-top: 3px;
		border-top: 1px solid var(--ink-line);
	}

	.block-label {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		color: var(--ink-label);
	}

	.sub {
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.dim {
		color: var(--ink-tertiary);
	}

	.split-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 8px;
		font-family: var(--font-num);
		font-size: var(--text-small);
		font-weight: 600;
	}

	.split-bull {
		color: var(--verdict-bull-text);
	}

	.split-bear {
		color: var(--verdict-bear-text);
	}

	.split {
		display: flex;
		gap: 2px;
		height: 8px;
		border-radius: var(--r-bar);
		overflow: hidden;
		background: rgb(var(--ink) / 0.1);
	}

	.bull,
	.bear {
		display: block;
		height: 100%;
		border-radius: 2px;
	}

	.bull {
		background: var(--verdict-bull-strong);
	}

	.bear {
		background: var(--verdict-bear-strong);
	}

	.buzz {
		display: flex;
		align-items: flex-end;
		gap: 3px;
		height: 52px;
		padding-bottom: 3px;
		border-bottom: 1px solid var(--ink-line-faint);
	}

	.bar {
		flex: 1;
		max-width: 20px;
		border-radius: 2px;
		display: block;
		background: var(--ink-line-strong);
	}

	.bar.recent {
		background: var(--ink-secondary);
	}

	.axis {
		font-family: var(--font-num);
		display: flex;
		justify-content: space-between;
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.mention-row {
		display: flex;
		align-items: baseline;
		gap: 6px;
	}

	.mention-count {
		font-family: var(--font-num);
		font-size: var(--text-hero-stat);
		color: var(--ink-body);
	}

	/* Neutral by design, like the Stocktwits delta above. A rising mention
	 * count is not a verdict and not a price move, so it takes neither the
	 * verdict colours nor `--up`/`--down`: toned, it would read as "bullish"
	 * when all it means is "louder". The sign in the text carries the
	 * direction. */
	.delta {
		font-family: var(--font-num);
		margin-left: auto;
		font-size: var(--text-row);
		font-weight: 600;
		color: var(--ink-secondary);
	}

	/* A shape, not a scale — the bars are normalised to their own peak, so the
	 * axis is deliberately unlabelled. Never animated: the design forbids
	 * animating data on refresh. */
	.ticks {
		display: flex;
		align-items: flex-end;
		gap: 2px;
		height: 30px;
	}

	.tick {
		flex: 1;
		max-width: 20px;
		border-radius: 1px;
		background: var(--ink-line-strong);
		min-height: 1px;
	}

	.tick.recent {
		background: var(--ink-secondary);
	}

	/* An absence, stated. Reads as an answer rather than an error. */
	.none {
		margin: 0;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}
</style>
