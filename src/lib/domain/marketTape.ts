import type { ApiMacroAnswer } from '$lib/data/api';
import { NONE, clamp, monthDay, numOr } from './format';
import { daysUntil, yieldAt } from './relative';
import { sessionDay } from './session';

/**
 * Pure domain helpers for the top bar's market tape (`shell/IndexStrip.svelte`,
 * #525): building the Treasury-rate and FOMC tape entries from `/api/macro`
 * and deciding when the single-row tape overflows into a seamless Nasdaq-style
 * horizontal marquee.
 *
 * Kept Svelte-free so every state (pending, whole, locked, absent, partial
 * failure, total failure) and every overflow / duration boundary is covered by
 * unit tests.
 */

export type MacroTapeId = '10Y' | '2Y' | 'FOMC';

export interface MacroTapeItem {
	id: MacroTapeId;
	label: string;
	href: '/macro';
	/** Formatted figure (`4.32%`, `Jan 28`), `NONE` (`—`) when absent, or empty while pending. */
	value: string;
	/** Waiting for `/api/macro` to settle for the first time. */
	pending: boolean;
	/** Settled with no reading to display. */
	absent: boolean;
	/** The macro route failed or reported this specific upstream in `partial`. */
	stale: boolean;
	/** Descriptive tooltip naming the figure and its provenance date or countdown. */
	title: string;
	/** Width of the pending skeleton bar so loading matches settled cadence. */
	skeletonWidth: string;
}

export interface MacroTapeInput {
	answer: ApiMacroAnswer | undefined;
	settled: boolean;
	error: string | null;
}

const CURVE_SOURCE = 'treasury/yield-curve';
const FOMC_SOURCE = 'fed/fomc-calendar';

function formatYield(value: number | undefined): string {
	return value === undefined ? NONE : `${numOr(value)}%`;
}

/**
 * Projects `/api/macro`'s store state into the three core macro reads carried
 * on the market tape (`10Y`, `2Y`, `FOMC`).
 *
 * Works identically on whole `ApiMacro` and free-tier `ApiMacroLocked`
 * responses, because `macroLocked` preserves the 2Y/10Y par yields, the curve
 * date, the next FOMC decision, `today`, and the relevant `partial` entries.
 */
export function macroTapeItems({ answer, settled, error }: MacroTapeInput): MacroTapeItem[] {
	const pending = !settled;
	const curve = answer?.curve?.latest;
	const tenYear = yieldAt(curve?.points, '10Y');
	const twoYear = yieldAt(curve?.points, '2Y');
	const curveDay = curve?.date ? sessionDay(curve.date) : undefined;
	const next = answer?.next;
	const countdown = answer && next ? daysUntil(answer.today, next.end) : undefined;

	const partial = answer?.partial ?? [];
	const curveStale = error !== null || partial.includes(CURVE_SOURCE);
	const fomcStale = error !== null || partial.includes(FOMC_SOURCE);

	const fomcDate = next ? monthDay(next.end) : NONE;
	const fomcAbsent = !pending && fomcDate === NONE;

	return [
		{
			id: '10Y',
			label: '10Y',
			href: '/macro',
			value: pending ? '' : formatYield(tenYear),
			pending,
			absent: !pending && tenYear === undefined,
			stale: curveStale,
			title: curveDay ? `10-year Treasury par yield · curve of ${curveDay}` : '10-year Treasury par yield',
			skeletonWidth: '36px'
		},
		{
			id: '2Y',
			label: '2Y',
			href: '/macro',
			value: pending ? '' : formatYield(twoYear),
			pending,
			absent: !pending && twoYear === undefined,
			stale: curveStale,
			title: curveDay ? `2-year Treasury par yield · curve of ${curveDay}` : '2-year Treasury par yield',
			skeletonWidth: '36px'
		},
		{
			id: 'FOMC',
			label: 'FOMC',
			href: '/macro',
			value: pending ? '' : fomcDate,
			pending,
			absent: fomcAbsent,
			stale: fomcStale,
			title:
				fomcDate !== NONE
					? countdown
						? `Next FOMC decision · ${fomcDate} (${countdown})`
						: `Next FOMC decision · ${fomcDate}`
					: 'Next FOMC decision',
			skeletonWidth: '44px'
		}
	];
}

/* ---- Marquee fit & speed ------------------------------------------------ */

/** Subpixel layout slack so a track equal to its container stays calmly still. */
export const TAPE_FIT_SLACK = 0.5;
/** Calm trading-floor glide speed in CSS pixels per second. */
export const TAPE_SPEED_PX_PER_SEC = 36;
/** Separator width appended to each marquee cycle so loops space evenly. */
export const TAPE_LOOP_GAP_PX = 33;
export const TAPE_MIN_DURATION_SEC = 10;
export const TAPE_MAX_DURATION_SEC = 45;

export interface TapeLayout {
	/** True when the single full track is wider than the available container. */
	overflow: boolean;
	/** Full-cycle animation duration in seconds (always finite and bounded). */
	durationSec: number;
}

/**
 * Decides whether the market tape stays stationary or switches to a continuous
 * marquee loop, and computes a smooth constant-speed duration for one cycle.
 *
 * `trackWidth` is the width of the single primary item group (excluding any
 * loop separator), and `containerWidth` is the strip's available viewport
 * width. Measuring the primary group alone prevents feedback oscillation when
 * the loop separator mounts or unmounts.
 */
export function tapeLayout(
	trackWidth: number,
	containerWidth: number,
	options?: {
		speedPxPerSec?: number;
		loopGapPx?: number;
		minDurationSec?: number;
		maxDurationSec?: number;
	}
): TapeLayout {
	const speed = options?.speedPxPerSec ?? TAPE_SPEED_PX_PER_SEC;
	const loopGap = options?.loopGapPx ?? TAPE_LOOP_GAP_PX;
	const minDur = options?.minDurationSec ?? TAPE_MIN_DURATION_SEC;
	const maxDur = options?.maxDurationSec ?? TAPE_MAX_DURATION_SEC;

	const validTrack = Number.isFinite(trackWidth) && trackWidth > 0;
	const validContainer = Number.isFinite(containerWidth) && containerWidth > 0;

	if (!validTrack || !validContainer) {
		return { overflow: false, durationSec: minDur };
	}

	const overflow = trackWidth > containerWidth + TAPE_FIT_SLACK;
	const cycleWidth = trackWidth + Math.max(0, loopGap);
	const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : TAPE_SPEED_PX_PER_SEC;
	const rawSec = cycleWidth / safeSpeed;
	const durationSec = Math.round(clamp(rawSec, minDur, maxDur) * 10) / 10;

	return { overflow, durationSec };
}
