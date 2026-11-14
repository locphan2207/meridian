<script lang="ts">
	import ConvictionMeter from './ConvictionMeter.svelte';
	import type { Read } from '$lib/domain/theRead';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		read: Read;
		/** The checks are still waiting on their inputs — see the terminal page. */
		pending?: boolean;
	}

	let { read, pending = false }: Props = $props();
</script>

<!--
	The signature band. Same eyebrow-over-sentence pattern as ViewHeader, but
	with the conviction meter on the right, so it stays its own component.
-->
<section class="read island">
	<div class="copy">
		<span class="eyebrow">Signal Read</span>
		{#if pending}
			<!--
				The settled sentence for an unanswered read is "X has nothing to read
				yet — no check has an input", which is exactly right for a name too
				thinly covered to read and wrong for one that is simply still
				loading. Both produced it, because both reach `read()` with every
				check ABSENT. The flag is what separates them, and the placeholder
				is two lines, the height the sentence holds (see below), so the band
				does not change height when the sentence lands.
			-->
			<p class="sentence loading">
				<Skeleton width="88%" height="14px" />
				<Skeleton width="54%" height="14px" />
			</p>
		{:else}
			<p class="sentence">{read.sentence}</p>
		{/if}
	</div>

	<ConvictionMeter {read} {pending} />
</section>

<style>
	.read {
		flex: none;
		display: flex;
		align-items: center;
		gap: 28px;
		padding: 13px 14px 14px;
		font-size: var(--text-read);
	}

	/* A container, so the sentence's reserved height can follow the column's
	   width in ems (below). */
	.copy {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		container-type: inline-size;
	}

	.eyebrow {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--accent);
	}

	.sentence {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1em;
		line-height: 1.16;
		letter-spacing: -0.012em;
		text-wrap: pretty;
		/* Two lines' height at every width: with eleven checks most sentences
		   wrap, and a band sized for one would grow when the read lands and
		   push the chart down. */
		min-height: 2lh;
	}

	/*
	 * Three lines' height where the column is narrower than 29em of the
	 * sentence's own size.
	 *
	 * The sentences the checks produce run 115 to 135 characters, and 29em is
	 * about where they stop fitting two lines. Measured for AAPL, NVDA, JPM and
	 * SPY (#195): at 1660 the 28px sentence (30.8 on the wide step) has 640px,
	 * 21em, and takes three; at 1920 it has 900px, 29em, and takes two, as it
	 * does at 1440 at 24px. Main already wrapped to three at 1600 and 1660 and
	 * grew the band when the read landed; a box sized for the lines it will
	 * hold is what keeps the chart where it is. The longest sentences take a
	 * fourth line at the 1600 edge alone. Below 768 the card keeps its two
	 * lines' box, as it was drawn.
	 */
	@media (min-width: 768px) {
		@container (width < 29em) {
			.sentence {
				min-height: 3lh;
			}
		}
	}

	/* Two placeholder lines in the same two-line box, so the band keeps its
	   height and the chart below it does not shift when the read arrives. */
	.sentence.loading {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		gap: 7px;
	}

	/* Right rail collapses below 1600; the sentence steps down with it, to
	   24px from 1024 (two lines at 1440 for every name measured, #195) and to
	   21 on a tablet, which the lift makes the 22 it was. */
	@media (max-width: 1599px) {
		.read {
			font-size: calc(24px * var(--type-scale) + var(--type-lift));
		}
	}

	@media (max-width: 1023px) {
		.read {
			font-size: calc(21px * var(--type-scale) + var(--type-lift));
		}
	}

	/*
	 * Below 768 Signal Read becomes a compact stacked card: the eyebrow, the
	 * sentence in two lines, then the meter's bars full width beneath it.
	 *
	 * On a phone the band is not what the screen is for. The drawer is — the
	 * figures, the headlines, the evidence — and at 206px Signal Read took a
	 * quarter of an iPhone and left three rows of Overview above the bottom bar.
	 * So the sentence stays, in the display face, because it is the product
	 * speaking, but at body size, which is two lines at 360 for the sentences
	 * the checks produce; the meter keeps every bar over its name and drops the
	 * lines that restate it (see `ConvictionMeter`). The block is ~110px at 390, from 206.
	 */
	@media (max-width: 767px) {
		.read {
			position: relative;
			flex-direction: column;
			align-items: stretch;
			gap: 7px;
			padding: 9px 14px 10px;
		}

		/*
		 * And a card (#193): below 768 the views run edge to edge and only
		 * cards are rounded, and this is the card — on `--raised`, inset from
		 * the edges, no rule under it. It was a band on the accent wash, which
		 * `--header-wash` retired with.
		 */
		.read {
			margin: 2px 10px 6px;
			background: var(--raised);
			border-radius: var(--r-tile);
			box-shadow: none;
		}

		.read {
			font-size: var(--text-body);
		}

		.copy {
			gap: 4px;
		}

	}
</style>
