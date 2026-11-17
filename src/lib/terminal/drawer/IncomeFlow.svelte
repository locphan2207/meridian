<script lang="ts">
	import type { ApiEarningsPrint, ApiIncomeAbsence } from '$lib/data/api';
	import { monthDayYear, NONE, usd } from '$lib/domain/format';
	import {
		buildGraph,
		calloutText,
		changeText,
		layout,
		nameOf,
		shareText,
		valueText,
		type FlowCallout,
		type FlowNode,
		type PlacedNode
	} from '$lib/domain/incomeFlow';
	import { segmentCaption, segmentNote, shortFiler } from '$lib/domain/incomeSegments';
	import { income } from '$lib/state/income.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		symbol: string;
		/** The newest reported quarter, which says whether the filed one is behind it. */
		latest?: ApiEarningsPrint;
	}

	let { symbol, latest }: Props = $props();

	const record = $derived(income.get(symbol));
	const statement = $derived(record?.statement);
	const pending = $derived(!symbol || (income.pending(symbol) && !record));
	const failure = $derived(income.failure(symbol));
	const failed = $derived(!record && !pending && !!failure);

	/*
	 * One computation, two renderings: the chart and the list under it are the
	 * same graph, so a figure in the list cannot disagree with its ribbon.
	 */
	const flow = $derived(statement ? buildGraph(statement, record?.segments) : undefined);

	/* Which breakdown the column is, or why there is none — said once, in the filer's name. */
	const filer = $derived(shortFiler(record?.filer, symbol));
	const segmentsBy = $derived(record?.segments ? segmentCaption(record.segments, filer) : undefined);
	const segmentsWhy = $derived(record?.segmentsAbsent ? segmentNote(record.segmentsAbsent, filer) : undefined);

	/*
	 * The box decides the orientation: left to right where the columns have
	 * room for the labels between them, top to bottom where they do not — a
	 * phone, and a tablet's narrower drawer. Measured rather than
	 * media-queried because the drawer's width is not the viewport's, and
	 * decided by the layout itself (`crowded`) rather than by a breakpoint
	 * that would be right for one statement's labels and wrong for another's.
	 */
	let width = $state(0);
	/** The label type's real size — it lifts on a tablet and in the drawer's reading mode. */
	let probe = $state(11);
	const scale = $derived(Math.max(1, probe / 11));
	const type = $derived({
		lineHeight: Math.round(13 * scale),
		// A value line is set in Geist Mono (#198), whose every glyph is 0.6em:
		// 7.2px at the labels' 12px, exact rather than an average.
		glyph: { name: 6.3 * scale, value: 7.2 * scale, detail: 5.6 * scale }
	});

	const placed = $derived.by(() => {
		if (!flow?.graph || width <= 0) return undefined;
		const across = layout(flow.graph, { orientation: 'across', width: Math.min(width, 1100), ...type });
		if (!across.crowded) return across;
		// The bars take a share of a wider box, so a tablet's drawer is not a
		// phone's chart in one corner of it; the labels still set the floor.
		const crossLen = Math.min(280, Math.max(150, width * 0.4));
		return layout(flow.graph, { orientation: 'down', width, fold: true, crossLen, ...type });
	});
	const down = $derived(placed?.orientation === 'down');

	/** Every node the graph has, for the list: the folded breakdown included. */
	const listed = $derived(flow?.graph?.nodes ?? []);
	/** The bottom line, which the chart's label names. */
	const bottom = $derived(flow?.graph?.nodes.find((n) => n.id === 'net'));
	const derivedNodes = $derived(flow?.graph?.nodes.filter((n) => n.derived) ?? []);

	const QUARTER: Record<number, string> = { 1: 'Q1', 2: 'Q2', 3: 'Q3', 4: 'Q4' };

	/** `Sep 2026` from `2026-09-30`, in the earnings history's own wording. */
	function monthYear(iso: string): string {
		const [y, m] = iso.split('-').map(Number);
		const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
		return m ? `${MONTHS[m - 1]} ${y}` : NONE;
	}

	/*
	 * A quarter behind the print. The history knows the latest report; the SEC
	 * has the statement only once the 10-Q is filed and indexed, which for a
	 * bank is weeks later. Said in the caption rather than left for the reader
	 * to notice that "the latest quarter" is not the one on the news.
	 */
	const behind = $derived.by(() => {
		if (!statement || !latest?.period || !latest.reported) return undefined;
		if (latest.reported <= statement.filed) return undefined;
		if (latest.period === monthYear(statement.period)) return undefined;
		return `The ${latest.period} quarter was reported ${monthDayYear(latest.reported)}; its 10‑Q is not in the SEC’s figures yet, so this is the ${monthYear(statement.period)} quarter.`;
	});

	const ABSENT: Record<ApiIncomeAbsence, string> = {
		'no-filer': 'The SEC lists no filer under this ticker, so there is no filed income statement to draw.',
		'no-facts':
			'This filer has no financial statements in the SEC’s XBRL data. A fund files holdings reports rather than a 10‑Q, so there is no income statement to draw.',
		'no-quarters':
			'No US GAAP quarter on file. A foreign issuer files an annual 20‑F, usually under IFRS, rather than a 10‑Q, so there is no quarterly statement to draw.',
		stale: 'This filer’s latest quarterly figures are over a year old — it no longer files 10‑Qs — so there is no current quarter to draw.'
	};

	/** The list's third column: the margin or share, then the change. */
	function detail(n: FlowNode): string {
		return [shareText(n.share), changeText(n.change)].filter(Boolean).join(' · ') || NONE;
	}

	/**
	 * The part of a bar ribbons fill: all of it, less the end a loss beside it
	 * matches, which is drawn on its own, outlined.
	 */
	function covered(n: PlacedNode) {
		const m = n.matchedBox;
		if (!m) return { x: n.x, y: n.y, w: n.w, h: n.h };
		return down ? { x: n.x + m.w, y: n.y, w: n.w - m.w, h: n.h } : { x: n.x, y: n.y + m.h, w: n.w, h: n.h - m.h };
	}

	/** A callout as a row of the list: its operating income, and that income's change. */
	function calloutDetail(c: FlowCallout): string {
		return ['operating income', changeText(c.change)].filter(Boolean).join(' · ');
	}
