import { describe, expect, it } from 'vitest';
import { isInternalName, isPublicAddress, parseIPv6 } from './address';

describe('isPublicAddress', () => {
	it.each([
		'127.0.0.1',
		'127.255.255.254',
		'10.0.0.1',
		'10.255.255.255',
		'172.16.0.1',
		'172.31.255.255',
		'192.168.1.1',
		'169.254.169.254',
		'169.254.0.1',
		'100.64.0.1',
		'100.127.255.255',
		'0.0.0.0',
		'0.1.2.3',
		'224.0.0.1',
		'255.255.255.255',
		'192.0.2.10',
		'198.18.0.1',
		'::',
		'::1',
		'fc00::1',
		'fd12:3456::1',
		'fe80::1',
		'fe80::1%eth0',
		'ff02::1',
		'::ffff:127.0.0.1',
		'::ffff:169.254.169.254',
		'::ffff:7f00:1',
		'::10.0.0.1',
		'64:ff9b::10.0.0.1',
		'2002:0a00:0001::1',
		'2001:db8::1',
		'[::1]',
		'not an ip',
		'1.2.3',
		'256.1.1.1'
	])('refuses %s', (ip) => expect(isPublicAddress(ip)).toBe(false));

	it.each(['93.184.215.14', '8.8.8.8', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1', '169.253.1.1', '2606:4700::6810:84e5', '2a00:1450:4001::200e', '::ffff:8.8.8.8', '64:ff9b::8.8.8.8'])(
		'allows %s',
		(ip) => expect(isPublicAddress(ip)).toBe(true)
	);
});

describe('parseIPv6', () => {
	it('expands ::', () => expect(parseIPv6('2001:db8::1')).toEqual([0x2001, 0xdb8, 0, 0, 0, 0, 0, 1]));
	it('reads a trailing dotted quad', () => expect(parseIPv6('::ffff:1.2.3.4')).toEqual([0, 0, 0, 0, 0, 0xffff, 0x102, 0x304]));
	it('rejects two ::', () => expect(parseIPv6('1::2::3')).toBeUndefined());
	it('rejects nine groups', () => expect(parseIPv6('1:2:3:4:5:6:7:8:9')).toBeUndefined());
});

describe('isInternalName', () => {
	it.each(['localhost', 'LOCALHOST.', 'foo.localhost', 'metadata.google.internal', 'metadata', 'printer.local', 'x.internal', ''])(
		'refuses %s',
		(n) => expect(isInternalName(n)).toBe(true)
	);
	it.each(['example.com', 'localhost.example.com', 'internal.example.com'])('allows %s', (n) =>
		expect(isInternalName(n)).toBe(false)
	);
});
