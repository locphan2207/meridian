import { describe, expect, it } from 'vitest';
import { gateFor } from '../http';
import { documentsOf, FALLBACK_USER_AGENT, userAgentFrom } from './sec';

describe('userAgentFrom', () => {
	it('uses SEC_USER_AGENT when it is set, and says nothing', () => {
		const warned: string[] = [];
		expect(userAgentFrom('Meridian ops@example.org', (m) => warned.push(m))).toBe('Meridian ops@example.org');
		expect(warned).toEqual([]);
	});

	it('falls back to the site, with no invented address, and warns once per call', () => {
		const warned: string[] = [];
		expect(userAgentFrom('  ', (m) => warned.push(m))).toBe(FALLBACK_USER_AGENT);
		expect(FALLBACK_USER_AGENT).not.toMatch(/@/);
		expect(warned).toHaveLength(1);
		expect(warned[0]).toMatch(/SEC_USER_AGENT is not set/);
	});
});

describe('the SEC gate', () => {
	it('is one gate for both SEC hosts, because the SEC counts them as one agent', () => {
		expect(gateFor('https://www.sec.gov/files/company_tickers.json')).toBe(
			gateFor('https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json')
		);
		expect(gateFor('https://data.sec.gov/x')).not.toBe(gateFor('https://api.nasdaq.com/x'));
	});

	it('refuses on 403 and 429, the SEC’s two refusals', () => {
		const gate = gateFor('https://data.sec.gov/x');
		expect(gate.refuses(403)).toBe(true);
		expect(gate.refuses(429)).toBe(true);
		expect(gate.refuses(404)).toBe(false);
	});
});

describe('documentsOf', () => {
	const item = (name: string, size = '') => ({ 'last-modified': '2026-10-21 20:00:08', name, type: 'text.gif', size });

	it('finds the extracted instance and the label linkbase, with their listed sizes', () => {
		const index = {
			directory: {
				item: [
					item('0001628280-26-066773-index.html'),
					item('FilingSummary.xml', '38805'),
					item('meta-20260930.htm', '1826050'),
					item('meta-20260930.xsd', '51623'),
					item('meta-20260930_cal.xml', '77621'),
					item('meta-20260930_htm.xml', '1151494'),
					item('meta-20260930_lab.xml', '668003'),
					item('meta-20260930_pre.xml', '459655'),
					item('MetaLinks.json', '1022198')
				]
			}
		};
		expect(documentsOf(index)).toEqual({
			instance: { name: 'meta-20260930_htm.xml', size: 1_151_494 },
			labels: { name: 'meta-20260930_lab.xml', size: 668_003 }
		});
	});

	it('takes the schema for labels where the filing agent embeds the linkbases in it (MSFT, BRK)', () => {
		const index = { directory: { item: [item('msft-20260630.xsd', '2170276'), item('msft-20260630_htm.xml', '10948157'), item('FilingSummary.xml', '68644')] } };
		expect(documentsOf(index).labels).toEqual({ name: 'msft-20260630.xsd', size: 2_170_276 });
	});

	it('reads a pre-inline instance, and an unlisted size as unknown rather than zero', () => {
		expect(documentsOf({ directory: { item: [item('abc-20181231.xml'), item('abc-20181231_lab.xml')] } })).toEqual({
			instance: { name: 'abc-20181231.xml' },
			labels: { name: 'abc-20181231_lab.xml' }
		});
	});

	it('a folder with no XBRL has neither', () => {
		expect(documentsOf({ directory: { item: [item('form10q.htm', '2000')] } })).toEqual({});
		expect(documentsOf(null)).toEqual({});
	});
});
