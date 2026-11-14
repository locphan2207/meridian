<script lang="ts">
	import { outcome, type Failure } from '$lib/domain/failure';
	import { monthDay, readerClock } from '$lib/domain/format';
	import type { Sentiment } from '$lib/domain/sentiment';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import FearGreedDial from '../FearGreedDial.svelte';

	interface Props {
		s: Sentiment;
		/**
		 * Three reads, three flags. Stocktwits, Reddit and the market-wide index
		 * settle on their own schedules, so each block waits on its own and none
		 * holds the others dark.
		 */
		crowdPending: boolean;
		socialPending: boolean;
		tapePending: boolean;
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

	let { s, crowdPending, socialPending, tapePending, crowdFailure, socialFailure }: Props =
		$props();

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
	 * The narrowest share that still carries its own label inside the bar —
	 * "59% bear" needs about a quarter of the narrowest column. A thinner
	 * segment is drawn without one, and the label beside it already implies
	 * it; a 0% side is not drawn at all. Without this, MINT's 100% bull drew a
	 * zero-width "0% bear" whose text spilled past the pill and was clipped.
	 */
	const LABEL_MIN = 25;

	/*
	 * Every hour in the histogram empty: the sample reaches back further than
	 * the bars do, and nobody has posted in the hours they cover. A row of
	 * zero-height bars reads as a chart that failed to draw, so say it.
	 */
	const quiet = $derived(s.buzz.length >= 2 && s.buzz.every((bar) => bar.height === 0));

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
		<Skeleton width="100%" height="22px" radius="var(--r-pill)" />
		<!-- Bars pulse rather than shimmer; a row of them reads as a histogram
		     waiting rather than as a histogram of zeros. -->
		<div class="buzz">
			{#each Array.from({ length: 14 }, (_, i) => i) as i (i)}
				<Skeleton width="100%" height="{28 + ((i * 37) % 55)}%" radius="2px" variant="bar" />
			{/each}
		</div>
		<Skeleton width="80%" height="9px" />
	{:else if stocktwits === 'data'}
		{#if hasSplit}
			<div class="split">
				{#if s.bull}
					<span class="bull" style:width="{s.bull}%">
						{#if s.bull >= LABEL_MIN}{s.bull.toFixed(0)}% bull{/if}
					</span>
				{/if}
				{#if s.bear}
					<span class="bear" style:width="{s.bear}%">
						{#if s.bear >= LABEL_MIN}{s.bear.toFixed(0)}% bear{/if}
					</span>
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
		{:else if s.buzz.length >= 2}
			<!-- Two bars or more, as with Reddit's ticks: one bar is not a shape.
			     A sample that fits inside the current hour (SPY, where ninety
			     messages span minutes) drew a single full-width block; the caption
			     says what that sample covered instead. -->
			<div class="buzz" aria-hidden="true">
				{#each s.buzz as bar, i (i)}
					<span class="bar" class:recent={bar.recent} style:height="{bar.height}%"></span>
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
		<Skeleton width="100%" height="28px" radius="var(--r-pill)" />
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

<!-- Fear & greed is one index for the whole tape, not a property of this
     symbol, so it comes last and is labelled so — beside the symbol's own
     crowd, never read as one of its readings. -->
<div class="block ruled">
	<FearGreedDial {s} pending={tapePending} />
	<span class="sub centred dim">
		Fear &amp; greed is market-wide{s.fgAt ? ` · ${monthDay(readerClock(s.fgAt).date)}` : ''}
	</span>
</div>

<style>
	.block {
		display: flex;
		flex-direction: column;
		gap: 7px;
	}

	/*
	 * Set off by a rule rather than a heading alone, because the three readings
	 * share a group and must not be read as one number.
	 */
	.ruled {
		padding-top: 11px;
		margin-top: 3px;
		border-top: 1px solid var(--ink-rule-soft);
	}

	.block-label {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.sub {
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.centred {
		text-align: center;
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
		font-family: var(--font-num);
		display: flex;
		align-items: center;
		justify-content: center;
		white-space: nowrap;
		overflow: hidden;
		font-size: var(--text-caption);
		font-weight: 600;
		color: var(--panel);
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
		height: 64px;
	}

	.bar {
		flex: 1;
		border-radius: 2px;
		display: block;
		background: var(--ink-border);
	}

	.bar.recent {
		background: var(--ink-secondary);
	}

	.axis {
		font-family: var(--font-num);
		display: flex;
		justify-content: space-between;
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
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
		border-radius: 1px;
		background: var(--ink-border);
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
