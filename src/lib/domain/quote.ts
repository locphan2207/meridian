import { DB } from '$lib/data/mock/db';
import { company, nextEarnings } from '$lib/state/company.svelte';
import { live, quoteOf } from '$lib/state/live.svelte';
import { num, signed, pct as fmtPct, direction } from './format';

/** A label/value pair for the stat grids, and whether the value is simulated. */
export interface Stat {
	k: string;
	v: string;
	sim?: boolean;
}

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
	const d = quoteOf(symbol) ?? DB[symbol];
	const change = (d.px * d.pct) / 100;

	// Open/High/Low/Prev were fabricated off the last price because nothing
	// supplied them. The snapshot does, so prefer it and keep the fabrication
	// only as the fallback for a symbol the feed hasn't answered for.
	const l = live.get(symbol);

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
			{ k: 'Open', v: num(l ? l.open : d.px - change * 0.7) },
			{ k: 'High', v: num(l ? l.high : d.px * 1.008) },
			{ k: 'Low', v: num(l ? l.low : d.px * 0.989) },
			{ k: 'Prev', v: num(l ? l.prevClose : d.px - change) },
			{ k: 'Vol', v: d.avgVol },
			{ k: 'Mkt cap', v: d.mcap },
			{ k: '52w', v: `${num(d.lo, 0)} – ${num(d.hi, 0)}` },
			{ k: 'Earnings', v: d.earn }
		]
	};
}

/**
 * The key-statistics grid, used by Overview and Signals.
 *
 * Read through the accessor rather than `DB`, so the rows the fundamentals
 * endpoint answers for are the fetched ones. `sim` is set per row against the
 * record that produced it, which is the only way this grid can be honest now
 * that it is genuinely mixed: nine of the twelve go real when the record lands,
 * and short interest and implied vol never do.
 */
export function statistics(symbol: string): Stat[] {
	const d = quoteOf(symbol) ?? DB[symbol];
	const record = company.get(symbol);
	const f = record.fundamentals;
	const absent = (v: number | undefined) => v === undefined;

	return [
		{ k: 'Market cap', v: d.mcap, sim: !(f?.marketCap ?? record.profile?.marketCap) },
		{ k: 'P/E trailing', v: d.pe.toFixed(1), sim: absent(f?.peTTM) },
		// Forward multiples are an estimates product, and estimates are premium
		// on this vendor — so this row is simulated for every symbol today.
		{ k: 'P/E forward', v: d.fpe.toFixed(1), sim: absent(f?.peForward) },
		{ k: 'EPS (ttm)', v: num(d.eps), sim: absent(f?.epsTTM) },
		{ k: 'Dividend yield', v: d.div, sim: absent(f?.dividendYield) },
		{ k: 'Beta (5y)', v: d.beta.toFixed(2), sim: absent(f?.beta) },
		{ k: '52-week low', v: num(d.lo), sim: absent(f?.week52Low) },
		{ k: '52-week high', v: num(d.hi), sim: absent(f?.week52High) },
		{ k: 'Avg volume', v: d.avgVol, sim: absent(f?.avgVolume) },
		// No free-tier endpoint for either, and no options data on this vendor at
		// all — these two stay simulated whatever the key.
		{ k: 'Short interest', v: d.si, sim: true },
		{ k: 'Implied vol', v: `${(d.iv0 * 100).toFixed(1)}%`, sim: true },
		{ k: 'Next earnings', v: d.earn, sim: !nextEarnings(record) }
	];
}
