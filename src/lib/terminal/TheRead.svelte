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
<section class="read">
	<div class="copy">
		<span class="eyebrow">Signal Read</span>
		{#if pending}
			<!--
				The settled sentence for an unanswered read is "X has nothing to read
				yet — no check has an input", which is exactly right for a name too
				thinly covered to read and wrong for one that is simply still
				loading. Both produced it, because both reach `read()` with every
				check ABSENT. The flag is what separates them, and the placeholder
				keeps the band's height so the sentence doesn't jump when it lands.
			-->
			<p class="sentence loading">
				<span class="one-line"><Skeleton width="62%" height="21px" /></span>
				<!-- The phone's sentence is held to two lines (see below), so its
				     placeholder is two. -->
				<span class="two-line">
					<Skeleton width="88%" height="14px" />
					<Skeleton width="54%" height="14px" />
				</span>
			</p>
		{:else}
			<p class="sentence">{read.sentence}</p>
		{/if}
	</div>

	<ConvictionMeter {read} {pending} />
</section>

<style>
	/*
	 * The band is a container, and its font size is the sentence's. The meter
	 * widens to show its labels only where the band can hold them *and* a
	 * sentence column of 38em — the width the longest sentence the read can
	 * produce needs to stay on two lines — and that rule is written in this
	 * em (`ConvictionMeter.svelte`). Every text inside sets its own size, so
	 * the declaration is read by the query and the sentence and by nothing else.
	 */
	.read {
		flex: none;
		display: flex;
		align-items: center;
		gap: 28px;
		padding: 13px 14px 14px;
		border-bottom: 1px solid var(--ink-rule-soft);
		background: var(--header-wash);
		container: band / inline-size;
		font-size: var(--text-read);
	}

	.copy {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.eyebrow {
		font-size: var(--text-micro);
		letter-spacing: 0.18em;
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
	}

	/* Matches the single line the sentence occupies at this size, so the band
	   keeps its height and the chart below it does not shift when the read
	   arrives. */
	.sentence.loading {
		display: flex;
		align-items: center;
		min-height: calc(var(--text-read) * 1.16);
	}

	/* Right rail collapses below 1600; the sentence steps down with it. */
	@media (max-width: 1599px) {
		.read {
			font-size: calc(20px * var(--type-scale) + var(--type-lift));
		}
	}

	.one-line {
		display: contents;
	}

	.two-line {
		display: none;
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
	 *
	 * The sentence holds two lines' height even when it needs one, and the
	 * loading placeholder is two lines, so the chart does not move when the
	 * read lands or when a shorter one replaces it.
	 */
	@media (max-width: 767px) {
		.read {
			position: relative;
			flex-direction: column;
			align-items: stretch;
			gap: 7px;
			padding: 9px 14px 10px;
		}

		.read {
			font-size: calc(15px * var(--type-scale) + var(--type-lift));
		}

		.copy {
			gap: 4px;
		}

		.sentence {
			min-height: 2lh;
		}

		.sentence.loading {
			flex-direction: column;
			align-items: flex-start;
			justify-content: center;
			gap: 7px;
			min-height: 2lh;
		}

		.one-line {
			display: none;
		}

		.two-line {
			display: contents;
		}
	}
</style>
