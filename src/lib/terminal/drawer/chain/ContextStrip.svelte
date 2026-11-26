<script lang="ts">
	import type { ChainData } from '$lib/domain/options';

	let { data }: { data: ChainData } = $props();

	/*
	 * The three readings in one raised card, under the expiry row (#244).
	 *
	 * The readings are this expiry's — the put/call
	 * ratio here is this expiry's open interest, where Signals' tile is every
	 * expiry's.
	 *
	 * The straddle is the call's and the put's bid/ask mids added at the
	 * strike nearest spot: what the market charges for a move either way by
	 * expiry, two published quotes and no model (`domain/nasdaqChain.ts`
	 * `atmStraddle`). It replaced the expected move, S × IV × √T, when the
	 * chain lost its implied vol (26 November 2026).
	 *
	 * Two of the readings carry a small picture under their figure, and neither
	 * has a direction: spot ± the straddle on a track spanning the strikes this
	 * expiry lists, with the spot as a tick, and the open interest split between
	 * calls and puts in two strengths of the accent. Every contract has a buyer
	 * and a seller, so a call is not a bet up and a put is not a bet down — no
	 * green, no red (owner, 16 November 2026).
	 *
	 * Under the card, when we read the chain: Nasdaq's answer carries no time
	 * of its own, so the line says ours, on the reader's clock. It says nothing
	 * about a delay, which has not been measured.
	 */
	const pct = (fraction: number) => `${(fraction * 100).toFixed(1)}%`;
</script>

<div class="card">
	<div class="stat">
		<div class="k">At-the-money straddle</div>
		<div class="v">{data.straddle} <span class="aside">· {data.straddlePct}</span></div>
		<div class="sub">
			{#if data.track}
				<span class="fig">{data.straddleLo} – {data.straddleHi}</span>{#if data.straddleAt}<span> · {data.straddleAt}</span>{/if}
				<span class="track" role="img" aria-label={data.trackLabel}>
					<span class="band" style:left={pct(data.track.left)} style:width={pct(data.track.width)}
					></span>
					<span class="tick" style:left={pct(data.track.spot)}></span>
				</span>
				<span class="ends" aria-hidden="true">
					<span>{data.track.from.toLocaleString('en-US')}</span>
					<span>{data.track.to.toLocaleString('en-US')}</span>
				</span>
			{:else if data.straddleAt}
				<span class="fig">{data.straddleLo} – {data.straddleHi}</span> · {data.straddleAt}
			{:else}
				{data.S === undefined ? 'No spot price to center it on' : 'No two-sided market at the money'}
			{/if}
		</div>
	</div>

	<div class="stat">
		<div class="k">Put / call open interest · this expiry</div>
		<div class="v">{data.pcr}</div>
		<div class="sub">
			{#if data.pcrNote}{data.pcrNote}{/if}
			{#if data.split}
				<span
					class="split"
					role="img"
					aria-label="Open interest in this expiry: {data.callOI} calls and {data.putOI} puts"
				>
					<span class="calls" style:flex-grow={data.split.call}></span>
					<span class="puts" style:flex-grow={data.split.put}></span>
				</span>
			{/if}
			<span class="ends counts">
				<span>Calls {data.callOI}</span>
				<span>Puts {data.putOI}</span>
			</span>
		</div>
	</div>

	<div class="stat">
		<div class="k">Max pain</div>
		<div class="v">{data.maxPain}</div>
		<div class="sub">{data.dte}d to expiry</div>
	</div>
</div>
<p class="read">{data.provenance}</p>

<style>
	.card {
		display: flex;
		flex-wrap: wrap;
		gap: 14px 24px;
		padding: 14px 16px;
		background: var(--raised);
		border-radius: var(--r-tile);
	}

	.stat {
		flex: 1 1 170px;
		min-width: 0;
	}

	.k {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.v {
		margin-top: 5px;
		font-family: var(--font-num);
		font-size: var(--text-hero-stat);
		line-height: 1.1;
		color: var(--ink-body);
	}

	.aside {
		white-space: nowrap;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
	}

	.sub {
		margin-top: 4px;
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.fig {
		font-family: var(--font-num);
	}

	.track {
		position: relative;
		display: block;
		height: 6px;
		margin-top: 8px;
		max-width: 220px;
		border-radius: var(--r-bar);
		background: var(--chain-track);
	}

	.band {
		position: absolute;
		top: 0;
		bottom: 0;
		border-radius: var(--r-bar);
		background: var(--accent);
	}

	.tick {
		position: absolute;
		top: -3px;
		bottom: -3px;
		width: 2px;
		margin-left: -1px;
		background: var(--ink-body);
	}

	.ends {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		max-width: 220px;
		margin-top: 4px;
		font-family: var(--font-num);
		font-size: var(--text-tag);
		color: var(--ink-caption);
	}

	.counts {
		color: var(--ink-secondary);
	}

	.split {
		display: flex;
		gap: 2px;
		height: 6px;
		margin-top: 8px;
		max-width: 220px;
	}

	.split > span {
		flex-shrink: 1;
		flex-basis: 0;
	}

	.calls {
		border-radius: var(--r-bar) 0 0 var(--r-bar);
		background: var(--chain-split-call);
	}

	.puts {
		border-radius: 0 var(--r-bar) var(--r-bar) 0;
		background: var(--chain-split-put);
	}

	.read {
		margin: -8px 0 0;
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	/* A phone: the straddle across the top, the other two beside each other. */
	@media (max-width: 767px) {
		.card {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 16px 12px;
			padding: 16px;
		}

		.stat:first-child {
			grid-column: 1 / -1;
		}

		.read {
			margin-top: -4px;
		}
	}
</style>
