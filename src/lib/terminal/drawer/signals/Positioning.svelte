<script lang="ts">
	import { NONE, numOr } from '$lib/domain/format';
	import { shortNote, type Sentiment } from '$lib/domain/sentiment';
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

<div class="tile short">
	<!-- Nasdaq's shares short, and beside them finviz's percent of float when
	     its page printed one this week — the figure other sites quote, so it
	     agrees with them; the note names finviz and the day. Never the percent
	     of shares outstanding, which reads lower than every other site's. -->
	<span class="tile-label">Short interest</span>
	{#if pending}
		<Skeleton width="62px" height="20px" />
		<Skeleton width="60%" height="9px" />
	{:else}
		<!-- One line where the tile is wide enough, else the percentage on a
		     line of its own under the shares (the container query below). -->
		<span class="tile-value">
			{s.shortShares ?? NONE}{#if s.shortShares && s.shortFloat}<span class="tile-sep">{' · '}</span><span
					class="tile-float">{s.shortFloat}</span
				>{/if}
		</span>
		<!-- FINRA settles twice a month and publishes days later, so the
		     settlement date is the disclosure that matters: this figure is
		     legitimately weeks behind the price, and the note says why. -->
		<span class="tile-note">
			{shortNote(s) ?? 'Not reported'}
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

	.short {
		container-type: inline-size;
	}

	.tile-float {
		white-space: nowrap;
	}

	/* Too narrow for `164.1M · 17.26% of float` on one line: the board's
	   quarter of a desk-width drawer. */
	@container (max-width: 250px) {
		.tile-sep {
			display: none;
		}

		.tile-float {
			display: block;
		}
	}

	.tile-note {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}
</style>
