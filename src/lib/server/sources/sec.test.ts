import { describe, expect, it } from 'vitest';
import { gateFor } from '../http';
import { FALLBACK_USER_AGENT, userAgentFrom } from './sec';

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
