import { describe, expect, it } from 'vitest';
import { rsiTrack } from './rsiTrack';

describe('rsiTrack', () => {
	it('places the marker at the value on a 0–100 track', () => {
		expect(rsiTrack(55)?.at).toBeCloseTo(0.55);
		expect(rsiTrack(0)?.at).toBe(0);
		expect(rsiTrack(100)?.at).toBe(1);
	});

	it('shades 30 to 70', () => {
		const band = rsiTrack(50)!.band;
		expect(band.from).toBeCloseTo(0.3);
		expect(band.width).toBeCloseTo(0.4);
	});

	it('names the side of the band', () => {
		expect(rsiTrack(24)?.zone).toBe('oversold');
		expect(rsiTrack(30)?.zone).toBe('neutral');
		expect(rsiTrack(70)?.zone).toBe('neutral');
		expect(rsiTrack(74)?.zone).toBe('overbought');
	});

	it('pins a value off the scale to the end rather than off the track', () => {
		expect(rsiTrack(-4)?.at).toBe(0);
		expect(rsiTrack(104)?.at).toBe(1);
	});

	it('draws no track without a value', () => {
		expect(rsiTrack(undefined)).toBeUndefined();
		expect(rsiTrack(Number.NaN)).toBeUndefined();
	});
});
