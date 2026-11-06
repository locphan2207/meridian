import { describe, expect, it } from 'vitest';
import targetsFile from '../../../scrape/targets.json';
import {
	extractJsonFields,
	isChallenge,
	parseTarget,
	parseTargets,
	perTargetBudget,
	runDate,
	runExpiry,
	SCRAPE_USER_AGENT
} from './scrape';

const good = { id: 'example', url: 'https://example.com/', fields: { title: { selector: 'h1' } } };

describe('scrape/targets.json', () => {
	it('is valid', () => {
		const parsed = parseTargets(targetsFile);
		expect(parsed.ok ? '' : parsed.reason).toBe('');
	});
});

describe('parseTargets', () => {
	const reason = (raw: unknown) => {
		const p = parseTargets(raw);
		return p.ok ? 'ok' : p.reason;
	};

	it('accepts a well-formed list', () => expect(reason([good, { ...good, id: 'second-one' }])).toBe('ok'));
	it('rejects a non-array', () => expect(reason({})).toMatch(/array/));
	it('rejects a repeated id', () => expect(reason([good, good])).toMatch(/used twice/));
	it('rejects a bad slug', () => expect(reason([{ ...good, id: 'Bad_Id' }])).toMatch(/slug/));
	it('rejects an unknown key rather than ignoring it', () => expect(reason([{ ...good, extra: 1 }])).toMatch(/unknown key/));
	it('rejects a non-http scheme', () => expect(reason([{ ...good, url: 'file:///etc/passwd' }])).toMatch(/http/));
	it('rejects a non-default port', () => expect(reason([{ ...good, url: 'http://example.com:8080/' }])).toMatch(/port/));
	it('rejects credentials', () => expect(reason([{ ...good, url: 'https://a:b@example.com/' }])).toMatch(/credentials/));
	it('rejects empty fields', () => expect(reason([{ ...good, fields: {} }])).toMatch(/empty/));
	it('rejects a bad field', () =>
		expect(reason([{ ...good, fields: { t: { selector: 'h1', all: 'yes' } } }])).toMatch(/all must be a boolean/));
	it('rejects an unknown format', () => expect(reason([{ ...good, format: 'xml' }])).toMatch(/format/));
	it('rejects attr on json', () =>
		expect(reason([{ ...good, format: 'json', fields: { t: { selector: 'a', attr: 'href' } } }])).toMatch(/html only/));
	it('rejects a CSS selector on json', () =>
		expect(reason([{ ...good, format: 'json', fields: { t: { selector: 'div > a' } } }])).toMatch(/dotted path/));
	it('names the entry that failed', () => expect(reason([good, { id: 'x' }])).toMatch(/^target 1:/));
});

describe('parseTarget', () => {
	it('resolves a relative redirect against its base', () => {
		const p = parseTarget('/next', new URL('https://example.com/a/b'));
		expect(p.ok && p.value.href).toBe('https://example.com/next');
	});
	it('drops the fragment', () => {
		const p = parseTarget('https://example.com/#x');
		expect(p.ok && p.value.href).toBe('https://example.com/');
	});
	it('accepts the default port written out', () => expect(parseTarget('https://example.com:443/').ok).toBe(true));
});

describe('isChallenge', () => {
	it.each([
		'<html><head><title>Just a moment...</title></head>',
		'<title>Just a moment…</title>',
		'<script>window._cf_chl_opt={}</script>',
		'<title>Attention Required! | Cloudflare</title>',
		'<HTML><HEAD><TITLE>Access Denied</TITLE></HEAD><BODY>You don\'t have permission to access "x" on this server.',
		'<form><div class="g-recaptcha" data-sitekey="x"></div></form>',
		'<script src="https://www.google.com/recaptcha/api.js"></script>',
		'<title>Verify you are human</title>'
	])('sees a challenge in %s', (body) => expect(isChallenge('text/html', body)).toBe(true));

	it('passes an ordinary page', () =>
		expect(isChallenge('text/html', '<title>Example Domain</title><h1>Example Domain</h1>')).toBe(false));
	it('passes JSON whatever it says', () => expect(isChallenge('application/json', '{"title":"Just a moment"}')).toBe(false));
	it('reads only the head of the body', () =>
		expect(isChallenge('text/html', 'x'.repeat(20_000) + '<div class="g-recaptcha"></div>')).toBe(false));
});

describe('extractJsonFields', () => {
	const body = { data: { price: 12.5, name: 'Acme', none: null, rows: [{ v: 1 }, { v: 2 }], tags: ['a', 'b'] } };
	it('reads paths, absent as null', () =>
		expect(
			extractJsonFields(body, {
				price: { selector: 'data.price' },
				name: { selector: 'data.name' },
				first: { selector: 'data.rows.0.v' },
				none: { selector: 'data.none' },
				missing: { selector: 'data.nope' },
				tags: { selector: 'data.tags', all: true },
				emptyAll: { selector: 'data.nope', all: true },
				obj: { selector: 'data.rows.1' }
			})
		).toEqual({
			price: '12.5',
			name: 'Acme',
			first: '1',
			none: null,
			missing: null,
			tags: ['a', 'b'],
			emptyAll: null,
			obj: '{"v":2}'
		}));
	it('does not walk the prototype', () => expect(extractJsonFields({}, { p: { selector: 'constructor' } })).toEqual({ p: null }));
});

describe('the run', () => {
	it('is dated in New York', () => {
		// 03:00 UTC on 7 November is still 6 November in New York.
		expect(runDate(new Date('2026-11-07T03:00:00Z'))).toBe('2026-11-06');
		expect(runDate(new Date('2026-11-07T11:20:00Z'))).toBe('2026-11-07');
	});
	it('expires ninety days after its date', () =>
		expect(new Date(runExpiry('2026-11-06')).toISOString()).toBe('2027-02-04T00:00:00.000Z'));
	it('shares the budget', () => expect(perTargetBudget(3)).toBe(300_000));
	it('names itself honestly', () => expect(SCRAPE_USER_AGENT).toBe('MeridianScraper/1.0 (+https://meridianstock.app)'));
});
