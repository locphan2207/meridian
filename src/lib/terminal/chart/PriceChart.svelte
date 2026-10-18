<script lang="ts">
	/*
	 * TradingView Lightweight Charts™
	 * Copyright (c) 2025 TradingView, Inc. https://www.tradingview.com/
	 *
	 * The library's licence asks for that notice in the code and a link to
	 * tradingview.com on the page. `attributionLogo` below is the link; leave it
	 * on unless the attribution is made somewhere else on the page.
	 */
	import {
		CandlestickSeries,
		ColorType,
		CrosshairMode,
		HistogramSeries,
		LineSeries,
		createChart,
		type IChartApi,
		type ISeriesApi,
		type Time,
		type UTCTimestamp
	} from 'lightweight-charts';

	import type { ApiBar, BarRange } from '$lib/data/api';
	import { chartSeries, exchangeSeconds, type AveragePoint } from '$lib/domain/chart';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		symbol: string;
		range: BarRange;
		/** The range's bars with the latest price already folded in (`withLatest`). */
		bars: ApiBar[] | undefined;
		/** Whether the request for these bars has come back, whatever it said. */
		settled: boolean;
		error: string | null;
	}

	let { symbol, range, bars, settled, error }: Props = $props();

	/**
	 * Meridian's own price chart, drawn from `/api/bars`.
	 *
	 * The same bars feed the toolbar's readout and the checks, so the candles,
	 * the figures above them and the sentence cannot disagree — which the
	 * TradingView iframe this replaces could not promise, because it drew from
	 * its own feed. That widget is still available behind
	 * `PUBLIC_TRADINGVIEW_CHART`; see `source.ts`.
	 *
	 * The library draws to canvas and knows nothing about the page's CSS, so the
	 * tokens are resolved to plain colours once, at mount. The theme is dark
	 * only, so there is no later change to follow.
	 *
	 * Nothing here animates. Candles are a measurement, and the design forbids
	 * animating the chart on range change; a price that moves every 20 seconds
	 * moves the last candle in place.
	 */

	const series = $derived(chartSeries(bars, range));

	interface Drawn {
		chart: IChartApi;
		candles: ISeriesApi<'Candlestick'>;
		/** Its own pane below the candles, present only while the range has volume. */
		volume: ISeriesApi<'Histogram'> | null;
		average: ISeriesApi<'Line'>;
		upWash: string;
		downWash: string;
	}

	/** The volume pane's height. The candles keep the rest of the block. */
	const VOLUME_PANE_PX = 64;

	let host = $state<HTMLDivElement | null>(null);
	let drawn = $state.raw<Drawn | null>(null);

	/** What was last handed to the library, so a 20-second tick can be an update. */
	let last: { key: string; n: number; first?: string; end?: string } | null = null;

	/**
	 * A fit asked for before the chart had a width. The canvas is sized by a
	 * ResizeObserver, which reports after the first data lands; fitting a
	 * zero-width chart squeezes every candle into a corner, so the fit waits.
	 */
	let fitWhenSized = false;

	/**
	 * A token, as an `rgba()` the library can parse.
	 *
	 * `--up` is `oklch()` and the ink tokens are `rgb(var(--ink) / a)`; the
	 * library's colour parser handles neither reliably. Painting one pixel and
	 * reading it back turns any colour the browser understands into plain RGBA.
	 */
	function resolve(el: HTMLElement, token: string, alpha?: number): string {
		const probe = document.createElement('span');
		probe.style.color = `var(${token})`;
		el.appendChild(probe);
		const css = getComputedStyle(probe).color;
		probe.remove();

		const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
		if (!ctx) return css;
		ctx.fillStyle = css;
		ctx.fillRect(0, 0, 1, 1);
		const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
		return `rgba(${r}, ${g}, ${b}, ${alpha ?? +(a / 255).toFixed(3)})`;
	}

	/*
	 * Synchronising an outside system — the canvas — with the page. Created once
	 * per mount and torn down with it; the data effect below only feeds it.
	 */
	$effect(() => {
		const el = host;
		if (!el) return;

		const ink = resolve(el, '--ink-tertiary');
		const rule = resolve(el, '--ink-rule-faint');
		const up = resolve(el, '--up');
		const down = resolve(el, '--down');

		const chart = createChart(el, {
			autoSize: true,
			layout: {
				background: { type: ColorType.Solid, color: resolve(el, '--panel') },
				textColor: ink,
				fontFamily: getComputedStyle(el).fontFamily,
				fontSize: 11,
				attributionLogo: true,
				panes: { enableResize: false, separatorColor: rule, separatorHoverColor: rule }
			},
			grid: { vertLines: { color: rule }, horzLines: { color: rule } },
			rightPriceScale: { borderVisible: false },
			// A resize — the rail collapsing, a phone rotating — keeps the span
			// the range chip chose rather than the bar width.
			timeScale: { borderVisible: false, secondsVisible: false, lockVisibleTimeRangeOnResize: true },
			crosshair: {
				mode: CrosshairMode.Normal,
				vertLine: { color: resolve(el, '--ink-border'), labelBackgroundColor: resolve(el, '--raised') },
				horzLine: { color: resolve(el, '--ink-border'), labelBackgroundColor: resolve(el, '--raised') }
			},
			// On a phone the terminal is one scrolling column. A vertical swipe
			// over the chart has to scroll the page, not drag the price axis.
			handleScroll: { vertTouchDrag: false }
		});

		const candles = chart.addSeries(CandlestickSeries, {
			upColor: up,
			downColor: down,
			wickUpColor: up,
			wickDownColor: down,
			borderVisible: false
		});
		candles.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.06 } });

		const average = chart.addSeries(LineSeries, {
			color: resolve(el, '--ink-secondary'),
			lineWidth: 1,
			priceLineVisible: false,
			lastValueVisible: false,
			crosshairMarkerVisible: false
		});

		const sized = (width: number) => {
			if (width > 0 && fitWhenSized) {
				fitWhenSized = false;
				chart.timeScale().fitContent();
			}
		};
		chart.timeScale().subscribeSizeChange(sized);

		drawn = {
			chart,
			candles,
			volume: null,
			average,
			upWash: resolve(el, '--up', 0.3),
			downWash: resolve(el, '--down', 0.3)
		};

		return () => {
			drawn = null;
			last = null;
			fitWhenSized = false;
			chart.timeScale().unsubscribeSizeChange(sized);
			chart.remove();
		};
	});

	/**
	 * Fits the data to the width, on the next frame.
	 *
	 * Not immediately: adding or removing the volume pane makes the library lay
	 * itself out again on its own frame, and a fit taken before that is undone by
	 * it. And not before the canvas has a width at all — see `fitWhenSized`.
	 */
	function fit(d: Drawn): void {
		requestAnimationFrame(() => {
			if (drawn !== d) return;
			if (d.chart.timeScale().width() > 0) d.chart.timeScale().fitContent();
			else fitWhenSized = true;
		});
	}

	/** Adds or removes the volume pane to match the range. `1D` has no volume. */
	function volumePane(d: Drawn, wanted: boolean): ISeriesApi<'Histogram'> | null {
		if (wanted && !d.volume) {
			d.volume = d.chart.addSeries(
				HistogramSeries,
				{
					// An overlay scale: the pane draws bars, not a second axis.
					priceScaleId: 'volume',
					priceFormat: { type: 'volume' },
					lastValueVisible: false,
					priceLineVisible: false
				},
				1
			);
			d.volume.priceScale().applyOptions({ scaleMargins: { top: 0.12, bottom: 0 } });
			d.chart.panes()[1]?.setHeight(VOLUME_PANE_PX);
		}
		if (!wanted && d.volume) {
			d.chart.removeSeries(d.volume);
			d.volume = null;
			if (d.chart.panes().length > 1) d.chart.removePane(1);
		}
		return d.volume;
	}

	/*
	 * Feeding the canvas. A new symbol or range replaces the data and fits it to
	 * the width. A price tick changes only the last candle, or adds one, and goes
	 * through `update` so a reader who has zoomed or panned stays where they are.
	 */
	$effect(() => {
		const d = drawn;
		const { candles, average, hasVolume } = series;
		const key = `${symbol}|${range}`;
		if (!d) return;

		const time = (date: string): Time =>
			range === '1D' ? (exchangeSeconds(date) as UTCTimestamp) : (date as Time);
		const candle = (b: ApiBar) => ({
			time: time(b.date),
			open: b.open,
			high: b.high,
			low: b.low,
			close: b.close
		});
		const bar = (b: ApiBar) => ({
			time: time(b.date),
			value: b.volume ?? 0,
			color: b.close >= b.open ? d.upWash : d.downWash
		});
		const point = (p: AveragePoint) => ({ time: time(p.date), value: p.value });

		const n = candles.length;
		const tick =
			last !== null &&
			last.key === key &&
			n > 0 &&
			candles[0].date === last.first &&
			((n === last.n && candles[n - 1].date === last.end) ||
				(n === last.n + 1 && candles[n - 2].date === last.end));

		if (tick) {
			for (const b of candles.slice(last!.n - 1)) {
				d.candles.update(candle(b));
				d.volume?.update(bar(b));
			}
			const p = average[average.length - 1];
			if (p) d.average.update(point(p));
		} else {
			d.candles.setData(candles.map(candle));
			volumePane(d, hasVolume)?.setData(candles.map(bar));
			d.average.setData(average.map(point));
			d.chart.applyOptions({ timeScale: { timeVisible: range === '1D' } });
			// Fit on a new symbol or range — and again when its bars land, since
			// the first draw for a key is usually the empty one before the fetch.
			if (last?.key !== key || last.n === 0) fit(d);
		}

		last = { key, n, first: candles[0]?.date, end: candles[n - 1]?.date };
	});

	const label = $derived(
		`${symbol} price, ${range}, ${range === '1D' ? 'five-minute' : range === '5Y' ? 'weekly' : 'daily'} candles`
	);
</script>

<div class="chart">
	<div class="canvas" bind:this={host} role="img" aria-label={label}></div>

	{#if !series.candles.length}
		<div class="state">
			{#if bars === undefined && !settled}
				<Skeleton height="100%" radius="var(--r-chip)" />
			{:else if bars === undefined && error}
				<ErrorPanel title="The chart could not load" detail={error} />
			{:else}
				<p class="empty">No price history for {symbol}.</p>
			{/if}
		</div>
	{/if}
</div>

<style>
	.chart {
		flex: none;
		/* The design's chart block, the same height the TradingView embed used,
		   so switching between the two moves nothing else on the page. */
		height: 326px;
		padding: 6px 14px 0;
		position: relative;
	}

	.canvas {
		height: 100%;
		width: 100%;
		border-radius: var(--r-chip);
		overflow: hidden;
	}

	.state {
		position: absolute;
		inset: 6px 14px 0;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--panel);
	}

	.empty {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-caption);
	}
</style>
