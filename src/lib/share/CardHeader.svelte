<script lang="ts">
	import { CARD_FRAME, CARD_TYPE } from '$lib/domain/shareCard';
	import { faces, textWidth, token, type TextFont } from './text.svelte';

	/**
	 * A name's header on a share card (#291): on the left the logo's plate
	 * (88px), the ticker at 74px and one line under it at 32px; on the right
	 * the price at 78px and the move under it at 32px in its tone. No pill,
	 * no wordmark — the wordmark is the footer's (`CardFooter`).
	 *
	 * ```svelte
	 * <CardHeader symbol="AAPL" logo={API.logo('AAPL')} line="Apple Inc. · Mkt cap 5.18T · P/E 39.7"
	 *   price="356.27" move="+0.39% · +1.39" tone="up" />
	 * ```
	 *
	 * `logo` is the image's address, or nothing for a name without one; a
	 * logo that fails to load takes its plate with it, and the ticker moves
	 * to the frame's edge. The line is cut with an ellipsis where it would
	 * reach the price — measured once the faces have loaded (`faces.ready`).
	 */
	interface Props {
		symbol: string;
		/** The logo's address; undefined draws no plate. */
		logo?: string;
		/** "Apple Inc. · Mkt cap 5.18T · P/E 39.7" (`identityLine`). */
		line: string;
		price: string;
		/** "+0.39% · +1.39" (`moveLine`). */
		move: string;
		tone: 'up' | 'down' | 'flat';
	}

	let { symbol, logo, line, price, move, tone }: Props = $props();

	const { x0, x1 } = CARD_FRAME;
	/** The board's plate: 88px, a quarter-ish radius, its image in the middle 58%, centred on the header's 131px row. */
	const PLATE = 88;
	const PLATE_Y = 67.5;
	const IMAGE = PLATE * 0.58;

	let broken = $state(false);
	const plate = $derived(!!logo && !broken);
	const textX = $derived(plate ? x0 + PLATE + 26 : x0);

	const font = (family: string, size: number, weight = 400): TextFont => ({ family, size, weight });
	const w = (text: string, f: TextFont) => (faces.ready ? textWidth(text, f) : 0);
	const families = $derived(
		faces.ready ? { display: token('--font-display'), ui: token('--font-ui'), num: token('--font-num') } : undefined
	);

	/** The price column's width: the wider of the price and the move. */
	const right = $derived(
		families
			? Math.max(w(price, font(families.display, CARD_TYPE.price, 500)), w(move, font(families.num, CARD_TYPE.line)))
			: 0
	);
	const fitted = $derived.by(() => {
		if (!families) return line;
		const f = font(families.ui, CARD_TYPE.line);
		const max = x1 - right - 40 - textX;
		if (w(line, f) <= max) return line;
		let t = line;
		while (t.length > 1 && w(`${t}…`, f) > max) t = t.slice(0, -1);
		return `${t.trimEnd()}…`;
	});
</script>

<g data-card-header>
	{#if plate}
		<g data-image-frame>
			<rect x={x0} y={PLATE_Y} width={PLATE} height={PLATE} rx={PLATE * 0.24} class="plate" />
			<image
				href={logo}
				x={x0 + (PLATE - IMAGE) / 2}
				y={PLATE_Y + (PLATE - IMAGE) / 2}
				width={IMAGE}
				height={IMAGE}
				preserveAspectRatio="xMidYMid meet"
				onerror={() => (broken = true)}
			/>
		</g>
	{/if}
	<text x={textX} y="102" font-size={CARD_TYPE.ticker} font-weight="500" class="head display">{symbol}</text>
	<text x={textX} y="165" font-size={CARD_TYPE.line} class="head secondary">{fitted}</text>

	<text x={x1} y="103" font-size={CARD_TYPE.price} font-weight="500" text-anchor="end" class="head display">{price}</text>
	<text x={x1} y="168" font-size={CARD_TYPE.line} text-anchor="end" class="head num" data-tone={tone}>{move}</text>
</g>

<style>
	.head {
		dominant-baseline: alphabetic;
		font-family: var(--font-ui);
		font-variant-numeric: tabular-nums;
		fill: var(--ink-body);
	}

	.display {
		font-family: var(--font-display);
	}

	.secondary {
		fill: var(--ink-secondary);
	}

	.num {
		font-family: var(--font-num);
	}

	.num[data-tone='up'] {
		fill: var(--up-text);
	}

	.num[data-tone='down'] {
		fill: var(--down-text);
	}

	.plate {
		fill: var(--logo-plate);
	}
</style>
