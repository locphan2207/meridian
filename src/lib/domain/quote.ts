import { DB } from '$lib/data/mock/db';
import { num, signed, pct as fmtPct, direction } from './format';

export interface QuoteView {
	symbol: string;
	name: string;
	sector: string;
	last: string;
	change: string;
	changePct: string;
	dir: 'up' | 'down';
	afterHours: string;
	/** The four-column stat strip beside the price. */
	strip: { k: string; v: string }[];
}

export function quoteView(symbol: string): QuoteView {
	const d = DB[symbol];
	const change = (d.px * d.pct) / 100;

	return {
		symbol,
		name: d.name,
		sector: d.sector,
		last: num(d.px),
		change: signed(change),
		changePct: fmtPct(d.pct),
		dir: direction(d.pct),
		afterHours: signed(change * 0.12),
		strip: [
			{ k: 'Open', v: num(d.px - change * 0.7) },
			{ k: 'High', v: num(d.px * 1.008) },
			{ k: 'Low', v: num(d.px * 0.989) },
			{ k: 'Prev', v: num(d.px - change) },
			{ k: 'Vol', v: d.avgVol },
			{ k: 'Mkt cap', v: d.mcap },
			{ k: '52w', v: `${num(d.lo, 0)} – ${num(d.hi, 0)}` },
			{ k: 'Earnings', v: d.earn }
		]
	};
}

/** The key-statistics grid, used by Overview and Signals. */
export function statistics(symbol: string): { k: string; v: string }[] {
	const d = DB[symbol];
	return [
		{ k: 'Market cap', v: d.mcap },
		{ k: 'P/E trailing', v: d.pe.toFixed(1) },
		{ k: 'P/E forward', v: d.fpe.toFixed(1) },
		{ k: 'EPS (ttm)', v: num(d.eps) },
		{ k: 'Dividend yield', v: d.div },
		{ k: 'Beta (5y)', v: d.beta.toFixed(2) },
		{ k: '52-week low', v: num(d.lo) },
		{ k: '52-week high', v: num(d.hi) },
		{ k: 'Avg volume', v: d.avgVol },
		{ k: 'Short interest', v: d.si },
		{ k: 'Implied vol', v: `${(d.iv0 * 100).toFixed(1)}%` },
		{ k: 'Next earnings', v: d.earn }
	];
}
