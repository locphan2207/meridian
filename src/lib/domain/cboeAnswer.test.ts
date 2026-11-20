import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cboeRefusal, cboeShape } from './cboeAnswer';

/** What `cdn-api.cboe.com` answered a cloud container for AAPL, 20 November 2026 (address scrubbed). */
const CLOUDFLARE = readFileSync(new URL('./fixtures/cboe/cloudflare-block.html', import.meta.url), 'utf8');

/** What the object store answers for a key that is not there (`cdn-api.cboe.com/robots.txt`, same day). */
const STORE_MISSING =
	'<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>';

describe('cboeRefusal', () => {
	it("reads Cloudflare's block page as a failure, though it is a 403", () => {
		expect(cboeRefusal(403, CLOUDFLARE)).toBe('failed');
	});

	it("reads the object store's missing-key 403 as no options file", () => {
		expect(cboeRefusal(403, STORE_MISSING)).toBe('none');
		expect(cboeRefusal(403, '<Error><Code>NoSuchKey</Code></Error>')).toBe('none');
	});

	it('reads a 404 as none, whatever its body', () => {
		expect(cboeRefusal(404, '')).toBe('none');
		expect(cboeRefusal(404, undefined)).toBe('none');
	});

	it('reads a 403 with no body, or one never seen, as a failure rather than guessing none', () => {
		expect(cboeRefusal(403, undefined)).toBe('failed');
		expect(cboeRefusal(403, '')).toBe('failed');
		expect(cboeRefusal(403, '<html>Forbidden</html>')).toBe('failed');
	});

	it('reads every other status as a failure, the store error included', () => {
		for (const status of [401, 429, 500, 502, 503]) {
			expect(cboeRefusal(status, STORE_MISSING)).toBe('failed');
		}
	});
});

describe('cboeShape', () => {
	it('knows the shape the feed has always sent', () => {
		expect(cboeShape({ timestamp: 't', data: { current_price: 1 } }, 'quote')).toBe('known');
		expect(cboeShape({ data: { current_price: 1, options: [] } }, 'chain')).toBe('known');
		// No `options` at all is a root with no contracts in it, an answer.
		expect(cboeShape({ data: { current_price: 1 } }, 'chain')).toBe('known');
	});

	it('does not know a body without its data object', () => {
		for (const body of [null, undefined, 'x', [], {}, { data: null }, { data: [] }, { result: {} }]) {
			expect(cboeShape(body, 'quote')).toBe('unrecognised');
			expect(cboeShape(body, 'chain')).toBe('unrecognised');
		}
	});

	it('does not know a chain whose options are not a list', () => {
		expect(cboeShape({ data: { options: {} } }, 'chain')).toBe('unrecognised');
		expect(cboeShape({ data: { options: 'none' } }, 'chain')).toBe('unrecognised');
	});
});
