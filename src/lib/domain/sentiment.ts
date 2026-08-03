import { DB } from '$lib/data/mock/db';
import { clamp } from './format';
import { hash, rng } from './random';

export interface Sentiment {
	consensus: string;
	score: number;
	ratingCount: number;
	buy: number;
	hold: number;
	sell: number;
	/** Percentage widths for the ratings distribution bar. */
	buyPct: number;
	holdPct: number;
	sellPct: number;
	ptLo: number;
	ptAvg: number;
	ptHi: number;
	upside: number;
	/** Positions along the 12-month target scale, in percent. */
	nowPct: number;
	avgPct: number;
	fg: number;
	fgLabel: string;
	fgTone: 'up' | 'accent' | 'neutral' | 'down';
	bull: number;
	bear: number;
	votes: string;
	pcr: number;
	pcrNote: string;
	shortInterest: string;
	shortNote: string;
	/** 14 daily social-buzz bars, normalised to the peak. */
	buzz: { height: number; recent: boolean }[];
	buzzDelta: string;
	buzzPeak: string;
}

export function sentiment(symbol: string): Sentiment {
	const d = DB[symbol];
	const total = d.buy + d.hold + d.sell;
	const score = total === 0 ? 0 : (5 * d.buy + 3 * d.hold + 1 * d.sell) / total;

	const consensus =
		total === 0
			? 'n/a'
			: score >= 4.3
				? 'Strong buy'
				: score >= 3.6
					? 'Buy'
					: score >= 2.6
						? 'Hold'
						: 'Reduce';

	const fgLabel =
		d.fg >= 75
			? 'Extreme greed'
			: d.fg >= 60
				? 'Greed'
				: d.fg >= 45
					? 'Neutral'
					: d.fg >= 30
						? 'Fear'
						: 'Extreme fear';

	const fgTone = d.fg >= 70 ? 'up' : d.fg >= 55 ? 'accent' : d.fg >= 40 ? 'neutral' : 'down';

	// 14 days of buzz, with the last two days highlighted as "now".
	const r = rng(hash('buzz' + symbol));
	const raw: number[] = [];
	let peak = 0;
	let peakIndex = 0;
	for (let i = 0; i < 14; i++) {
		const v = 0.3 + r() * 0.55 + (i > 9 ? 0.25 : 0);
		raw.push(v);
		if (v > peak) {
			peak = v;
			peakIndex = i;
		}
	}

	const span = d.ptHi - d.ptLo || 1;

	return {
		consensus,
		score,
		ratingCount: total,
		buy: d.buy,
		hold: d.hold,
		sell: d.sell,
		buyPct: total ? (d.buy / total) * 100 : 0,
		holdPct: total ? (d.hold / total) * 100 : 0,
		sellPct: total ? (d.sell / total) * 100 : 0,
		ptLo: d.ptLo,
		ptAvg: d.ptAvg,
		ptHi: d.ptHi,
		upside: (d.ptAvg / d.px - 1) * 100,
		nowPct: clamp(((d.px - d.ptLo) / span) * 100, 2, 98),
		avgPct: clamp(((d.ptAvg - d.ptLo) / span) * 100, 2, 98),
		fg: d.fg,
		fgLabel,
		fgTone,
		bull: d.bull,
		bear: 100 - d.bull,
		votes: `${12 + (hash(symbol) % 40)}k`,
		pcr: d.pcr,
		pcrNote: d.pcr > 1 ? 'Hedging heavy' : d.pcr < 0.75 ? 'Call-skewed' : 'Balanced',
		shortInterest: d.si,
		shortNote: parseFloat(d.si) > 3 ? 'Squeeze risk' : 'Low float pressure',
		buzz: raw.map((v, i) => ({ height: Math.round((v / peak) * 100), recent: i >= 12 })),
		buzzDelta: `+${18 + (hash(symbol) % 60)}%`,
		buzzPeak: `peak Jul ${20 + peakIndex}`
	};
}
