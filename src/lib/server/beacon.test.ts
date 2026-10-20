import { describe, expect, it } from 'vitest';
import { beaconTag } from './beacon';

const TOKEN = '0123456789abcdef0123456789abcdef';

describe('beaconTag', () => {
	it('renders nothing when no token is set', () => {
		const warned: string[] = [];
		expect(beaconTag(undefined, (m) => warned.push(m))).toBe('');
		expect(beaconTag('', (m) => warned.push(m))).toBe('');
		expect(beaconTag('   ', (m) => warned.push(m))).toBe('');
		expect(warned).toEqual([]);
	});

	it('renders the snippet for a well-formed token', () => {
		const tag = beaconTag(` ${TOKEN}\n`, () => {});
		expect(tag).toContain('src="https://static.cloudflareinsights.com/beacon.min.js"');
		expect(tag).toContain(`data-cf-beacon='{"token":"${TOKEN}"}'`);
		expect(tag.startsWith('<script defer')).toBe(true);
	});

	it('rejects a malformed token rather than rendering it', () => {
		const warned: string[] = [];
		const warn = (m: string) => warned.push(m);
		expect(beaconTag(TOKEN.slice(1), warn)).toBe('');
		expect(beaconTag(`${TOKEN}'><script>alert(1)</script>`, warn)).toBe('');
		expect(beaconTag('{"token":"' + TOKEN + '"}', warn)).toBe('');
		expect(warned).toHaveLength(3);
	});
});