</script>

<div class="flow">
	<!-- The content box's width, which is what the chart may use. -->
	<div class="measure" bind:clientWidth={width} aria-hidden="true"></div>
	<span class="probe" bind:clientHeight={probe} aria-hidden="true">M</span>

	{#if pending}
		<div class="loading">
			<Skeleton width="60%" height="14px" />
			<Skeleton width="100%" height="320px" />
		</div>
	{:else if failed}
		<ErrorPanel
			title="The filed statement is unavailable"
			detail={failure?.message ?? 'The SEC did not answer.'}
			onretry={() => income.load(symbol, true)}
		/>
	{:else if record?.absent || !statement}
		<p class="stated">{ABSENT[record?.absent ?? 'no-facts']}</p>
	{:else}
		<div class="caption">
			<span class="what">
				Quarter ended {monthDayYear(statement.period)}{statement.fiscalQuarter && statement.fiscalYear
					? ` · ${QUARTER[statement.fiscalQuarter]} FY${statement.fiscalYear}`
					: ''}
			</span>
			<span class="source">
				From the {statement.form} filed {monthDayYear(statement.filed)} · GAAP, as filed · Y/Y against
				{statement.prev ? `the quarter ended ${monthDayYear(statement.prev.period)}` : 'nothing: no year-ago quarter on file'}
			</span>
			{#if segmentsBy && !flow?.refused}
				<span class="source">{segmentsBy}</span>
			{/if}
			{#if behind}
				<span class="behind">{behind}</span>
			{/if}
		</div>

		{#if flow?.refused}
			<p class="stated">{flow.refused}</p>
		{:else if placed && flow?.graph}
			<div class="chart" class:sideways={placed.overflow} data-sideways={placed.overflow ? '' : undefined}>
				<svg
					class="sankey"
					width={placed.width}
					height={Math.ceil(placed.height)}
					viewBox="0 0 {placed.width} {Math.ceil(placed.height)}"
					role="img"
					aria-label="{symbol} income statement for the quarter ended {monthDayYear(statement.period)}, drawn as a flow from revenue to {bottom?.role === 'loss' ? 'a net loss' : 'net profit'}"
				>
					{#each placed.links as l (l.id)}
						<path class="ribbon {l.tone}" d={l.d}>
							<title>{nameOf(placed.nodes.find((n) => n.id === l.from)!)} → {nameOf(placed.nodes.find((n) => n.id === l.to)!)}: {usd(l.value)}</title>
						</path>
					{/each}
					{#each placed.nodes as n (n.id)}
						{@const b = covered(n)}
						{#if b.w > 0.5 && b.h > 0.5}
							<rect class="bar {n.role}" x={b.x} y={b.y} width={Math.max(b.w, 1)} height={Math.max(b.h, 1)} rx="1.5">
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
						<text class="label" x={n.labelBox.x} y={n.labelBox.y} text-anchor={n.labelBox.anchor}>
							{#each n.labelBox.lines as line, i (i)}
								<tspan class={line.kind} x={n.labelBox.x} dy={i ? Math.round(13 * scale) : 0}>{line.text}</tspan>
							{/each}
						</text>
					{/each}
				</svg>
			</div>

			{#if down}
				<!-- The phone's labels carry the name and the figure; the margin,
				     the change and the folded operating-cost breakdown are here. -->
				<dl class="figures">
					{#each listed as n (n.id)}
						<div class="figure" class:sub={n.detail} class:nested={n.nested}>
							<dt>{nameOf(n)}</dt>
							<dd class="value">{valueText(n)}</dd>
							<dd class="detail">{detail(n)}</dd>
						</div>
						{#each n.callout ?? [] as c (c.label)}
							<div class="figure sub">
								<dt>{c.label}</dt>
								<dd class="value">{usd(c.value)}</dd>
								<dd class="detail">{calloutDetail(c)}</dd>
							</div>
						{/each}
					{/each}
				</dl>
			{/if}

			<ul class="notes">
				{#if segmentsWhy}
					<li>{segmentsWhy}</li>
				{/if}
				{#each flow.graph.notes as note (note)}
					<li>{note}</li>
				{/each}
				{#if derivedNodes.length}
					<li>
						An asterisk marks a figure computed from filed lines rather than filed itself: {derivedNodes
							.map((n) => `${n.label}, ${n.derived!.charAt(0).toLowerCase()}${n.derived!.slice(1)}`)
							.join('; ')}.
					</li>
				{/if}
				{#if statement.derived.length}
					<li>
						A 10-K reports the fiscal year, not its fourth quarter, so every figure here is the year
						less the first nine months, both as filed.
					</li>
				{/if}
				<li>
					Filed figures, not adjusted ones; one-off items a press release calls out are not
					annotated, because no filing tags them as part of a line.
				</li>
			</ul>
		{/if}
	{/if}
</div>

<style>
	/*
	 * The flow sits on a raised card (#242). The card is `.chart` itself, and
	 * the measure is inset by the card's padding, so the width `layout()` is
	 * handed is still exactly the box the chart is drawn in.
	 */
	.flow {
		--card-pad: 16px;
		flex: none;
		position: relative;
		padding: 4px 0 0;
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
	}

	.measure {
		height: 0;
		margin: 0 var(--card-pad) -12px;
	}

	/* Measures the label type's size for the layout; never seen. */
	.probe {
		position: absolute;
		visibility: hidden;
		pointer-events: none;
		display: block;
		font-size: var(--text-small);
		line-height: 1;
	}

	.loading {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.caption {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.caption {
		gap: 4px;
	}

	.what {
		margin-bottom: 2px;
		font-family: var(--font-display);
		font-size: var(--text-earnings-quarter);
		line-height: 1.3;
		color: var(--ink-body);
	}

	.source {
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.behind {
		font-size: var(--text-small);
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.stated {
		margin: 0;
		font-size: var(--text-small);
		color: var(--ink-secondary);
		line-height: 1.45;
		text-wrap: pretty;
		max-width: 72ch;
	}

	.stated {
		padding: 4px 0 0;
	}

	.chart {
		min-width: 0;
		padding: var(--card-pad) var(--card-pad) 12px;
		border-radius: var(--r-tile);
		background: var(--raised);
		box-shadow: var(--island-ring);
	}

	.chart.sideways {
		overflow-x: auto;
	}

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

	/* A segment's operating income, under Operating profit's own figures. */
	.label .callout {
		font-size: var(--text-caption);
		fill: var(--ink-secondary);
	}

	/* ---- The phone's list ---------------------------------------------------- */

	.figures {
		margin: 0;
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--ink-rule);
	}

	.figure {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		column-gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
	}

	.figure.sub dt {
		padding-left: 12px;
		color: var(--ink-secondary);
	}

	.figure dt {
		font-size: var(--text-row);
		color: var(--ink-body);
	}

	.figure dd {
		margin: 0;
	}

	.figure .value {
		font-family: var(--font-num);
		font-size: var(--text-row);
		color: var(--ink-value);
		text-align: right;
	}

	.figure .detail {
		grid-column: 1 / -1;
		font-size: var(--text-label);
		color: var(--ink-caption);
	}

	.figure.sub .detail {
		padding-left: 12px;
	}

	/* A product inside the segment above it. */
	.figure.nested dt,
	.figure.nested .detail {
		padding-left: 24px;
	}

	/* The notes, one each, under a rule, in columns at desk width (#242). */
	.notes {
		margin: 2px 0 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 10px 24px;
	}

	.notes li {
		padding-top: 10px;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	@media (max-width: 767px) {
		.flow {
			--card-pad: 12px;
		}

		.notes {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
