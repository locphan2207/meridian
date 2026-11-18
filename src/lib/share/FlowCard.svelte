<script lang="ts">
	import { API, type ApiIncomeStatement } from '$lib/data/api';
	import {
		cardFlowLayout,
		CARD_FLOW_LINE,
		flowFigures,
		flowSource,
		flowSubtitle,
		flowTitle,
		FLOW_TYPE_PX,
		type FlowEps
	} from '$lib/domain/flowCard';
	import type { FlowGraph } from '$lib/domain/incomeFlow';
	import { printedUrl } from '$lib/domain/shareCard';
	import FlowSankey from '$lib/terminal/drawer/FlowSankey.svelte';

	/**
	 * The earnings card (#270): how a company made its money in its latest
	 * filed quarter, at 1600 × 900.
	 *
	 * The header names the company and the quarter; one row of figures —
	 * revenue, gross and operating margin, the bottom line and EPS — and then
	 * the Earnings tab's Flow itself, its `FlowSankey` nested here at the
	 * card's width over the tab's own layout (`cardFlowLayout`); a foot says
	 * which filing it is and where it lives. The positions are the owner's
	 * board ("Share cards", `Share-Flow-X`), the geometry of a fixed-size
	 * image as `CompanyCard`'s are. Colours and faces are tokens, by class.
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

	const X0 = 56;
	const X1 = 1544;
	const GAP = 20;
	const MARK = 26;
	const markStroke = Math.max(1.5, MARK * 0.075); // `Logo.svelte`'s rule

	let logoBroken = $state(false);
	const plate = $derived(logo && !logoBroken);
	const titleX = $derived(plate ? X0 + 60 + 20 : X0);

	const title = $derived(flowTitle(company));
	const subtitle = $derived(flowSubtitle(symbol, statement));
	const source = $derived(flowSource(company, statement, !!eps));

	/* ---- Figures --------------------------------------------------------- */

	const figures = $derived(flowFigures(graph, eps));
	const cellW = $derived((X1 - X0 - GAP * (figures.length - 1)) / figures.length);

	/* ---- The flow -------------------------------------------------------- */

	const FLOW_TOP = 344;
	const FLOW_BOTTOM = 828;
	const FLOW_W = X1 - X0 + 6; // the board runs it to the margin's edge
	const placed = $derived(cardFlowLayout(graph, { width: FLOW_W, height: FLOW_BOTTOM - FLOW_TOP }));
	const fit = $derived(Math.min(FLOW_W / placed.width, (FLOW_BOTTOM - FLOW_TOP) / Math.ceil(placed.height)));
</script>

<svg data-share-card viewBox="0 0 1600 900" role="img" aria-label="{title}. {subtitle}.">
	<rect width="1600" height="900" class="surface" />

	<!-- The mark. -->
	<circle cx={X0 + MARK / 2} cy="57" r={(MARK - markStroke) / 2} stroke-width={markStroke} class="mark" />
	<rect x={X0 + markStroke} y={57 - markStroke / 2} width={MARK - 2 * markStroke} height={markStroke} class="mark-bar" />
	<text x="94" y="57" font-size="19" letter-spacing="0.2em" class="t display ink">MERIDIAN</text>

	<!-- What this is. -->
	{#if plate}
		<g data-image-frame>
			<rect x={X0} y="104" width="60" height="60" rx="14.4" class="plate" />
			<image
				href={API.logo(symbol)}
				x={X0 + 13}
				y="117"
				width="34"
				height="34"
				preserveAspectRatio="xMidYMid meet"
				onerror={() => (logoBroken = true)}
			/>
		</g>
	{/if}
	<text x={titleX} y="118" font-size="40" font-weight="500" class="t display ink">{title}</text>
	<text x={titleX} y="158.5" font-size="18" class="t secondary">{subtitle}</text>

	<!-- One row of figures, between two rules. -->
	<line x1={X0} x2={X1} y1="200.5" y2="200.5" class="rule" />
	<line x1={X0} x2={X1} y1="316.5" y2="316.5" class="rule" />
	{#each figures as f, i (f.label)}
		{@const cx = X0 + i * (cellW + GAP)}
		{@const tx = cx + (i ? 18 : 0)}
		{#if i}<line x1={cx + 0.5} x2={cx + 0.5} y1="221" y2="297" class="rule" />{/if}
		<text x={tx} y="230" font-size="14" class="t label">{f.label}</text>
		<text x={tx} y="259" font-size="26" class="t num value" data-tone={f.tone}>{f.value}</text>
		{#if f.verdict}
			<g transform="translate({tx} {282.75}) scale(1.05)">
				{#if f.verdict.lean === 'up'}
					<path d="M5 1 9.5 9h-9z" class="mark-{f.verdict.lean}" />
				{:else if f.verdict.lean === 'down'}
					<path d="M5 9 9.5 1h-9z" class="mark-{f.verdict.lean}" />
				{:else}
					<rect x="0.5" y="4" width="9" height="2" class="mark-level" />
				{/if}
			</g>
			<text x={tx + 16.8} y="288" font-size="14" class="t secondary"><tspan font-weight="600" class="verdict" data-lean={f.verdict.lean}>{f.verdict.word}</tspan><tspan dx="5" class="num">{f.sub}</tspan></text>
		{:else if f.sub}
			<text x={tx} y="288" font-size="14" class="t secondary">{f.sub}</text>
		{/if}
	{/each}

	<!-- The Earnings tab's flow, at the card's width. -->
	<g class="flow" style="--text-small: {FLOW_TYPE_PX}px; --text-caption: {FLOW_TYPE_PX}px">
		<FlowSankey
			{placed}
			line={CARD_FLOW_LINE}
			label="{company}'s income statement as a flow, from revenue to {graph.nodes.find((n) => n.id === 'net')?.label.toLowerCase() ?? 'the bottom line'}"
			x={X0}
			y={FLOW_TOP}
			width={placed.width * fit}
			height={Math.ceil(placed.height) * fit}
		/>
	</g>

	<!-- Where it is from, and where it lives. -->
	<text x={X0} y="853" font-size="14" class="t label">{source}</text>
	<text x={X1} y="853" font-size="14" text-anchor="end" class="t num secondary">{printedUrl(url)}</text>
</svg>

<style>
	/* The card's own words, set on their centre line; the flow's labels keep the tab's. */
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

	.t.display {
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

	.value[data-tone='up'] {
		fill: var(--up-text);
	}

	.value[data-tone='down'] {
		fill: var(--down-text);
	}

	.rule {
		stroke: var(--ink-rule-faint);
	}

	/* The verdict's mark and word, as the Earnings tab's bar cards draw it. */
	.mark-up {
		fill: var(--up);
	}

	.mark-down {
		fill: var(--down);
	}

	.mark-level {
		fill: var(--verdict-neutral);
	}

	.verdict[data-lean='up'] {
		fill: var(--up-text);
	}

	.verdict[data-lean='down'] {
		fill: var(--down-text);
	}
</style>
