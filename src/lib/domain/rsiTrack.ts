/**
 * The screener's RSI cell as a track (#208): 0 to 100 left to right, the
 * 30–70 band shaded, and a marker at the value.
 *
 * Positions are fractions of the track's width, so the component sets them
 * as percentages and the cell's width stays CSS's decision. The band is the
 * conventional oversold / overbought pair the Signal Read's RSI check and the
 * presets ("RSI under 30", "RSI over 70") use; it is not a scale of its own.
 *
 * Absent means absent: no value, or one that is not a number, is no track —
 * the cell draws an em dash and nothing else, never a marker parked at 0.
 */

export const RSI_OVERSOLD = 30;
export const RSI_OVERBOUGHT = 70;

export interface RsiTrack {
	/** The marker's position, 0–1; a value outside 0–100 is pinned to an end. */
	at: number;
	/** The shaded band's start and width, 0–1. */
	band: { from: number; width: number };
	/** Which side of the band the value sits on. */
	zone: 'oversold' | 'neutral' | 'overbought';
}

export function rsiTrack(rsi: number | undefined): RsiTrack | undefined {
	if (rsi === undefined || !Number.isFinite(rsi)) return undefined;
	const at = Math.min(100, Math.max(0, rsi)) / 100;
	return {
		at,
		band: { from: RSI_OVERSOLD / 100, width: (RSI_OVERBOUGHT - RSI_OVERSOLD) / 100 },
		zone: rsi < RSI_OVERSOLD ? 'oversold' : rsi > RSI_OVERBOUGHT ? 'overbought' : 'neutral'
	};
}
