<script lang="ts">
	import type { ChainData } from '$lib/domain/options';
	import { terminal } from '$lib/state/terminal.svelte';

	let { data }: { data: ChainData } = $props();

	/*
	 * The chips are the chain's own expiries.
	 *
	 * They used to be six hard-coded labels — `Aug 07` through `Jan 15 '27` —
	 * frozen in the source, so they aged out of correctness the week after they
	 * were written and matched no real contract. Now the list arrives with the
	 * chain and the selection stores an ISO date, which is what re-requesting a
	 * different expiry needs.
	 */
	const expiries = $derived(data.expiries);
	const selected = $derived(terminal.expiry ?? data.expiry);
</script>

<div class="strip">
	<div class="expiries" data-sideways>
		{#each expiries as expiry (expiry.date)}
			<button
				class="expiry"
				class:active={selected === expiry.date}
				onclick={() => (terminal.expiry = expiry.date)}
			>
				<span class="label">{expiry.label}</span>
				<span class="dte">{expiry.dte}d</span>
			</button>
		{/each}
	</div>

	<div class="spacer"></div>

	<div class="stats">
		<div class="stat">
			<span class="k">Expected move</span>
			<span class="v">{data.em} · {data.emPct}</span>
			<span class="note">{data.emLo} – {data.emHi}</span>
		</div>
		<div class="stat">
			<span class="k">IV · ATM, this expiry</span>
			<span class="v">{data.iv}</span>
		</div>
		<div class="stat">
			<!-- This expiry's open interest; Signals' tile is every expiry's. -->
			<span class="k">Put / call OI · this expiry</span>
			<span class="v">{data.pcr}</span>
			{#if data.pcrNote}<span class="note">{data.pcrNote}</span>{/if}
		</div>
		<div class="stat">
			<span class="k">Max pain</span>
			<span class="v">{data.maxPain}</span>
			<span class="note">{data.dte}d to expiry</span>
		</div>
	</div>
</div>

<style>
	.strip {
		flex: none;
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 8px 14px;
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	.expiries {
		display: flex;
		gap: 5px;
		flex-wrap: wrap;
	}

	.expiry {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1px;
		padding: 3px 9px;
		border-radius: var(--r-chip);
		border: 1px solid var(--ink-rule);
		color: var(--ink-tertiary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.expiry:hover:not(.active) {
		color: var(--ink-body);
	}

	.expiry.active {
		background: var(--accent-chip-active);
		color: var(--accent-text);
		border-color: transparent;
	}

	.label {
		font-family: var(--font-num);
		font-size: var(--text-small);
		white-space: nowrap;
	}

	/* Quieter than the date by size and by the caption ink, not by opacity,
	   which put it at 4.1:1 (#187). The selected chip's stays its accent. */
	.dte {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		color: var(--ink-caption);
	}

	.expiry.active .dte {
		color: inherit;
	}

	.spacer {
		flex: 1;
	}

	.stats {
		display: flex;
		gap: 18px;
	}

	.stat {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.k {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
		white-space: nowrap;
	}

	.v {
		font-family: var(--font-num);
		font-size: var(--text-row);
		color: var(--ink-body);
		white-space: nowrap;
	}

	.note {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
		white-space: nowrap;
	}

	/*
	 * Below 1024 the strip stops being a strip.
	 *
	 * As one flex row it had the expiry chips on the left and four `nowrap`
	 * stats on the right, and on a 390px screen the stats won — they cannot
	 * shrink, so `.expiries` was squeezed to about 140px and its `flex-wrap`
	 * did what it was asked to: one chip per line, eighteen lines tall, a
	 * column of dates where a row of them belonged. The grid itself was pushed
	 * so far down that the tab opened on nothing but expiries, and the stats
	 * ran off the right edge anyway. A tablet met the same thing more slowly:
	 * at 768 the chips were four to a row and six rows deep before the lift,
	 * and two to a row and ten deep with it.
	 *
	 * Stacked, each half gets the full width and can be what it is: the dates
	 * scroll sideways in their own track, and the four readings sit under them
	 * — in one row from 768, where they fit, and a 2x2 block on a phone.
	 */
	@media (max-width: 1023px) {
		.strip {
			flex-direction: column;
			align-items: stretch;
			gap: 10px;
		}

		/*
		 * A scroller, not a wrap. Eighteen expiries wrap to five rows, which
		 * costs more of the screen than the chain below it — and this is a
		 * pick-one control, so sideways is the direction it already reads in.
		 * `-webkit-overflow-scrolling` is not set: iOS has done momentum by
		 * default since 13.
		 */
		.expiries {
			flex-wrap: nowrap;
			overflow-x: auto;
			scrollbar-width: none;
			/* Room for the chips' focus ring, which a clipped track would cut. */
			padding: 2px 0;
		}

		.expiries::-webkit-scrollbar {
			display: none;
		}

		.expiry {
			flex: none;
			/* The chips are the tab's primary control and were 26px tall. */
			min-height: 40px;
			justify-content: center;
			padding: 3px 11px;
		}

		/* It only existed to push the stats to the far end of one row. */
		.spacer {
			display: none;
		}
	}

	@media (max-width: 767px) {
		.strip {
			padding: 9px 12px;
		}

		.stats {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 9px 12px;
		}

		/* The keys are the long half — `Expected move`, `Put / call OI` — and
		 * `nowrap` on them is what set the width the row could not afford. */
		.k {
			white-space: normal;
		}
	}
</style>
