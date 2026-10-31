<script lang="ts">
	import type { ApiBar, BarRange } from '$lib/data/api';
	import {
		baselineOf,
		chartWindow,
		pointLabel,
		positions,
		priceTicks,
		timeTicks
	} from '$lib/domain/chart';
	import { fiveDayTicks, sessionArea, sessionPath, type FiveDay } from '$lib/domain/fiveDay';
	import { num, signed } from '$lib/domain/format';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		symbol: string;
		range: BarRange;
		/** The range's bars with the latest price already folded in (`withLatest`). */
		bars: ApiBar[] | undefined;
		/**
		 * `5D` as `fiveDay` assembled it: five intraday sessions, or five daily
		 * closes with the reason. `undefined` on other ranges, and on `5D` while
		 * any of its three reads is still out.
		 */
		fiveDay: FiveDay | undefined;
		/** The close before the session `1D` draws (`closeBefore`). `1D` measures from it and draws it. */
		prevClose: number | undefined;
		/** Whether the request for these bars has come back, whatever it said. */
		settled: boolean;
		/** A request out with nothing in hand — the first, or a retry after a failure. */
		pending: boolean;
		/** Why the last request for these bars failed, in the route's words. */
		error: string | undefined;
		onretry: () => void;
	}

	let { symbol, range, bars, fiveDay, prevClose, settled, pending, error, onretry }: Props = $props();

	/**
	 * Meridian's price chart: one line of closing prices, in plain SVG.
	 *
	 * Drawn from the same bars as the toolbar's readout and the checks, so the
	 * line, the figures above it and the sentence cannot disagree. No charting
	 * library and nothing third-party — the same construction as the yield curve
	 * and the median path, in the same tokens. The TradingView widget is still
	 * available behind `PUBLIC_TRADINGVIEW_CHART`; see `source.ts`.
	 *
	 * The line is `--up` or `--down` by where the last close stands against the
	 * baseline (`baselineOf`): yesterday's close on `1D`, the window's first
	 * close otherwise. That is a price direction, which is what those two tokens
	 * are reserved for.
	 *
	 * Nothing animates. The design forbids animating the chart on a range
	 * change, and a price that moves every 20 seconds moves the end of the line
	 * in place.
	 *
	 * `5D` is five sessions of fifteen-minute closes when every one of them was
	 * collected: each session has a fifth of the width, placed on its own
	 * 09:30–16:00 clock as `1D` is, drawn as its own subpath so no line crosses
	 * an overnight, and labelled at its start. Otherwise it is five daily
	 * closes, with the note `fiveDay` wrote above the plot saying why — never
	 * some sessions of one and some of the other.
	 */

	const gradient = $props.id();

	const TOP = 14;
	const BOTTOM = 24;
	const LEFT = 4;
	/** The price axis, on the right as on a trading chart. */
	const AXIS = 58;
	/** Closer than this and the next date label is dropped. */
	const LABEL_GAP = 52;

	/*
	 * Both measured. The height is CSS's to decide — 220px at desk widths, 240
	 * on a phone, where the chart is the full width of a narrow column and
	 * would otherwise be a strip — and the SVG is drawn to whatever it got.
	 */
	let width = $state(0);
	let H = $state(0);

	/** The intraday `5D`, when that is what is drawn. */
	const sessions = $derived(range === '5D' && fiveDay?.kind === 'intraday' ? fiveDay : undefined);
	/** The fallback's note, when `5D` is five daily closes. */
	const note = $derived(range === '5D' && fiveDay?.kind === 'daily' ? fiveDay.note : undefined);
	/** `5D` with its reads still out: a skeleton, not the daily line for a moment. */
	const waiting = $derived(range === '5D' && bars !== undefined && fiveDay === undefined);

	const points: { date: string; close: number }[] = $derived(
		sessions ? sessions.points : waiting ? [] : chartWindow(bars, range)
	);
	const xs = $derived(sessions ? sessions.xs : positions(points, range));
	const baseline = $derived(baselineOf(points, range, prevClose));
	const last = $derived(points[points.length - 1]);
	const up = $derived(last !== undefined && baseline !== undefined && last.close >= baseline);

	const plotW = $derived(Math.max(width - LEFT - AXIS, 1));
	const plotBottom = $derived(H - BOTTOM);

	/** The price span, padded so the line never touches the top or bottom edge. */
	const bounds = $derived.by(() => {
		const values = points.map((b) => b.close);
		if (range === '1D' && baseline !== undefined) values.push(baseline);
		if (!values.length) return { lo: 0, hi: 1 };
		const lo = Math.min(...values);
		const hi = Math.max(...values);
		const pad = hi > lo ? (hi - lo) * 0.08 : lo * 0.01 || 1;
		return { lo: lo - pad, hi: hi + pad };
	});

	const xAt = (f: number) => LEFT + f * plotW;
	const yAt = (v: number) => TOP + ((bounds.hi - v) / (bounds.hi - bounds.lo)) * (plotBottom - TOP);

	const line = $derived(
		sessions
			? sessionPath(sessions, xAt, yAt)
			: points.map((b, i) => `${i ? 'L' : 'M'}${xAt(xs[i]).toFixed(1)},${yAt(b.close).toFixed(1)}`).join('')
	);
	const area = $derived(
		sessions
			? sessionArea(sessions, xAt, yAt, plotBottom)
			: points.length
				? `${line}L${xAt(xs[xs.length - 1]).toFixed(1)},${plotBottom}L${xAt(xs[0]).toFixed(1)},${plotBottom}Z`
				: ''
	);

	/* About one price label per 44px of plot, so the shorter chart does not
	   stack labels into each other: four at both heights it is drawn at. */
	const yTicks = $derived(
		priceTicks(bounds.lo, bounds.hi, Math.max(2, Math.floor((plotBottom - TOP) / 44)))
	);

	/**
	 * Date labels, thinned so none crowds the one before it at this width. A
	 * label at either edge is anchored inward rather than centred, so it stays
	 * on the chart instead of being cut or dropped.
	 */
	const xTicks = $derived.by(() => {
		const kept: { x: number; label: string; anchor: 'start' | 'middle' | 'end' }[] = [];
		for (const t of sessions ? fiveDayTicks(sessions) : timeTicks(points, range)) {
			const x = xAt(t.x);
			if (kept.length && x - kept[kept.length - 1].x < LABEL_GAP) continue;
			// A session's label starts where the session does, so each reads as
			// the heading of its fifth rather than straddling the overnight.
			const anchor = sessions ? 'start' : x < LEFT + 24 ? 'start' : x > LEFT + plotW - 24 ? 'end' : 'middle';
			kept.push({ x, label: t.label, anchor });
		}
		return kept;
	});

	/* ---- Hover ---------------------------------------------------------- */

	let pointer = $state<number | null>(null);

	/** The bar nearest the pointer — the crosshair snaps to data, not to pixels. */
	const hovered = $derived.by(() => {
		if (pointer === null || !points.length) return null;
		const f = (pointer - LEFT) / plotW;
		let best = 0;
		for (let i = 1; i < xs.length; i++) {
			if (Math.abs(xs[i] - f) < Math.abs(xs[best] - f)) best = i;
		}
		return { bar: points[best], x: xAt(xs[best]), y: yAt(points[best].close) };
	});

	function track(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		pointer = e.clientX - box.left + LEFT;
	}

	const change = (close: number) =>
		baseline ? `${signed(((close - baseline) / baseline) * 100)}%` : undefined;

	const summary = $derived(
		points.length && last
			? `${symbol}, ${range}: ${num(points[0].close)} to ${num(last.close)}` +
					(change(last.close) ? `, ${change(last.close)}` : '')
			: `${symbol} price chart`
	);
