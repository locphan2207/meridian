import { macd as computeMacd, rsi as computeRsi, sma } from './indicators';
import { AXIS_LABELS, series, type Bar, type Range } from './series';
import { num } from './format';

/**
 * Chart geometry: turns a bar series into SVG path strings.
 *
 * Each pane has its own viewBox and is stretched with preserveAspectRatio="none",
 * so all coordinates here are in the pane's own units, not pixels.
 */
const W = 1000;
const PRICE_H = 400;
const VOL_H = 62;
const RSI_H = 60;
const MACD_H = 60;
/** MACD is centred in its pane and swings ±this. */
const MACD_AMP = 26;

export interface GridLine {
	/** y in price-pane units. */
	y: number;
	/** Percentage down the pane, for positioning the HTML label. */
	pct: number;
	label: string;
}

export interface ChartGeometry {
	upBodies: string;
	downBodies: string;
	upWicks: string;
	downWicks: string;
	volUp: string;
	volDown: string;
	macdUp: string;
	macdDown: string;
	gridPath: string;
	ma: string;
	rsiLine: string;
	macdLine: string;
	signalLine: string;
	grid: GridLine[];
	axisLabels: string[];
	lastY: number;
	/** OHLC readout for the toolbar. */
	o: string;
	h: string;
	l: string;
	c: string;
	rsiNow: number | undefined;
	macdNow: number;
	volLabel: string;
}

const cache = new Map<string, ChartGeometry>();

export function chart(symbol: string, range: Range): ChartGeometry {
	const key = `${symbol}|${range}`;
	const hit = cache.get(key);
	if (hit) return hit;

	const bars = series(symbol, range);
	const geometry = build(bars, range);
	cache.set(key, geometry);
	return geometry;
}

function build(bars: Bar[], range: Range): ChartGeometry {
	const n = bars.length;
	const closes = bars.map((b) => b.c);

	// Price scale, padded 8% so candles never touch the pane edges.
	let min = Math.min(...bars.map((b) => b.lo));
	let max = Math.max(...bars.map((b) => b.hi));
	const pad = (max - min) * 0.08;
	min -= pad;
	max += pad;

	const y = (v: number) => PRICE_H - ((v - min) / (max - min)) * PRICE_H;
	const colWidth = W / n;
	const bodyWidth = Math.max(1.6, colWidth * 0.58);
	const bw = bodyWidth.toFixed(2);
	const centre = (i: number) => i * colWidth + colWidth / 2;
	const volMax = Math.max(...bars.map((b) => b.v));

	let upBodies = '';
	let downBodies = '';
	let upWicks = '';
	let downWicks = '';
	let volUp = '';
	let volDown = '';

	for (const [i, bar] of bars.entries()) {
		const up = bar.c >= bar.o;
		const cx = centre(i);
		const x = (cx - bodyWidth / 2).toFixed(2);
		const top = y(Math.max(bar.o, bar.c)).toFixed(2);
		const height = Math.max(1, Math.abs(y(bar.o) - y(bar.c))).toFixed(2);
		const volHeight = (bar.v / volMax) * (VOL_H - 4);

		const body = `M${x} ${top}h${bw}v${height}h-${bw}Z`;
		const wick = `M${cx.toFixed(2)} ${y(bar.hi).toFixed(2)}V${y(bar.lo).toFixed(2)}`;
		const vol = `M${x} ${(VOL_H - volHeight).toFixed(2)}h${bw}v${volHeight.toFixed(2)}h-${bw}Z`;

		if (up) {
			upBodies += body;
			upWicks += wick;
			volUp += vol;
		} else {
			downBodies += body;
			downWicks += wick;
			volDown += vol;
		}
	}

	const ma = sma(closes, 20)
		.map((v, i) => `${centre(i).toFixed(1)},${y(v).toFixed(1)}`)
		.join(' ');

	// RSI values start one bar in; skip the unstable head of the series.
	const rsiValues = computeRsi(closes, 14);
	const rsiStart = Math.min(13, Math.max(0, rsiValues.length - 2));
	const rsiLine = rsiValues
		.slice(rsiStart)
		.map((v, i) => `${centre(i + rsiStart + 1).toFixed(1)},${(RSI_H - (v / 100) * RSI_H).toFixed(1)}`)
		.join(' ');

	const { macd: macdValues, signal, histogram } = computeMacd(closes);
	const macdScale =
		Math.max(...[...macdValues, ...signal, ...histogram].map(Math.abs)) || 1;
	const macdY = (v: number) => MACD_H / 2 - (v / macdScale) * MACD_AMP;

	let macdUp = '';
	let macdDown = '';
	for (const [i, v] of histogram.entries()) {
		const h = Math.max(0.8, (Math.abs(v) / macdScale) * MACD_AMP);
		const x = (centre(i) - bodyWidth / 2).toFixed(2);
		const top = (v >= 0 ? MACD_H / 2 - h : MACD_H / 2).toFixed(2);
		const bar = `M${x} ${top}h${bw}v${h.toFixed(2)}h-${bw}Z`;
		if (v >= 0) macdUp += bar;
		else macdDown += bar;
	}

	const macdLine = macdValues.map((v, i) => `${centre(i).toFixed(1)},${macdY(v).toFixed(1)}`).join(' ');
	const signalLine = signal.map((v, i) => `${centre(i).toFixed(1)},${macdY(v).toFixed(1)}`).join(' ');

	const gridCount = 5;
	const grid: GridLine[] = [];
	let gridPath = '';
	for (let i = 0; i < gridCount; i++) {
		const t = i / (gridCount - 1);
		const value = max - t * (max - min);
		const gy = t * PRICE_H;
		gridPath += `M0 ${gy.toFixed(1)}H${W}`;
		grid.push({ y: Number(gy.toFixed(1)), pct: t * 100, label: num(value, value > 500 ? 0 : 2) });
	}

	const last = bars[n - 1];
	const totalVol = bars.reduce((a, b) => a + b.v, 0);

	return {
		upBodies,
		downBodies,
		upWicks,
		downWicks,
		volUp,
		volDown,
		macdUp,
		macdDown,
		gridPath,
		ma,
		rsiLine,
		macdLine,
		signalLine,
		grid,
		axisLabels: AXIS_LABELS[range] ?? [],
		lastY: Number(y(last.c).toFixed(1)),
		o: num(last.o),
		h: num(last.hi),
		l: num(last.lo),
		c: num(last.c),
		rsiNow: rsiValues.at(-1),
		macdNow: macdValues[n - 1],
		volLabel: `${(totalVol * 4.2).toFixed(1)}M avg`
	};
}

export const PANES = { W, PRICE_H, VOL_H, RSI_H, MACD_H } as const;
