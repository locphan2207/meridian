<script lang="ts">
	interface Props {
		/** Mark diameter in px. Never below 17 in UI chrome. */
		size?: number;
		/** Wordmark size in px. Never below 14. Omit `wordmark` to hide it. */
		wordmarkSize?: number;
		wordmark?: boolean;
		/** Mark colour. Accent cyan on dark, ink on light — never both in one lockup. */
		color?: string;
		/** The wordmark is ink, not accent — only the mark carries the colour. */
		wordmarkColor?: string;
		/**
		 * Draw the mark on mount, rather than presenting it finished.
		 *
		 * Off everywhere by default, and it has to be: the top bar's lockup is
		 * chrome, chrome is on screen for the whole session, and something that
		 * redrew itself on every navigation would be the product fidgeting. The
		 * account screen is the one place with a reason — the mark is being
		 * introduced there, to someone who has not seen it before — and it is
		 * opt-in so nowhere else can acquire it by accident.
		 */
		animate?: boolean;
	}

	let {
		size = 17,
		wordmarkSize = 14,
		wordmark = true,
		color = 'var(--accent)',
		wordmarkColor = 'var(--ink-body)',
		animate = false
	}: Props = $props();

	// The mark is a circle cut by one horizontal rule. Stroke is 7.5% of the
	// diameter, floored at 1.5px so it stays visible at chrome sizes.
	const stroke = $derived(Math.max(1.5, size * 0.075));
	const gap = $derived(size / 2);
</script>

<!--
	The mark is a circle cut by one horizontal rule, so when it draws itself, that
	is what it does: the ring fades up and the rule runs out from the centre to
	both edges. It is the definition of the mark performed once, which is the only
	kind of brand animation worth the frames — a logo that spins, or assembles out
	of parts it does not have, is describing some other mark.
-->
<span class="lockup" style:gap="{gap}px">
	<span
		class="mark"
		class:animate
		style:width="{size}px"
		style:height="{size}px"
		style:box-shadow="inset 0 0 0 {stroke}px {color}"
	>
		<span
			class="bar"
			style:left="{stroke}px"
			style:right="{stroke}px"
			style:top="{(size - stroke) / 2}px"
			style:height="{stroke}px"
			style:background={color}
		></span>
	</span>

	{#if wordmark}
		<span class="wordmark" style:font-size="{wordmarkSize}px" style:color={wordmarkColor}>
			Meridian
		</span>
	{/if}
</span>

<style>
	.lockup {
		display: inline-flex;
		align-items: center;
	}

	.mark {
		position: relative;
		display: block;
		border-radius: 50%;
		flex: none;
	}

	.bar {
		position: absolute;
		display: block;
	}

	/* The ring arrives first and the rule cuts through it, so the two are offset
	   rather than simultaneous — a circle that is already there, then the cut.
	   `backwards` holds the rule at zero width through that offset. */
	.mark.animate {
		animation: ring var(--dur-view) var(--ease);
	}

	.mark.animate .bar {
		transform-origin: center;
		animation: rule var(--dur-draw) var(--ease) var(--dur-view) backwards;
	}

	@keyframes ring {
		from {
			opacity: 0;
		}
	}

	@keyframes rule {
		from {
			transform: scaleX(0);
		}
	}

	/* Nothing is withheld by the animation — the mark's finished state is its
	   CSS — so removing it leaves the lockup drawn. */
	@media (prefers-reduced-motion: reduce) {
		.mark.animate,
		.mark.animate .bar {
			animation: none;
		}
	}

	.wordmark {
		font-family: var(--font-display);
		letter-spacing: 0.2em;
		text-transform: uppercase;
		line-height: 1;
	}
</style>
