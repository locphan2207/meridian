/**
 * Pure geometry and formatting helpers for the Screener Quick-Preview Drawer (#492).
 *
 * Kept free of Svelte imports so every calculation is unit-tested in Vitest and
 * shares the exact same meter geometry (`meterCell.ts`), check ordering
 * (`checkNames.ts`), and stance arithmetic (`theRead.ts`) as the terminal's
 * Signal Inspector and the sign-in screen's live card.
 */

import type { ApiBar, ApiSignalRead, ApiVerdict } from '$lib/data/api';
import { CHECK_NAMES, groupRuns } from './checkNames';
import { NONE, num, pct } from './format';
import {
	BAND_COMPACT,
	cellBox,
	gapAfter,
	placeOf,
	type MeterPlace,
	type MeterScale
} from './meterCell';
import { CHECK_COUNT } from './signalRead';
import { scaleLabel, stepFor } from './theRead';

/** Computed SVG geometry and period figures for the preview's 3M price sparkline. */
export interface SparklineGeometry {
	/** Open SVG polyline path (`M x,y L ...`) for the close series. */
	linePath: string;
	/** Closed SVG area path under the close series, down to `height`. */
	areaPath: string;
	/** Y coordinate of the period's opening close (for a subtle baseline rule). */
	baseY: number;
	/** Coordinates of the latest close point (for a terminal dot). */
	lastX: number;
	lastY: number;
	startClose: number;
	endClose: number;
	/** Minimum close across the series. */
	low: number;
	/** Maximum close across the series. */
	high: number;
	/** Percent change from first close to last close; absent if start close is <= 0. */
	changePct?: number;
	/** Direction for `--up` / `--down` colouring. */
	dir: 'up' | 'down';
	fromDate?: string;
	toDate?: string;
}

/**
 * Turns a series of daily bars (oldest first) into crisp SVG sparkline paths.
 *
 * Returns `undefined` when fewer than two finite closes are available so the
 * drawer renders an honest absence rather than a flat line invented from nothing.
 */
