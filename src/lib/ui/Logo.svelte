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
	}

	let {
		size = 17,
		wordmarkSize = 14,
		wordmark = true,
		color = 'var(--logo-mark)',
		wordmarkColor = 'var(--ink-body)'
	}: Props = $props();

	// The mark is a circle cut by one horizontal rule. Stroke is 7.5% of the
	// diameter, floored at 1.5px so it stays visible at chrome sizes.
	const stroke = $derived(Math.max(1.5, size * 0.075));
	const gap = $derived(size / 2);
</script>

<span class="lockup" style:gap="{gap}px">
	<span
		class="mark"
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

	.wordmark {
		font-family: var(--font-display);
		letter-spacing: 0.2em;
		text-transform: uppercase;
		line-height: 1;
	}
</style>
