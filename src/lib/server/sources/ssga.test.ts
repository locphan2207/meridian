import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { readFirstSheet } from '../xlsx';
import { holdingsDate, parseHoldings, partition, type Holdings } from './ssga';

/**
 * The top of SPY's sheet as `readFirstSheet` returned it on 20 October 2026:
 * the header block, the column row, and a handful of the 505 lines, including
 * the two that are not companies — the cash line and a CUSIP-for-ticker
 * residue.
 */
const SPY_ROWS = [
	['Fund Name:', 'State Street® SPDR® S&P 500® ETF Trust'],
	['Ticker Symbol:', 'SPY'],
	['Holdings:', 'As of 19-Oct-2026'],
	['Name', 'Ticker', 'Identifier', 'SEDOL', 'Weight', 'Sector', 'Shares Held', 'Local Currency'],
	['NVIDIA CORP', 'NVDA', '67066G104', '2379504', 7.927084, '-', 297987618, 'USD'],
	['ALPHABET INC CL A', 'GOOGL', '02079K305', 'BYVY8G0', 3.047316, '-', 72253089, 'USD'],
	['ALPHABET INC CL C', 'GOOG', '02079K107', 'BYY88Y7', 2.439617, '-', 58527919, 'USD'],
	['BERKSHIRE HATHAWAY INC CL B', 'BRK.B', '084670702', '2073390', 1.49573, '-', 22933930, 'USD'],
	['NEWS CORP   CLASS B', 'NWS', '65249B208', 'BBGVT51', 0.006065, '-', 1504314, 'USD'],
	['US DOLLAR', '-', '999USDZ92', '-', 0.290773, '-', 2372893287.04, 'USD'],
	['TPG INC', '2602335D', '436CVR021', '-', 0.000003, '-', 2578626, 'USD'],
	[],
	['State Street Global Advisors (SSGA) is now State Street Investment Management.']
];

const fund = (lines: [string, string, number][]): Holdings => ({
	asOf: '2026-10-19',
	lines: lines.map(([name, ticker, weight]) => ({ name, ticker, weight }))
});

describe('parseHoldings', () => {
	const spy = parseHoldings(SPY_ROWS);

	it('reads the date the holdings are as of', () => {
		expect(spy.asOf).toBe('2026-10-19');
	});

	it('keeps every equity line, share classes as their own lines', () => {
		expect(spy.lines.map((l) => l.ticker)).toEqual(['NVDA', 'GOOGL', 'GOOG', 'BRK.B', 'NWS']);
		expect(spy.lines[1]).toEqual({ name: 'ALPHABET INC CL A', ticker: 'GOOGL', weight: 3.047316 });
	});

	it('collapses the runs of spaces State Street pads some names with', () => {
		expect(spy.lines[4].name).toBe('NEWS CORP CLASS B');
	});

	it('stops at the end of the table rather than reading the disclosures', () => {
		expect(spy.lines).toHaveLength(5);
	});

	it('finds nothing in a sheet with no holdings table', () => {
		expect(parseHoldings([['Fund Name:', 'X'], []]).lines).toEqual([]);
	});
});

describe('holdingsDate', () => {
	it("reads State Street's day-month-year", () => {
		expect(holdingsDate('As of 19-Oct-2026')).toBe('2026-10-19');
		expect(holdingsDate('As of 2-Jan-2027')).toBe('2027-01-02');
	});

	it('answers nothing for a date it cannot read', () => {
		expect(holdingsDate('As of yesterday')).toBeUndefined();
	});
});

