<script lang="ts">
	import ConvictionMeter from './ConvictionMeter.svelte';
	import type { Read } from '$lib/domain/theRead';

	let { read }: { read: Read } = $props();
</script>

<!--
	The signature band. Same eyebrow-over-sentence pattern as ViewHeader, but
	with the conviction meter on the right, so it stays its own component.
-->
<section class="read">
	<div class="copy">
		<span class="eyebrow">The read</span>
		<p class="sentence">{read.sentence}</p>
	</div>

	<ConvictionMeter {read} />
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

	/* Right rail collapses below 1600; the sentence steps down with it. */
	@media (max-width: 1599px) {
		.sentence {
			font-size: 20px;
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
			font-size: 19px;
		}
	}
</style>
