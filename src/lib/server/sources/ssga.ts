/**
 * State Street — which names are in the S&P 500, how much of it each one is,
 * and which GICS sector it sits in.
 *
 * The market map copies finviz.com/map's default, which is the S&P 500 laid
 * out by GICS sector. Nothing keyless publishes the index itself, but State
 * Street publishes the daily holdings of the funds that track it, as
 * spreadsheets anyone can download:
 *
 * - **SPY** holds the index, so its lines are the membership and its weights
 *   are each line's share of the index — float-adjusted, per share class.
 *   GOOGL and GOOG are separate lines with separate weights, which is what lets
 *   Alphabet be drawn once rather than twice at full company size.
 * - **The eleven Select Sector SPDRs** (XLK … XLB) each hold one GICS sector of
 *   the same index. Measured on 19 October 2026, they partition SPY's 503
 *   equity lines exactly: every one in exactly one fund. So a name's sector is
 *   the fund that holds it — State Street publishes that fact, and under the
 *   rule that the source which publishes a fact is the one read for it, no
 *   other feed's sector is consulted.
 *
 * What is dropped: SPY's cash line (ticker `-`), each sector fund's index
 * future (`IXTZ6` and so on), and anything SPY lists that no sector fund holds
 * — on 19 October, one `2602335D` line weighing 0.000003%, a corporate-action
 * residue rather than a company.
 *
 * Tickers are kept as State Street spells them, `BRK.B`. Nasdaq's batch quote
 * takes `brk/b` and its screener feed writes `BRK/B`; `../tape.ts` translates.
 *
 * The files change once a day, after the close, so they are held for twelve
 * hours and served stale for a week if State Street stops answering — the
 * membership of the index does not go wrong because a download failed. Twelve
 * requests, about 280 KB together, twice a day.
 */

import { cached } from '../cache';
import { upstream, UpstreamError } from '../http';
import { readFirstSheet, type CellValue } from '../xlsx';

const BASE = 'https://www.ssga.com/library-content/products/fund-data/etfs/us';

const TTL_MS = 12 * 60 * 60_000;
const SWR_MS = 7 * 24 * 60 * 60_000;

/** The Select Sector SPDRs, each named for the GICS sector it holds. */
export const SECTOR_FUNDS = {
	XLK: 'Information Technology',
	XLC: 'Communication Services',
	XLY: 'Consumer Discretionary',
	XLP: 'Consumer Staples',
	XLF: 'Financials',
	XLV: 'Health Care',
	XLI: 'Industrials',
	XLE: 'Energy',
	XLU: 'Utilities',
	XLRE: 'Real Estate',
	XLB: 'Materials'
} as const;

export type SectorFund = keyof typeof SECTOR_FUNDS;
export type GicsSector = (typeof SECTOR_FUNDS)[SectorFund];

/** One line of a holdings file. */
export interface Holding {
	name: string;
	ticker: string;
	/** Percent of the fund. */
	weight: number;
}

export interface Holdings {
	/** `YYYY-MM-DD`, from the sheet's own "Holdings: As of 19-Oct-2026". */
	asOf?: string;
	lines: Holding[];
}

/** One member of the index. */
export interface Constituent {
	/** As State Street spells it: `BRK.B`. */
	symbol: string;
	/** State Street's name for the line, upper case: "ALPHABET INC CL A". */
	name: string;
	/** Percent of SPY, which is the index. */
	weight: number;
	sector: GicsSector;
	/** The Select Sector SPDR that holds it — the sector as a fund a quote can be asked for. */
	fund: SectorFund;
}

export interface Membership {
	/** The date SPY's holdings are as of. */
	asOf?: string;
	members: Constituent[];
}

const MONTHS: Record<string, string> = {
	jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
	jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
};

