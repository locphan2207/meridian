<script lang="ts">
	import { API, type ApiIncomeStatement } from '$lib/data/api';
	import {
		cardFlowLayout,
		CARD_LINE,
		CARD_TYPE_PX,
		epsCorner,
		estimate,
		flowFiled,
		flowSubtitle,
		flowTitle,
		INLINE_GAP,
		type FlowEps,
		type Measure
	} from '$lib/domain/flowCard';
	import type { FlowGraph } from '$lib/domain/incomeFlow';
	import { printedUrl } from '$lib/domain/shareCard';
	import FlowSankey from '$lib/terminal/drawer/FlowSankey.svelte';
	import { faces, loadFaces, textWidth, token } from './text.svelte';

	/**
	 * The earnings card: how a company made its money in its latest filed
	 * quarter, at 1600 × 900 — #270's card, revised by #292 to read at the
	 * 390px X draws it in a phone's feed, with no text under 28px (#290).
	 *
	 * Three things: a header naming the company and the quarter, with EPS
	 * against its estimate in the corner when the print is the statement's
	 * quarter; the Earnings tab's Flow, one level coarser (`cardFlowLayout`
	 * over the tab's graph), drawn by the tab's own `FlowSankey`; and a
	 * footer — the mark, the wordmark and the link, and which filing it is.
	 * The positions are the owner's board ("Share cards", `Share-Flow-X`),
	 * the geometry of a fixed-size image. Colours and faces are tokens, by
	 * class.
	 *
	 * Drawn only with a graph: a section with no flow has no card, and the
	 * Share button says why instead (`EarningsShare.svelte`).
	 */
	interface Props {
		symbol: string;
		/** The filer's short name, as the section says it: "Apple". */
		company: string;
		statement: ApiIncomeStatement;
		graph: FlowGraph;
		eps?: FlowEps;
		/** The profile names a logo; the plate is drawn only then. */
		logo: boolean;
		/** The Earnings tab's address. */
		url: string;
	}

	let { symbol, company, statement, graph, eps, logo, url }: Props = $props();

	/* ---- The board's frame ---------------------------------------------- */

	const X0 = 64;
	const X1 = 1536;
	/** The header row: 46 down, as tall as the title's two lines. */
	const HEAD_MID = 101;
	const PLATE = 88;

	let logoBroken = $state(false);
	const plate = $derived(logo && !logoBroken);
	const titleX = $derived(plate ? X0 + PLATE + 26 : X0);

	loadFaces();
	/** Labels measured in the faces the card is set in, once they have loaded. */
	const measure: Measure = $derived.by(() => {
		if (!faces.ready) return estimate;
		const ui = token('--font-ui');
		const num = token('--font-num');
		return (text, kind) =>
			kind === 'name'
				? textWidth(text, { family: ui, size: CARD_TYPE_PX, weight: 600 })
				: textWidth(text, { family: num, size: CARD_TYPE_PX });
	});

	const title = $derived(flowTitle(company));
	const subtitle = $derived(flowSubtitle(symbol, statement));
	const corner = $derived(epsCorner(eps));
	/** The corner's second line ends at the margin: the verdict's words, its mark (22px), then the figure. */
	const verdictW = $derived(corner?.verdict ? measure(`${corner.verdict.word} ${corner.estimate}`, 'value') : 0);
	const markX = $derived(X1 - verdictW - 10 - 22);
	const figureX = $derived(corner?.verdict ? markX - 12 : X1);

	/**
	 * The title is 60px, and steps down only where a long name would run into
	 * the corner (RIVN's "Rivian Automotive"): never under 40px, far above
	 * the 28px floor, and never wrapped into the flow's room.
	 */
	const TITLE_PX = 60;
	const titleSize = $derived.by(() => {
		if (!faces.ready) return TITLE_PX;
		const display = token('--font-display');
		const ui = token('--font-ui');
		const num = token('--font-num');
		const cornerLeft = corner
			? Math.min(
					X1 - textWidth(corner.label, { family: ui, size: 28 }),
					figureX - textWidth(corner.actual, { family: num, size: 44 })
				)
			: X1;
		const room = cornerLeft - 40 - titleX;
		const wide = textWidth(title, { family: display, size: TITLE_PX, weight: 500 });
		return wide > room ? Math.max(40, Math.floor((TITLE_PX * room) / wide)) : TITLE_PX;
	});

	/* ---- The flow -------------------------------------------------------- */

	const FLOW_TOP = 200;
	const FLOW_W = X1 - X0;
	const FLOW_H = 540;
	const placed = $derived(cardFlowLayout(graph, { width: FLOW_W, height: FLOW_H }, measure));

	/* ---- The footer (the shared one replaces this block after #291) ------ */

	const FOOT_MID = 843;
	const MARK = 30;
	const markStroke = MARK * 0.075; // `Logo.svelte`'s rule, the board's 1.5 of 20
	const filed = $derived(flowFiled(statement));