describe('partition', () => {
	const spy = parseHoldings(SPY_ROWS);
	const sectors = {
		XLK: fund([
			['NVIDIA CORP', 'NVDA', 14.2],
			// The fund's index future, which SPY does not hold.
			['XAK TECHNOLOGY    DEC26', 'IXTZ6', 0.0008]
		]),
		XLC: fund([
			['ALPHABET INC CL A', 'GOOGL', 11.1],
			['ALPHABET INC CL C', 'GOOG', 8.9],
			['NEWS CORP   CLASS B', 'NWS', 0.04]
		]),
		XLF: fund([['BERKSHIRE HATHAWAY INC CL B', 'BRK.B', 12.6]])
	};

	it("gives each of SPY's lines the GICS sector of the fund that holds it", () => {
		const { members } = partition(spy, sectors);
		expect(members.map((m) => [m.symbol, m.sector])).toEqual([
			['NVDA', 'Information Technology'],
			['GOOGL', 'Communication Services'],
			['GOOG', 'Communication Services'],
			['BRK.B', 'Financials'],
			['NWS', 'Communication Services']
		]);
	});

	it('names the fund that holds each line, so the sector can be quoted', () => {
		const { members } = partition(spy, sectors);
		expect(members.map((m) => [m.symbol, m.fund])).toEqual([
			['NVDA', 'XLK'],
			['GOOGL', 'XLC'],
			['GOOG', 'XLC'],
			['BRK.B', 'XLF'],
			['NWS', 'XLC']
		]);
	});

	it("keeps SPY's weight, which is the index's, not the sector fund's", () => {
		const { members } = partition(spy, sectors);
		expect(members.find((m) => m.symbol === 'BRK.B')?.weight).toBe(1.49573);
	});

	it('leaves out a line no sector fund holds, and says so', () => {
		const { members, unplaced } = partition(spy, { XLK: sectors.XLK });
		expect(members.map((m) => m.symbol)).toEqual(['NVDA']);
		expect(unplaced).toEqual(['GOOGL', 'GOOG', 'BRK.B', 'NWS']);
	});

	it('draws a name two funds claim once, and reports it', () => {
		const { members, contested } = partition(spy, {
			...sectors,
			XLY: fund([['ALPHABET INC CL A', 'GOOGL', 1]])
		});
		expect(members.filter((m) => m.symbol === 'GOOGL')).toHaveLength(1);
		expect(contested).toEqual(['GOOGL']);
	});
});

/* ---- The workbook reader ------------------------------------------------ */

/** A minimal zip, deflated the way Excel writes one. */
function zip(files: Record<string, string>): Buffer {
	const locals: Buffer[] = [];
	const centrals: Buffer[] = [];
	let offset = 0;

	for (const [name, text] of Object.entries(files)) {
		const raw = Buffer.from(text, 'utf8');
		const body = deflateRawSync(raw);
		const nameBuf = Buffer.from(name, 'utf8');

		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(8, 8);
		local.writeUInt32LE(body.length, 18);
		local.writeUInt32LE(raw.length, 22);
		local.writeUInt16LE(nameBuf.length, 26);
		locals.push(local, nameBuf, body);

		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(8, 10);
		central.writeUInt32LE(body.length, 20);
		central.writeUInt32LE(raw.length, 24);
		central.writeUInt16LE(nameBuf.length, 28);
		central.writeUInt32LE(offset, 42);
		centrals.push(central, nameBuf);

		offset += 30 + nameBuf.length + body.length;
	}

	const directory = Buffer.concat(centrals);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(Object.keys(files).length, 8);
	end.writeUInt16LE(Object.keys(files).length, 10);
	end.writeUInt32LE(directory.length, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...locals, directory, end]);
}

describe('readFirstSheet', () => {
	// Shapes copied from SPY's own file: shared strings, one of them rich text
	// split into runs; numbers as `t="n"`; a row with no cells; a gap column.
	const workbook = zip({
		'xl/sharedStrings.xml':
			'<?xml version="1.0"?><sst><si><t>Name</t></si><si><t>Ticker</t></si>' +
			'<si><r><t xml:space="preserve">AT&amp;T </t></r><r><rPr/><t>INC</t></r></si><si><t>T</t></si></sst>',
		'xl/worksheets/sheet1.xml':
			'<?xml version="1.0"?><worksheet><sheetData>' +
			'<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
			'<row r="2"/>' +
			'<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" t="s"><v>3</v></c><c r="D3" t="n"><v>1.2345E2</v></c><c r="E3" s="15"/></row>' +
			'</sheetData></worksheet>'
	});

	it('reads text through the shared strings, and numbers as numbers', () => {
		const rows = readFirstSheet(workbook);
		expect(rows[0]).toEqual(['Name', 'Ticker']);
		expect(rows[2][0]).toBe('AT&T INC');
		expect(rows[2][3]).toBe(123.45);
	});

	it('keeps each cell at its own column and an empty row as empty', () => {
		const rows = readFirstSheet(workbook);
		expect(rows[1]).toEqual([]);
		expect(rows[2][2]).toBeUndefined();
		expect(rows[2]).toHaveLength(4);
	});

	it('throws on a file that is not a zip, rather than reading an empty sheet', () => {
		expect(() => readFirstSheet(Buffer.from('<!DOCTYPE html><html>Moved</html>'))).toThrow('not a zip');
	});

	it('throws on a zip that is not a workbook', () => {
		expect(() => readFirstSheet(zip({ 'readme.txt': 'hello' }))).toThrow('no first sheet');
	});
});
