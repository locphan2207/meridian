<script lang="ts">
	import { usd } from '$lib/domain/format';
	import { calloutText, nameOf, valueText, type FlowLayout, type PlacedNode } from '$lib/domain/incomeFlow';

	/**
	 * The income flow's drawing: ribbons, bars, the outlined ends a loss
	 * matches, and the labels — one `<svg>` of a placed `layout()`.
	 *
	 * The Earnings tab draws it at the drawer's width (`IncomeFlow.svelte`);
	 * the earnings share card (#270) nests the same element in its own, at
	 * the card's width, so the card's flow is the tab's and nothing is drawn
	 * twice. Paint is by class, in the flow tokens; the label type is
	 * `--text-small` and `--text-caption`, which the card fixes for itself.
	 *
	 * `density: 'card'` is the card's reading of the same layout (#292): the
	 * card's `cardFlowLayout` places the labels, a segment's figure on its
	 * name's last line (`inline`); the figures are set secondary, the bottom line in its
	 * colour, and the bars' corners are rounder at the card's size. The tab
	 * never passes it, and draws exactly as it did.
	 */
	interface Props {
		placed: FlowLayout;
		/** The gap between a label's lines, in the layout's px. */
		line: number;
		/** Card only: between a name and its figure on one line. */
		inlineGap?: number;
		label: string;
		/** Where and how large, inside a parent `<svg>`; the layout's own size by default. */
		x?: number;
		y?: number;
		width?: number;
		height?: number;
		density?: 'desk' | 'card';
	}

	let { placed, line, inlineGap = 0, label, x, y, width, height, density = 'desk' }: Props = $props();
	const card = $derived(density === 'card');

	const down = $derived(placed.orientation === 'down');
	const tall = $derived(Math.ceil(placed.height));

	/**
	 * The part of a bar ribbons fill: all of it, less the end a loss beside it
	 * matches, which is drawn on its own, outlined.
	 */
	function covered(n: PlacedNode) {
		const m = n.matchedBox;
		if (!m) return { x: n.x, y: n.y, w: n.w, h: n.h };
		return down ? { x: n.x + m.w, y: n.y, w: n.w - m.w, h: n.h } : { x: n.x, y: n.y + m.h, w: n.w, h: n.h - m.h };
	}
</script>

<svg
	class="sankey"
	class:card
	{x}
	{y}
	width={width ?? placed.width}
	height={height ?? tall}
	viewBox="0 0 {placed.width} {tall}"
	role="img"
	aria-label={label}
>
	{#each placed.links as l (l.id)}
		<path class="ribbon {l.tone}" d={l.d} data-from={card ? l.from : undefined} data-to={card ? l.to : undefined}>
			<title>{nameOf(placed.nodes.find((n) => n.id === l.from)!)} → {nameOf(placed.nodes.find((n) => n.id === l.to)!)}: {usd(l.value)}</title>
		</path>
	{/each}
	{#each placed.nodes as n (n.id)}
		{@const b = covered(n)}
		{#if b.w > 0.5 && b.h > 0.5}
			<rect class="bar {n.role}" x={b.x} y={b.y} width={Math.max(b.w, 1)} height={Math.max(b.h, 1)} rx={card ? 3 : 1.5}>
				<title>{nameOf(n)}: {valueText(n)}{n.derived ? ` — ${n.derived}` : ''}{n.callout
						? ` — operating income by segment: ${n.callout.map(calloutText).join('; ')}`
						: ''}</title>
			</rect>
		{/if}
		{#if n.matchedBox && n.matched}
			{@const m = n.matchedBox}
			<rect class="matched" x={m.x + 0.5} y={m.y + 0.5} width={Math.max(m.w - 1, 1)} height={Math.max(m.h - 1, 1)} rx="1.5">
				<title>{nameOf(n)}: {usd(n.matched.value)} of it {n.role === 'cost' ? 'nothing covered' : 'cancelled the loss'} — the {placed.nodes
						.find((l) => l.id === n.matched!.loss)
						?.label.toLowerCase()} beside it</title>
			</rect>
		{/if}
		{#if card}
			<text
				class="label"
				data-node={n.id}
				data-bottom={n.id === 'net' ? n.role : undefined}
				x={n.labelBox.x}
				y={n.labelBox.y}
				text-anchor={n.labelBox.anchor}
			>
				{#each n.labelBox.lines as ln, i (i)}
					{#if n.labelBox.inline && ln.kind === 'value'}
						<tspan class={ln.kind} dx={inlineGap}>{ln.text}</tspan>
					{:else}
						<tspan class={ln.kind} x={n.labelBox.x} dy={i ? line : 0}>{ln.text}</tspan>
					{/if}
				{/each}
			</text>
		{:else}
			<text class="label" x={n.labelBox.x} y={n.labelBox.y} text-anchor={n.labelBox.anchor}>
				{#each n.labelBox.lines as ln, i (i)}
					<tspan class={ln.kind} x={n.labelBox.x} dy={i ? line : 0}>{ln.text}</tspan>
				{/each}
			</text>
		{/if}
	{/each}
</svg>

<style>
	.sankey {
		display: block;
		overflow: visible;
	}

	/* ---- Ribbons ---------------------------------------------------------- */

	.ribbon.source {
		fill: var(--flow-source);
	}

	.ribbon.kept {
		fill: var(--flow-kept);
	}

	.ribbon.cost {
		fill: var(--flow-cost);
	}

	.ribbon.loss {
		fill: var(--flow-lost);
	}

	.bar.revenue,
	.bar.source {
		fill: var(--flow-node-source);
	}

	.bar.kept {
		fill: var(--flow-node-kept);
	}

	.bar.cost {
		fill: var(--flow-node-cost);
	}

	.bar.loss {
		fill: var(--flow-node-lost);
	}

	/* The end of a bar a loss beside it matches: what nothing covered. */
	.matched {
		fill: var(--flow-uncovered);
		stroke: var(--flow-outline);
		stroke-width: 1;
		stroke-dasharray: 2 2;
	}

	/* ---- Labels ------------------------------------------------------------ */

	.label {
		font-family: var(--font-ui);
		font-size: var(--text-small);
		fill: var(--ink-value);
	}

	.label .name {
		font-weight: 600;
		fill: var(--ink-body);
	}

	.label .value {
		font-family: var(--font-num);
		fill: var(--ink-body);
	}

	.label .detail {
		font-size: var(--text-caption);
		fill: var(--ink-caption);
	}

	/* ---- The share card's reading (#292) ------------------------------------ */

	.card .label .value {
		font-weight: 400;
		fill: var(--ink-secondary);
	}

	.card .label[data-bottom='kept'] .name {
		fill: var(--up-text);
	}

	.card .label[data-bottom='loss'] .name {
		fill: var(--down-text);
	}

	/* A segment's operating income, under Operating profit's own figures. */
	.label .callout {
		font-size: var(--text-caption);
		fill: var(--ink-secondary);
	}
</style>