</script>

<svg data-share-card viewBox="0 0 1600 900" role="img" aria-label="{title}. {subtitle}.">
	<rect width="1600" height="900" class="surface" />

	<!-- What this is. -->
	{#if plate}
		<g data-image-frame>
			<rect x={X0} y={HEAD_MID - PLATE / 2} width={PLATE} height={PLATE} rx="21" class="plate" />
			<image
				href={API.logo(symbol)}
				x={X0 + 20}
				y={HEAD_MID - PLATE / 2 + 18}
				width={PLATE - 40}
				height={PLATE - 36}
				preserveAspectRatio="xMidYMid meet"
				onerror={() => (logoBroken = true)}
			/>
		</g>
	{/if}
	<text x={titleX} y="76" font-size={titleSize} font-weight="500" class="t display ink">{title}</text>
	<text x={titleX} y="137" font-size="32" class="t secondary">{subtitle}</text>

	<!-- EPS against its estimate, only for the statement's own quarter. -->
	{#if corner}
		<text x={X1} y="71" font-size="28" text-anchor="end" class="t label">{corner.label}</text>
		{#if corner.verdict}
			<text x={X1} y="122" font-size="28" text-anchor="end" class="t num verdict" data-lean={corner.verdict.lean}
				>{corner.verdict.word} {corner.estimate}</text
			>
			<g transform="translate({markX} 111) scale(2.2)">
				{#if corner.verdict.lean === 'up'}
					<path d="M5 1 9.5 9h-9z" class="mark-up" />
				{:else if corner.verdict.lean === 'down'}
					<path d="M5 9 9.5 1h-9z" class="mark-down" />
				{:else}
					<rect x="0.5" y="4" width="9" height="2" class="mark-level" />
				{/if}
			</g>
		{/if}
		<text x={figureX} y="122" font-size="44" text-anchor="end" class="t num ink">{corner.actual}</text>
	{/if}

	<!-- The Earnings tab's flow, one level coarser, at the card's size. -->
	<g class="flow" style="--text-small: {CARD_TYPE_PX}px; --text-caption: {CARD_TYPE_PX}px">
		<FlowSankey
			{placed}
			density="card"
			line={CARD_LINE}
			inlineGap={INLINE_GAP}
			label="{company}'s income statement as a flow, from revenue to {graph.nodes.find((n) => n.id === 'net')?.label.toLowerCase() ?? 'the bottom line'}"
			x={X0}
			y={FLOW_TOP}
			width={FLOW_W}
			height={FLOW_H}
		/>
	</g>

	<!-- The footer: the mark, the wordmark and the link; which filing, from where. -->
	<g data-card-footer>
		<circle cx={X0 + MARK / 2} cy={FOOT_MID} r={(MARK - markStroke) / 2} stroke-width={markStroke} class="mark" />
		<rect x={X0 + markStroke} y={FOOT_MID - markStroke / 2} width={MARK - 2 * markStroke} height={markStroke} class="mark-bar" />
		<text x={X0 + MARK + 18} y={FOOT_MID} font-size="28" class="t"
			><tspan letter-spacing="0.18em" class="display ink">MERIDIAN</tspan><tspan dx="13" class="num secondary"
				>{printedUrl(url)}</tspan
			></text
		>
		<text x={X1} y={FOOT_MID} font-size="28" text-anchor="end" class="t label">{filed}</text>
	</g>
</svg>

<style>
	/* The card's own words, set on their centre line; the flow's labels are the flow's. */
	.t {
		dominant-baseline: central;
		font-family: var(--font-ui);
		fill: var(--ink-body);
		font-variant-numeric: tabular-nums;
	}

	.surface {
		fill: var(--panel);
	}

	.mark {
		fill: none;
		stroke: var(--accent);
	}

	.mark-bar {
		fill: var(--accent);
	}

	.plate {
		fill: var(--logo-plate);
	}

	.t.display,
	tspan.display {
		font-family: var(--font-display);
	}

	.t.num,
	tspan.num {
		font-family: var(--font-num);
	}

	.ink {
		fill: var(--ink-body);
	}

	.secondary {
		fill: var(--ink-secondary);
	}

	.label {
		fill: var(--ink-label);
	}

	.verdict[data-lean='up'] {
		fill: var(--up-text);
	}

	.verdict[data-lean='down'] {
		fill: var(--down-text);
	}

	.verdict[data-lean='level'] {
		fill: var(--verdict-neutral);
	}

	/* The verdict's mark, as the Earnings tab's bar cards draw it. */
	.mark-up {
		fill: var(--up);
	}

	.mark-down {
		fill: var(--down);
	}

	.mark-level {
		fill: var(--verdict-neutral);
	}
</style>
