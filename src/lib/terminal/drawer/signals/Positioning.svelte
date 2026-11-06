<script lang="ts">
	import { NONE, numOr } from '$lib/domain/format';
	import { shortSettled, type Sentiment } from '$lib/domain/sentiment';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		s: Sentiment;
		/** The company record, which carries the chain summary and short interest. */
		pending: boolean;
	}

	let { s, pending }: Props = $props();
</script>

<!-- The evidence behind the board's Options positioning check. A listing with
     no options has no put/call and no implied vol, and each tile says so. -->
<span class="section-label">Positioning</span>

<div class="tile">
	<!-- Every listed expiry: the company record's ratio. The chain's strip
	     carries the selected expiry's, and says so. -->
	<span class="tile-label">Put / call OI · all expiries</span>
	{#if pending}
		<Skeleton width="62px" height="20px" />
		<Skeleton width="72%" height="9px" />
	{:else}
		<!-- No tone. The board's Options positioning pill is the verdict on this
		     number, and a second colour on it could disagree with the pill. -->
		<span class="tile-value">{numOr(s.pcr)}</span>
		<span class="tile-note">{s.pcrNote ?? 'No listed options'}</span>
	{/if}
</div>

<div class="tile">
	<!-- Measured against the filer's own count of the listed class, which is
	     what "of shares outstanding" says: the figure other sites quote is
	     usually of the float, which excludes insiders and reads higher. With
	     no filed count the tile says what it has — shares short — rather than
	     a percentage of a guess. -->
	<span class="tile-label">
		{s.shortInterest || !s.shortShares ? 'Short % of shares outstanding' : 'Shares short'}
	</span>
	{#if pending}
		<Skeleton width="62px" height="20px" />
		<Skeleton width="60%" height="9px" />
	{:else}
		<span class="tile-value">{s.shortInterest ?? s.shortShares ?? NONE}</span>
		<!-- FINRA settles twice a month and publishes days later, so the
		     settlement date is the disclosure that matters: this figure is
		     legitimately weeks behind the price, and the note says why. -->
		<span class="tile-note">
			{s.shortAsOf ? shortSettled(s.shortAsOf) : 'Not reported'}
		</span>
	{/if}
</div>

<div class="tile">
	<span class="tile-label">Implied vol · 30d</span>
	{#if pending}
		<Skeleton width="62px" height="20px" />
		<Skeleton width="76%" height="9px" />
	{:else}
		<span class="tile-value">{s.iv30 ?? NONE}</span>
		<span class="tile-note">
			{s.ivRank === undefined ? 'No listed options' : `${s.ivRank.toFixed(0)}% vs realised`}
		</span>
	{/if}
</div>

<style>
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
</style>