</script>

<div class="chart">
	{#if note}
		<p class="note">{note}</p>
	{/if}
	<!-- Measured here rather than on `.chart`, whose padding clientWidth counts. -->
	<div class="plot" bind:clientWidth={width} bind:clientHeight={H}>
		{#if points.length && width > 0 && H > 0}
			<svg {width} height={H} role="img" aria-label={summary}>
				<defs>
					<linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
						<stop offset="0%" class="wash-top" class:up class:down={!up} />
						<stop offset="100%" class="wash-bottom" class:up class:down={!up} />
					</linearGradient>
				</defs>

				{#each yTicks as tick (tick)}
					<line x1={LEFT} y1={yAt(tick)} x2={LEFT + plotW} y2={yAt(tick)} class="grid" />
					<text x={width - 6} y={yAt(tick) + 3} class="price-tick">{num(tick)}</text>
				{/each}

				{#if sessions}
					<!-- Where each session after the first begins: the overnight the line does not cross. -->
					{#each sessions.sessions.slice(1) as s (s.date)}
						<line x1={xAt(s.x)} y1={TOP} x2={xAt(s.x)} y2={plotBottom} class="grid" />
					{/each}
				{/if}

				{#each xTicks as tick (tick.label + tick.x)}
					<text x={tick.x} y={H - 7} text-anchor={tick.anchor} class="time-tick">{tick.label}</text>
				{/each}

				{#if range === '1D' && baseline !== undefined}
					<line
						x1={LEFT}
						y1={yAt(baseline)}
						x2={LEFT + plotW}
						y2={yAt(baseline)}
						class="baseline"
					/>
					<text x={LEFT + 4} y={yAt(baseline) - 5} class="baseline-label">
						Prev close {num(baseline)}
					</text>
				{/if}

				<path d={area} fill="url(#{gradient})" />
				<path d={line} class="line" class:up class:down={!up} />

				{#if last && !hovered}
					<circle
						cx={xAt(xs[xs.length - 1])}
						cy={yAt(last.close)}
						r="3.5"
						class="dot"
						class:up
						class:down={!up}
					/>
				{/if}

				{#if hovered}
					<line x1={hovered.x} y1={TOP} x2={hovered.x} y2={plotBottom} class="crosshair" />
					<circle cx={hovered.x} cy={hovered.y} r="4" class="dot" class:up class:down={!up} />
				{/if}

				<rect
					x={LEFT}
					y={0}
					width={plotW}
					height={H}
					class="hit"
					role="presentation"
					onpointermove={track}
					onpointerdown={track}
					onpointerleave={() => (pointer = null)}
				/>
			</svg>

			{#if hovered}
				{@const flip = hovered.x > LEFT + plotW - 150}
				{@const move = change(hovered.bar.close)}
				<div class="tip" class:flip style:--x="{hovered.x}px" aria-hidden="true">
					<span class="tip-price">{num(hovered.bar.close)}</span>
					{#if move}
						<span class="tip-move" class:up={move.startsWith('+')} class:down={!move.startsWith('+')}>
							{move}
						</span>
					{/if}
					<span class="tip-date">{pointLabel(hovered.bar, sessions ? '1D' : range)}</span>
				</div>
			{/if}
		{:else if !points.length}
			<div class="state">
				{#if waiting || (bars === undefined && (!settled || pending))}
					<Skeleton height="100%" radius="var(--r-chip)" />
				{:else if bars === undefined && error}
					<ErrorPanel title="The chart could not load" detail={error} {onretry} />
				{:else}
					<p class="empty">No price history for {symbol}.</p>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.chart {
		flex: none;
		/* The design's chart block, the same height as the TradingView embed at
		   every width, so switching between the two moves nothing else on the
		   page. The skeleton fills the same box. */
		height: 220px;
		padding: 6px 14px 0;
		position: relative;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	/* The fallback's reason, inside the chart's own box: the block keeps its
	   height, and the plot below takes what is left. */
	.note {
		flex: none;
		margin: 0 0 2px;
		font-size: var(--text-label);
		color: var(--ink-caption);
	}

	@media (max-width: 767px) {
		.chart {
			height: 240px;
		}
	}

	.plot {
		flex: 1;
		min-height: 0;
		min-width: 0;
	}

	svg {
		display: block;
	}

	.grid {
		stroke: var(--ink-rule-faint);
		stroke-width: 1;
	}

	.price-tick {
		font-size: var(--text-label);
		fill: var(--ink-caption);
		text-anchor: end;
	}

	.time-tick {
		font-size: var(--text-label);
		fill: var(--ink-caption);
	}

	.baseline {
		stroke: var(--ink-border);
		stroke-width: 1;
		stroke-dasharray: 3 4;
	}

	.baseline-label {
		font-size: var(--text-label);
		fill: var(--ink-tertiary);
	}

	.line {
		fill: none;
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}

	.line.up,
	.dot.up {
		stroke: var(--up);
	}

	.line.down,
	.dot.down {
		stroke: var(--down);
	}

	.dot {
		fill: var(--panel);
		stroke-width: 2;
	}

	.wash-top.up {
		stop-color: var(--up);
		stop-opacity: 0.18;
	}

	.wash-top.down {
		stop-color: var(--down);
		stop-opacity: 0.18;
	}

	.wash-bottom {
		stop-opacity: 0;
	}

	.wash-bottom.up {
		stop-color: var(--up);
	}

	.wash-bottom.down {
		stop-color: var(--down);
	}

	.crosshair {
		stroke: var(--ink-border);
		stroke-width: 1;
	}

	.hit {
		fill: transparent;
		cursor: crosshair;
		/* A vertical swipe over the chart still scrolls the page on a phone;
		   a horizontal one scrubs the line. */
		touch-action: pan-y;
	}

	.tip {
		position: absolute;
		top: 10px;
		left: calc(14px + var(--x) + 12px);
		display: grid;
		gap: 1px;
		padding: 6px 9px;
		background: var(--raised);
		border: 1px solid var(--ink-rule);
		border-radius: var(--r-chip);
		pointer-events: none;
		white-space: nowrap;
	}

	.tip.flip {
		left: auto;
		right: calc(100% - 14px - var(--x) + 12px);
	}

	.tip-price {
		font-size: var(--text-control);
		color: var(--ink-body);
	}

	.tip-move {
		font-size: var(--text-row);
	}

	.tip-move.up {
		color: var(--up);
	}

	.tip-move.down {
		color: var(--down);
	}

	.tip-date {
		font-size: var(--text-label);
		color: var(--ink-tertiary);
	}

	.state {
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.empty {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-caption);
	}
</style>
