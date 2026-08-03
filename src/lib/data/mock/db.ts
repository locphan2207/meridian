import type { Quote } from '../types';

/**
 * The 12 fully modelled symbols, transcribed from the design prototype so the
 * UI reproduces the reference screenshots exactly.
 *
 * All figures are simulated — the top bar says so, and that disclosure has to
 * stay until a real feed is wired in behind `data/provider.ts`.
 */
export const DB: Record<string, Quote> = {
	NVDA: { symbol: 'NVDA', name: 'NVIDIA Corp', sector: 'Semiconductors', px: 181.42, pct: 2.36, mcap: '4.41T', pe: 52.4, fpe: 38.1, eps: 3.46, div: '0.03%', beta: 1.72, lo: 86.62, hi: 196.4, avgVol: '182.4M', earn: 'Aug 27', buy: 58, hold: 6, sell: 1, ptLo: 120, ptAvg: 212, ptHi: 275, fg: 74, bull: 71, pcr: 0.62, si: '1.2%', iv0: 0.44, ivr: 38, buzzSeed: 11 },
	AAPL: { symbol: 'AAPL', name: 'Apple Inc', sector: 'Consumer tech', px: 232.18, pct: 0.42, mcap: '3.48T', pe: 34.9, fpe: 29.6, eps: 6.65, div: '0.44%', beta: 1.14, lo: 169.21, hi: 248.7, avgVol: '54.1M', earn: 'Oct 29', buy: 31, hold: 14, sell: 3, ptLo: 184, ptAvg: 249, ptHi: 300, fg: 61, bull: 58, pcr: 0.81, si: '0.8%', iv0: 0.26, ivr: 22, buzzSeed: 3 },
	MSFT: { symbol: 'MSFT', name: 'Microsoft Corp', sector: 'Software', px: 512.6, pct: -0.31, mcap: '3.81T', pe: 37.2, fpe: 31.4, eps: 13.78, div: '0.65%', beta: 0.92, lo: 385.44, hi: 561.8, avgVol: '21.7M', earn: 'Oct 23', buy: 44, hold: 5, sell: 0, ptLo: 430, ptAvg: 566, ptHi: 640, fg: 58, bull: 64, pcr: 0.74, si: '0.6%', iv0: 0.23, ivr: 19, buzzSeed: 7 },
	TSLA: { symbol: 'TSLA', name: 'Tesla Inc', sector: 'Autos & energy', px: 342.75, pct: 3.11, mcap: '1.10T', pe: 118.6, fpe: 82.3, eps: 2.89, div: '—', beta: 2.31, lo: 212.11, hi: 412.9, avgVol: '96.8M', earn: 'Oct 22', buy: 19, hold: 18, sell: 11, ptLo: 120, ptAvg: 334, ptHi: 520, fg: 69, bull: 66, pcr: 1.06, si: '2.9%', iv0: 0.58, ivr: 54, buzzSeed: 23 },
	AMD: { symbol: 'AMD', name: 'Advanced Micro Devices', sector: 'Semiconductors', px: 168.34, pct: 1.84, mcap: '273.1B', pe: 44.8, fpe: 31.9, eps: 3.76, div: '—', beta: 1.86, lo: 94.12, hi: 187.2, avgVol: '48.3M', earn: 'Nov 04', buy: 36, hold: 11, sell: 1, ptLo: 110, ptAvg: 194, ptHi: 250, fg: 66, bull: 62, pcr: 0.79, si: '2.4%', iv0: 0.48, ivr: 41, buzzSeed: 17 },
	JPM: { symbol: 'JPM', name: 'JPMorgan Chase', sector: 'Banks', px: 296.4, pct: -0.55, mcap: '822.5B', pe: 14.1, fpe: 13.2, eps: 21.02, div: '2.02%', beta: 1.08, lo: 212.6, hi: 308.1, avgVol: '9.4M', earn: 'Oct 14', buy: 17, hold: 9, sell: 2, ptLo: 230, ptAvg: 308, ptHi: 355, fg: 54, bull: 51, pcr: 0.92, si: '0.9%', iv0: 0.21, ivr: 16, buzzSeed: 31 },
	XOM: { symbol: 'XOM', name: 'Exxon Mobil', sector: 'Energy', px: 118.72, pct: 0.94, mcap: '508.4B', pe: 15.6, fpe: 14.4, eps: 7.61, div: '3.34%', beta: 0.84, lo: 97.8, hi: 126.4, avgVol: '16.2M', earn: 'Oct 31', buy: 14, hold: 12, sell: 1, ptLo: 98, ptAvg: 127, ptHi: 150, fg: 49, bull: 47, pcr: 1.02, si: '1.1%', iv0: 0.24, ivr: 27, buzzSeed: 5 },
	SPY: { symbol: 'SPY', name: 'SPDR S&P 500 ETF', sector: 'Index ETF', px: 648.35, pct: 0.28, mcap: '651.2B', pe: 24.8, fpe: 22.1, eps: 26.14, div: '1.18%', beta: 1.0, lo: 492.1, hi: 661.2, avgVol: '62.9M', earn: '—', buy: 0, hold: 0, sell: 0, ptLo: 560, ptAvg: 690, ptHi: 760, fg: 57, bull: 55, pcr: 1.11, si: '—', iv0: 0.16, ivr: 12, buzzSeed: 13 },
	GOOGL: { symbol: 'GOOGL', name: 'Alphabet Inc', sector: 'Internet', px: 204.86, pct: 1.12, mcap: '2.48T', pe: 26.4, fpe: 22.8, eps: 7.76, div: '0.41%', beta: 1.04, lo: 142.66, hi: 214.3, avgVol: '28.6M', earn: 'Oct 28', buy: 49, hold: 11, sell: 0, ptLo: 160, ptAvg: 228, ptHi: 280, fg: 63, bull: 68, pcr: 0.71, si: '0.7%', iv0: 0.28, ivr: 24, buzzSeed: 19 },
	META: { symbol: 'META', name: 'Meta Platforms', sector: 'Internet', px: 742.1, pct: -0.86, mcap: '1.87T', pe: 28.9, fpe: 24.2, eps: 25.68, div: '0.28%', beta: 1.22, lo: 512.3, hi: 796.4, avgVol: '13.8M', earn: 'Oct 29', buy: 52, hold: 8, sell: 2, ptLo: 560, ptAvg: 812, ptHi: 950, fg: 60, bull: 59, pcr: 0.86, si: '1.0%', iv0: 0.31, ivr: 29, buzzSeed: 29 },
	AMZN: { symbol: 'AMZN', name: 'Amazon.com', sector: 'Internet retail', px: 238.94, pct: 0.67, mcap: '2.54T', pe: 35.1, fpe: 28.3, eps: 6.81, div: '—', beta: 1.18, lo: 161.38, hi: 249.2, avgVol: '39.2M', earn: 'Oct 30', buy: 57, hold: 4, sell: 0, ptLo: 190, ptAvg: 266, ptHi: 320, fg: 62, bull: 65, pcr: 0.77, si: '0.8%', iv0: 0.29, ivr: 25, buzzSeed: 37 },
	COIN: { symbol: 'COIN', name: 'Coinbase Global', sector: 'Crypto & fintech', px: 372.55, pct: 4.42, mcap: '94.8B', pe: 41.7, fpe: 33.5, eps: 8.94, div: '—', beta: 3.12, lo: 142.58, hi: 428.6, avgVol: '11.6M', earn: 'Nov 06', buy: 16, hold: 14, sell: 6, ptLo: 180, ptAvg: 368, ptHi: 510, fg: 78, bull: 74, pcr: 0.88, si: '6.4%', iv0: 0.72, ivr: 63, buzzSeed: 41 },
	PLTR: { symbol: 'PLTR', name: 'Palantir Technologies', sector: 'Data software', px: 158.9, pct: -2.14, mcap: '374.6B', pe: 212.4, fpe: 168.9, eps: 0.75, div: '—', beta: 2.04, lo: 74.22, hi: 190.4, avgVol: '71.5M', earn: 'Nov 03', buy: 6, hold: 12, sell: 8, ptLo: 60, ptAvg: 142, ptHi: 215, fg: 71, bull: 69, pcr: 1.18, si: '4.1%', iv0: 0.66, ivr: 58, buzzSeed: 43 }
};

/** Symbols the terminal has full data for, in insertion order. */
export const COVERED = Object.keys(DB);

export function isCovered(symbol: string): boolean {
	return symbol in DB;
}

export function getQuote(symbol: string): Quote | undefined {
	return DB[symbol];
}

/** Top and bottom movers across the covered universe, steepest first. */
export function movers(count = 5): { gainers: Quote[]; losers: Quote[] } {
	const sorted = Object.values(DB).toSorted((a, b) => b.pct - a.pct);
	return {
		gainers: sorted.slice(0, count),
		losers: sorted.slice(-count).reverse()
	};
}
