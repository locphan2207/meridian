import { describe, expect, it } from 'vitest';
import { cookieHeader, efdDate, isAkamai, mergeCookies, parseCsrfToken, scrub, snippetOf } from './senateProbe';

describe('senate probe helpers', () => {
	it('reads the token whichever way round the attributes are', () => {
		const a = `<form><input type="hidden" name="csrfmiddlewaretoken" value="abc123"></form>`;
		const b = `<form><input value='xyz789' name='csrfmiddlewaretoken' type=hidden></form>`;
		expect(parseCsrfToken(a)).toBe('abc123');
		expect(parseCsrfToken(b)).toBe('xyz789');
		expect(parseCsrfToken('<input name="other" value="n">')).toBeUndefined();
	});

	it('keeps the latest cookie of each name', () => {
		const jar = new Map<string, string>();
		mergeCookies(jar, ['csrftoken=a; Path=/; Secure', 'sessionid=s; HttpOnly']);
		mergeCookies(jar, ['csrftoken=b; Path=/']);
		expect(cookieHeader(jar)).toBe('csrftoken=b; sessionid=s');
	});

	it('formats dates, snippets, scrubs and spots Akamai', () => {
		expect(efdDate(new Date('2026-11-04T12:00:00Z'))).toBe('11/04/2026');
		expect(snippetOf('a \n\n  b')).toBe('a b');
		expect(scrub('x tok y', ['tok'])).toBe('x [redacted] y');
		expect(isAkamai('text/html', '<HTML><H1>Access Denied</H1>Reference&#32;&#35;18&#46;1')).toBe(true);
		expect(isAkamai('application/json', '{"a":1}')).toBe(false);
	});
});
