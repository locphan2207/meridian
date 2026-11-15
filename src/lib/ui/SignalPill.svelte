<script lang="ts">
	import type { CheckVerdict } from '$lib/domain/checks';
	import { verdictWord } from '$lib/domain/signalBoard';
	import CheckMark from './CheckMark.svelte';

	interface Props {
		verdict: CheckVerdict;
		/** The read behind it failed: "Unavailable", never "No data". */
		failed?: boolean;
		/**
		 * Draw the meter cell before the word. The Signal Board draws the cell in
		 * its own first column, so its rows pass `false` and take the word alone.
		 */
		mark?: boolean;
	}

	let { verdict, failed = false, mark = true }: Props = $props();

	/*
	 * The verdict as a mark and a word (#201, owner, 14 November 2026). It was
	 * a boxed, upper-case pill — BULLISH, NEUTRAL, NO DATA — and eleven of them
	 * in a column were a wall of badges in which NEUTRAL was as loud as
	 * BULLISH. Now the two sides are semibold in the gain and loss text tones,
	 * neutral is secondary ink at regular weight, and no data is label ink, so
	 * a reader's eye goes to the checks that took a side. The 2026-10-23 colour
	 * decision stands: the strong pair is the price colours' values.
	 *
	 * `ABSENT` still looks unlike the other three (it is the absence of a
	 * reading, not a balanced one), and a failed read is worded as a failure.
	 */
	const word = $derived(verdictWord(verdict, failed));
</script>

<span class="verdict" data-verdict={verdict} data-failed={failed || undefined}>
	{#if mark}<CheckMark {verdict} />{/if}<span class="word">{word}</span>
</span>

<style>
	.verdict {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		justify-self: start;
		min-width: 0;
		color: var(--ink-label);
		white-space: nowrap;
	}

	.verdict[data-verdict='BULLISH'] {
		color: var(--verdict-bull-text);
		font-weight: 600;
	}

	.verdict[data-verdict='BEARISH'] {
		color: var(--verdict-bear-text);
		font-weight: 600;
	}

	.verdict[data-verdict='NEUTRAL'] {
		color: var(--ink-secondary);
		font-weight: 400;
	}
</style>