/** `"As of 19-Oct-2026"` -> `"2026-10-19"`. */
export function holdingsDate(text: string): string | undefined {
	const m = /(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(text);
	const month = m && MONTHS[m[2].toLowerCase()];
	return m && month ? `${m[3]}-${month}-${m[1].padStart(2, '0')}` : undefined;
}

/** A listed US equity's ticker: letters, and a share class after a dot. */
const TICKER = /^[A-Z]{1,6}(\.[A-Z])?$/;

/**
 * A holdings sheet as lines.
 *
 * The sheet is a header block ("Fund Name:", "Ticker Symbol:", "Holdings:"),
 * a column header row, the holdings, an empty row, then pages of disclosures.
 * The columns are found by their headings rather than by position, and the
 * table ends at the first row with no name.
 *
 * Lines without a ticker that could be a listed US equity — cash, a CUSIP
 * standing in for a ticker — are dropped here; a future's ticker looks like an
 * equity's and is dropped later, by not being in SPY.
 */
export function parseHoldings(rows: CellValue[][]): Holdings {
	const asOfRow = rows.find((r) => r[0] === 'Holdings:');
	const asOf = typeof asOfRow?.[1] === 'string' ? holdingsDate(asOfRow[1]) : undefined;

	const head = rows.findIndex((r) => r.includes('Ticker') && r.includes('Weight'));
	if (head < 0) return { asOf, lines: [] };
	const col = (label: string) => rows[head].indexOf(label);
	const [nameAt, tickerAt, weightAt] = [col('Name'), col('Ticker'), col('Weight')];

	const lines: Holding[] = [];
	for (const row of rows.slice(head + 1)) {
		const name = row[nameAt];
		if (typeof name !== 'string' || !name.trim()) break;

		const ticker = String(row[tickerAt] ?? '').trim().toUpperCase();
		const weight = row[weightAt];
		if (!TICKER.test(ticker) || typeof weight !== 'number' || weight <= 0) continue;
		lines.push({ name: name.trim().replace(/\s+/g, ' '), ticker, weight });
	}

	return { asOf, lines };
}

/**
 * SPY's lines, each given the sector of the one Select Sector fund holding it.
 *
 * A line no sector fund holds is left out — it has nowhere to be drawn, and on
 * a normal day the only such line is a residue. A line two funds claim would
 * mean the files disagree with each other; the first fund in `SECTOR_FUNDS`
 * order wins rather than drawing the name twice, and `unplaced` and
 * `contested` say how often either happened so the check script can see it.
 */
export function partition(
	spy: Holdings,
	sectors: Partial<Record<SectorFund, Holdings>>
): Membership & { unplaced: string[]; contested: string[] } {
	const fundOf = new Map<string, SectorFund>();
	const contested: string[] = [];
	for (const fund of Object.keys(SECTOR_FUNDS) as SectorFund[]) {
		for (const line of sectors[fund]?.lines ?? []) {
			if (fundOf.has(line.ticker)) contested.push(line.ticker);
			else fundOf.set(line.ticker, fund);
		}
	}

	const members: Constituent[] = [];
	const unplaced: string[] = [];
	for (const line of spy.lines) {
		const fund = fundOf.get(line.ticker);
		if (!fund) {
			unplaced.push(line.ticker);
			continue;
		}
		members.push({ symbol: line.ticker, name: line.name, weight: line.weight, sector: SECTOR_FUNDS[fund], fund });
	}

	return { asOf: spy.asOf, members, unplaced, contested };
}

async function holdings(fund: string): Promise<Holdings> {
	const source = 'ssga/holdings';
	const file = await upstream<Buffer>(
		`${BASE}/holdings-daily-us-en-${fund.toLowerCase()}.xlsx`,
		{ source, accept: 'binary', timeoutMs: 20_000 }
	);

	let parsed: Holdings;
	try {
		parsed = parseHoldings(readFirstSheet(file));
	} catch (e) {
		// A 200 that is not a workbook is an interstitial or a changed format —
		// the feed's fault, reported in terms of what was asked for.
		throw new UpstreamError(source, 502, `State Street's ${fund} holdings are not a readable workbook (${(e as Error).message})`);
	}
	if (!parsed.lines.length) {
		throw new UpstreamError(source, 502, `State Street's ${fund} holdings file lists no holdings`);
	}
	return parsed;
}

/**
 * The S&P 500 as State Street holds it, by GICS sector.
 *
 * All twelve files or none: a membership missing one sector fund would draw
 * the map without that sector, which reads as a market with no energy stocks
 * rather than as a failed download. A failure therefore keeps the last good
 * membership (see `cached`), and with none it throws in State Street's terms.
 */
export async function sp500(): Promise<Membership> {
	return cached('ssga:sp500', { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const funds = Object.keys(SECTOR_FUNDS) as SectorFund[];
		const [spy, ...rest] = await Promise.all([holdings('SPY'), ...funds.map(holdings)]);
		const { asOf, members } = partition(
			spy,
			Object.fromEntries(funds.map((f, i) => [f, rest[i]]))
		);
		return { asOf, members: members.sort((a, b) => b.weight - a.weight) };
	});
}
