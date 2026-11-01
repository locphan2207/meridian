import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { unzipEntry } from '../zip';
import { parseHouseIndex, ptrItems } from './houseClerk';

/**
 * Four real `<Member>` blocks of the Clerk's 2026 index — a withdrawn filing
 * listed with no date, an electronic PTR, a paper PTR and an at-large member
 * with a suffix — zipped behind a TXT twin, in the order the Clerk's own zip
 * holds its two entries.
 */
const zip = readFileSync(new URL('../fixtures/house/2026FD.zip', import.meta.url));

describe('the House index', () => {
	it("reads the XML entry by name, though the zip's first entry is the TXT twin", () => {
		expect(unzipEntry(zip, '2026FD.txt').toString('utf8')).toMatch(/^Prefix\tLast/);
		expect(unzipEntry(zip, '2026FD.xml').toString('utf8')).toContain('<FinancialDisclosure>');
		expect(() => unzipEntry(zip, '2025FD.xml')).toThrow(/no entry named 2025FD.xml/);
	});

	it('parses each filing, dates as YYYY-MM-DD, and skips a block with no date rather than inventing one', () => {
		const { entries, unreadable } = parseHouseIndex(unzipEntry(zip, '2026FD.xml').toString('utf8'));
		expect(unreadable).toBe(1);
		expect(entries).toEqual([
			{
				prefix: 'Hon.',
				last: 'Taylor',
				first: 'David J.',
				filingType: 'P',
				stateDst: 'OH02',
				year: 2026,
				filed: '2026-10-29',
				docId: '20035727'
			},
			{
				prefix: 'Hon.',
				last: 'Khanna',
				first: 'Rohit',
				filingType: 'P',
				stateDst: 'CA17',
				year: 2026,
				filed: '2026-02-06',
				docId: '8221322'
			},
			{
				prefix: 'Hon.',
				last: 'Begich',
				first: 'Nicholas',
				suffix: 'III',
				filingType: 'P',
				stateDst: 'AK00',
				year: 2026,
				filed: '2026-06-12',
				docId: '20020055'
			}
		]);
	});

	it('decodes entities in a field', () => {
		const xml = `<Member><Last>O&apos;Brien &amp; Co</Last><FilingType>P</FilingType><Year>2026</Year><FilingDate>1/2/2026</FilingDate><DocID>20030000</DocID></Member>`;
		expect(parseHouseIndex(xml).entries[0].last).toBe("O'Brien & Co");
	});
});

describe('a PTR', () => {
	it('refuses a paper filing and an impossible year without a request', async () => {
		await expect(ptrItems(2026, '8221322')).rejects.toMatchObject({ status: 404 });
		await expect(ptrItems(1066, '20035727')).rejects.toMatchObject({ status: 404 });
	});
});