export function sparklineGeometry(
	bars: readonly ApiBar[] | undefined,
	width = 280,
	height = 68,
	inset = 6
): SparklineGeometry | undefined {
	if (!bars?.length || width <= 0 || height <= 0) return undefined;

	const valid = bars.filter((b) => Number.isFinite(b.close));
	if (valid.length < 2) return undefined;

	const closes = valid.map((b) => b.close);
	const low = Math.min(...closes);
	const high = Math.max(...closes);
	const span = high - low;

	const padY = Math.min(inset, height / 4);
	const usableH = height - 2 * padY;
	const round = (v: number) => Number(v.toFixed(2));
	const yOf = (close: number) =>
		span > 0 ? round(padY + (1 - (close - low) / span) * usableH) : round(height / 2);

	const n = closes.length;
	const coords: [number, number][] = closes.map((close, i) => [
		round((i / (n - 1)) * width),
		yOf(close)
	]);

	const linePath = coords
		.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`)
		.join(' ');
	const [firstX] = coords[0];
	const [lastX, lastY] = coords[coords.length - 1];
	const bottom = round(height);
	const areaPath = `${linePath} L${lastX},${bottom} L${firstX},${bottom} Z`;

	const startClose = closes[0];
	const endClose = closes[closes.length - 1];
	const changePct = startClose > 0 ? ((endClose - startClose) / startClose) * 100 : undefined;

	return {
		linePath,
		areaPath,
		baseY: yOf(startClose),
		lastX,
		lastY,
		startClose,
		endClose,
		low,
		high,
		changePct,
		dir: endClose >= startClose ? 'up' : 'down',
		fromDate: valid[0].date,
		toDate: valid[valid.length - 1].date
	};
}

/** One cell of the quick-preview drawer's 11-bar conviction meter. */
export interface PreviewMeterCell {
	index: number;
	/** Full check name for tooltips (e.g. "Trend vs 50/200-day moving average"). */
	name: string;
	/** Short check label (e.g. "Trend"). */
	label: string;
	verdict: ApiVerdict;
	place: MeterPlace;
	top: number;
	height: number;
	/** Left margin in px before this cell (wider at group boundaries). */
	gapBefore: number;
}

const ORDERED_CHECKS = Object.entries(CHECK_NAMES);

/**
 * Projects an `ApiSignalRead`'s verdict array onto `meterCell.ts` geometry with
 * group gaps (`Price`, `Street`, `Positioning`, `Crowd`) and human check names.
 */
export function previewMeterCells(
	meter: readonly ApiVerdict[] | undefined,
	scale: MeterScale = BAND_COMPACT
): PreviewMeterCell[] {
	if (!meter?.length) return [];
	const grouped = meter.length === CHECK_COUNT;
	const runs = grouped
		? groupRuns(ORDERED_CHECKS.map(([name]) => ({ name })))
		: [meter.length];

	return meter.map((verdict, i) => {
		const place = placeOf(verdict);
		const box = cellBox(place, scale);
		const entry = grouped ? ORDERED_CHECKS[i] : undefined;
		return {
			index: i,
			name: entry ? entry[0] : `Check ${i + 1}`,
			label: entry ? entry[1].label : `Check ${i + 1}`,
			verdict,
			place,
			top: box.top,
			height: box.height,
			gapBefore: i > 0 ? gapAfter(scale, runs, i - 1) : 0
		};
	});
}

export interface TallySegment {
	text: string;
	tone: 'bull' | 'bear' | 'ink' | 'absent';
}

export interface PreviewStance {
	answered: number;
	/** Step on the 7-point scale (−3..3); absent when all neutral or nothing answered. */
	step?: number;
	/** Normalized 0..1 position along the 7-step stance track. */
	at?: number;
	tone: 'bull' | 'bear' | 'ink';
	scaleAria?: string;
	tally: TallySegment[];
	/** Shown only when some checks had no input (`on 8 of 11`). */
	basis?: string;
	meterAria: string;
}

/**
 * Derives the stance scale position, coloured tally segments, and accessible
 * descriptions for an `ApiSignalRead`, matching `SignalInspector` and `ConvictionMeter`.
 */
export function previewStance(read: ApiSignalRead | undefined): PreviewStance | undefined {
	if (!read) return undefined;
	const answered = read.bullish + read.bearish + read.neutral;
	const sided = read.bullish > 0 || read.bearish > 0;
	const step = answered > 0 && sided ? stepFor(read.bullish - read.bearish, answered) : undefined;
	const at = step === undefined ? undefined : (step + 3) / 6;
	const tone: 'bull' | 'bear' | 'ink' =
		step === undefined || step === 0 ? 'ink' : step > 0 ? 'bull' : 'bear';

	const tally: TallySegment[] = [
		...(answered > 0
			? [
					{ text: `${read.bullish} bullish`, tone: 'bull' as const },
					{ text: `${read.bearish} bearish`, tone: 'bear' as const },
					{ text: `${read.neutral} neutral`, tone: 'ink' as const }
				]
			: []),
		...(read.absent > 0 ? [{ text: `${read.absent} no data`, tone: 'absent' as const }] : [])
	];

	const basis =
		read.absent > 0 && answered > 0 ? `on ${answered} of ${read.meter.length}` : undefined;

	const parts = tally.map((t) => t.text).join(', ');
	const meterAria = `${read.symbol} signals: ${parts || 'no data'}${basis ? `, ${basis}` : ''}`;

	return {
		answered,
		step,
		at,
		tone,
		scaleAria: step === undefined ? undefined : scaleLabel(read.stance, step),
		tally,
		basis,
		meterAria
	};
}

const VERDICT_WORDS: Readonly<Record<ApiVerdict, string>> = {
	BULLISH: 'Bullish',
	BEARISH: 'Bearish',
	NEUTRAL: 'Neutral',
	ABSENT: 'No data'
};

export function verdictLabel(verdict: ApiVerdict): string {
	return VERDICT_WORDS[verdict];
}

/** Formats a 52-week low–high pair, returning `—` if either bound is absent or invalid. */
export function formatWeek52Range(low: number | undefined, high: number | undefined): string {
	if (low === undefined || high === undefined) return NONE;
	if (!Number.isFinite(low) || !Number.isFinite(high) || high < low) return NONE;
	return `${num(low)} – ${num(high)}`;
}

/** Formats the 3M sparkline accessible summary. */
export function sparklineAria(symbol: string, spark: SparklineGeometry): string {
	const move = spark.changePct === undefined ? '' : `, ${pct(spark.changePct)}`;
	return `3-month price trend for ${symbol}${move}, low ${num(spark.low)}, high ${num(spark.high)}`;
}
