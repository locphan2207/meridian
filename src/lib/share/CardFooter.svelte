<script lang="ts">
	import { CARD_FRAME, CARD_TYPE, printedUrl } from '$lib/domain/shareCard';

	/**
	 * Every share card's foot (#290): the Meridian mark, MERIDIAN and the
	 * page's link on the left; when the figures are from, and where, on the
	 * right — all at the 28px floor, on the frame's baseline (851 of 900)
	 * unless a card's board sets its own (`baseline`, `x0`, `x1`; the map's
	 * are 860, 44 and 1556).
	 * The wordmark lives here, not in a card's header.
	 *
	 * Drawn inside the card's own `<svg>` in its 1600 × 900 units, so a card
	 * places it with nothing but its props:
	 *
	 * ```svelte
	 * <CardFooter url={terminalUrl('AAPL')} stamp="At the close · Nov 13 2026" />
	 * ```
	 *
	 * The right-hand side is `stamp` and `source` joined by a middle dot,
	 * whichever are given; a card that cannot date its figures passes no
	 * stamp and says nothing rather than something guessed.
	 */
	interface Props {
		/** The page the card links to; printed without its scheme. */
		url: string;
		/** When: "At the close · Nov 13 2026", "As of 2:32 PM PST". */
		stamp?: string;
		/** Where from: "Nasdaq", "SEC EDGAR". */
		source?: string;
		/** The line's baseline, in the card's units; the frame's (851) unless a card's board sets its own. */
		baseline?: number;
		/** The line's left and right edges; the frame's unless a card's board sets its own. */
		x0?: number;
		x1?: number;
	}

	let { url, stamp, source, baseline = CARD_FRAME.footBaseline, x0 = CARD_FRAME.x0, x1 = CARD_FRAME.x1 }: Props = $props();

	const SIZE = CARD_TYPE.floor;
	/** The mark at the board's 29.9px, centred on the line's middle; its stroke and bar are `Logo.svelte`'s 7.5%. */
	const MARK = 29.9;
	const stroke = MARK * 0.075;
	const cy = $derived(baseline - 9);
	const right = $derived([stamp, source].filter(Boolean).join(' · '));
</script>

<g data-card-footer>
	<circle cx={x0 + MARK / 2} {cy} r={(MARK - stroke) / 2} stroke-width={stroke} class="mark" />
	<rect x={x0 + stroke} y={cy - stroke / 2} width={MARK - 2 * stroke} height={stroke} class="mark-bar" />
	<!-- The link follows the wordmark in one text, so the renderer spaces them (`share/index.ts`). -->
	<text x={x0 + MARK + 18} y={baseline} font-size={SIZE} class="foot"
		><tspan letter-spacing="0.18em" class="word">MERIDIAN</tspan><tspan dx="18" class="link">{printedUrl(url)}</tspan></text
	>
	{#if right}
		<text x={x1} y={baseline} font-size={SIZE} text-anchor="end" class="foot stamp">{right}</text>
	{/if}
</g>

<style>
	.foot {
		dominant-baseline: alphabetic;
		font-family: var(--font-ui);
		font-variant-numeric: tabular-nums;
		fill: var(--ink-label);
	}

	.word {
		font-family: var(--font-display);
		fill: var(--ink-body);
	}

	.link {
		font-family: var(--font-num);
		fill: var(--ink-secondary);
	}

	.mark {
		fill: none;
		stroke: var(--logo-mark);
	}

	.mark-bar {
		fill: var(--logo-mark);
	}
</style>
