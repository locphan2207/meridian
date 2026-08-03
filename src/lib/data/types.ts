/** A fully modelled symbol — the 12 names the terminal has complete data for. */
export interface Quote {
	symbol: string;
	name: string;
	sector: string;
	/** Last price. */
	px: number;
	/** Daily change, in percent. */
	pct: number;
	mcap: string;
	pe: number;
	/** Forward P/E. */
	fpe: number;
	eps: number;
	div: string;
	beta: number;
	/** 52-week low / high. */
	lo: number;
	hi: number;
	avgVol: string;
	earn: string;
	/** Analyst rating counts. */
	buy: number;
	hold: number;
	sell: number;
	/** 12-month price target low / average / high. */
	ptLo: number;
	ptAvg: number;
	ptHi: number;
	/** Fear & greed score, 0–100. */
	fg: number;
	/** Retail crowd bullishness, percent. */
	bull: number;
	/** Put/call ratio. */
	pcr: number;
	/** Short interest. */
	si: string;
	/** At-the-money implied volatility, as a fraction. */
	iv0: number;
	/** IV rank, percent. */
	ivr: number;
	buzzSeed: number;
}

export type Direction = 'up' | 'down';

export interface NewsItem {
	tag: string;
	/** Publication. */
	src: string;
	/** Relative age, e.g. "1h 12m". */
	time: string;
	/** Price move since the item landed, in percent. */
	move: number;
	/** Volume versus average, e.g. "1.8×". */
	rvol: string;
	senti: 'Bullish' | 'Bearish' | 'Neutral' | string;
	title: string;
	snippet: string;
	/** Full article text; paragraphs separated by \n\n. */
	body: string;
}
