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
		<span class="eyebrow">The read</span>
		{#if pending}
			<!--
				The settled sentence for an unanswered read is "X has nothing to read
				yet — no check has an input", which is exactly right for a name too
				thinly covered to read and wrong for one that is simply still
				loading. Both produced it, because both reach `read()` with seven
				ABSENT checks. The flag is what separates them, and the placeholder
				keeps the band's height so the sentence doesn't jump when it lands.
			-->
			<p class="sentence loading">
				<Skeleton width="62%" height="21px" />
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
		border-bottom: 1px solid var(--ink-rule-soft);
		background: var(--header-wash);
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
		font-size: var(--text-read);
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
		.sentence {
			font-size: calc(20px * var(--type-scale) + var(--type-lift));
		}
	}

	/* Below 768 The read becomes a stacked card: sentence, then the meter
	   full width beneath it. */
	@media (max-width: 767px) {
		.read {
			flex-direction: column;
			align-items: stretch;
			gap: 12px;
		}

		.sentence {
			font-size: calc(19px * var(--type-scale) + var(--type-lift));
		}
	}
</style>
