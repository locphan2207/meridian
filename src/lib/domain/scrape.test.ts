import { describe, expect, it } from 'vitest';
import targetsFile from '../../../scrape/targets.json';
import {
	expandTemplate,
	extractJsonFields,
	fitsAPart,
	isChallenge,
	listingSymbols,
	newYorkClock,
	PartPacker,
	parseTarget,
	parseTargets,
	runDate,
	runDue,
	SCRAPE_USER_AGENT,
	spellSymbol,
	type ScrapeResult,
	type TemplateTarget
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

describe('template targets', () => {
	const tpl = {
		id: 'finviz-short',
		urlTemplate: 'https://finviz.com/stock?t={symbol}',
		symbols: 'listings',
		classSeparator: '-',
		fields: { shortFloat: { label: 'Short Float' } }
	};
	const reason = (raw: unknown) => {
		const p = parseTargets([raw]);
		return p.ok ? 'ok' : p.reason;
	};

	it('accepts listings and an explicit list', () => {
		expect(reason(tpl)).toBe('ok');
		expect(reason({ ...tpl, symbols: ['RIVN', 'BRK-B', 'BRK.A', 'BRK/B'] })).toBe('ok');
	});
	it('defaults the separator to Nasdaq’s slash', () => {
		const { classSeparator: _, ...rest } = tpl;
		const p = parseTargets([rest]);
		expect(p.ok && (p.value[0] as TemplateTarget).classSeparator).toBe('/');
	});
	it('needs {symbol} exactly once', () => {
		expect(reason({ ...tpl, urlTemplate: 'https://finviz.com/stock' })).toMatch(/exactly once/);
		expect(reason({ ...tpl, urlTemplate: 'https://x.com/{symbol}/{symbol}' })).toMatch(/exactly once/);
		expect(reason({ ...tpl, urlTemplate: 'https://x.com/{sym}?t={symbol}' })).toMatch(/no braces/);
	});
	it('checks the template as a URL', () => {
		expect(reason({ ...tpl, urlTemplate: 'http://finviz.com:8080/stock?t={symbol}' })).toMatch(/port/);
		expect(reason({ ...tpl, urlTemplate: 'ftp://x/{symbol}' })).toMatch(/http/);
	});
	it('rejects url and urlTemplate together, or neither', () => {
		expect(reason({ ...tpl, url: 'https://example.com/' })).toMatch(/exactly one of url and urlTemplate/);
		expect(reason({ id: 'x', fields: tpl.fields })).toMatch(/exactly one of url and urlTemplate/);
	});
	it('rejects bad symbol sets', () => {
		expect(reason({ ...tpl, symbols: 'all' })).toMatch(/listings/);
		expect(reason({ ...tpl, symbols: [] })).toMatch(/empty/);
		expect(reason({ ...tpl, symbols: ['aapl'] })).toMatch(/not a ticker/);
		expect(reason({ ...tpl, symbols: ['AAPL', 'AAPL'] })).toMatch(/repeats/);
		expect(reason({ ...tpl, classSeparator: '_' })).toMatch(/classSeparator/);
	});
	it('rejects template keys on a page target', () =>
		expect(reason({ id: 'x', url: 'https://example.com/', symbols: 'listings', fields: tpl.fields })).toMatch(/unknown key "symbols"/));

	it('spells and encodes the symbol', () => {
		const t = parseTargets([tpl]);
		const target = (t.ok && t.value[0]) as TemplateTarget;
		expect(expandTemplate(target, 'BRK/B')).toBe('https://finviz.com/stock?t=BRK-B');
		expect(expandTemplate(target, 'RIVN')).toBe('https://finviz.com/stock?t=RIVN');
		expect(spellSymbol('BRK-B', '/')).toBe('BRK/B');
		expect(spellSymbol('brk.b', '-')).toBe('BRK-B');
	});
	it('keeps a roster’s tickers, once each, in order', () =>
		expect(listingSymbols(['AAPL', 'BRK/B', 'aapl', 'BAD SYMBOL', ''])).toEqual(['AAPL', 'BRK/B']));
});

describe('label fields', () => {
	const reason = (fields: unknown, format?: string) => {
		const p = parseTargets([{ id: 'x', url: 'https://example.com/', fields, ...(format ? { format } : {}) }]);
		return p.ok ? 'ok' : p.reason;
	};
	it('takes a label alone', () => expect(reason({ f: { label: 'Short Float' } })).toBe('ok'));
	it('needs exactly one of selector and label', () => {
		expect(reason({ f: { label: 'a', selector: 'b' } })).toMatch(/exactly one/);
		expect(reason({ f: {} })).toMatch(/exactly one/);
	});
	it('takes no attr or all with a label', () => {
		expect(reason({ f: { label: 'a', attr: 'href' } })).toMatch(/no attr or all/);
		expect(reason({ f: { label: 'a', all: true } })).toMatch(/no attr or all/);
	});
	it('is html only', () => expect(reason({ f: { label: 'a' } }, 'json')).toMatch(/html only/));
});

describe('PartPacker', () => {
	const result = (n: number, size = 100): ScrapeResult => ({
		id: 't',
		symbol: `S${n}`,
		url: 'https://x/',
		fetchedAt: '2026-11-06T11:20:00.000Z',
		fields: { v: 'x'.repeat(size) }
	});

	it('hands out a part when the next result would not fit, and the rest on flush', () => {
		const packer = new PartPacker('t', '2026-11-06', '2026-11-06T11:20:00.000Z', 1_000);
		const parts = [];
		for (let i = 0; i < 10; i++) {
			const full = packer.add(result(i));
			if (full) parts.push(full);
		}
		const last = packer.flush();
		if (last) parts.push(last);
		expect(parts.map((p) => p.part)).toEqual([0, 1, 2, 3, 4].slice(0, parts.length));
		expect(parts.flatMap((p) => p.results).map((r) => r.symbol)).toEqual(
			Array.from({ length: 10 }, (_, i) => `S${i}`)
		);
		for (const p of parts) expect(new TextEncoder().encode(JSON.stringify(p.results)).byteLength).toBeLessThanOrEqual(1_000);
		expect(parts.every((p) => p.runDate === '2026-11-06' && p.startedAt === '2026-11-06T11:20:00.000Z')).toBe(true);
		expect(packer.parts).toBe(parts.length);
	});
	it('flushes nothing when empty', () => expect(new PartPacker('t', 'd', 's').flush()).toBeUndefined());
	it('sizes a finviz run at two parts', () => {
		const packer = new PartPacker('t', 'd', 's');
		let parts = 0;
		const finviz = (i: number): ScrapeResult => ({
			id: 'finviz-short',
			symbol: `SYM${i}`,
			url: `https://finviz.com/stock?t=SYM${i}`,
			finalUrl: `https://finviz.com/stock?t=SYM${i}`,
			status: 200,
			fetchedAt: '2026-11-06T11:20:00.000Z',
			fields: { shortFloat: '17.26%', shortRatio: '6.53', shortInterest: '164.10M', sharesFloat: '950.54M', sharesOutstanding: '1.46B' }
		});
		for (let i = 0; i < 5300; i++) if (packer.add(finviz(i))) parts++;
		if (packer.flush()) parts++;
		expect(parts).toBe(2);
	});
	it('says when one result cannot fit', () => expect(fitsAPart(result(0, 2_000), 1_000)).toBe(false));
});

describe('runDue', () => {
	it('waits for 06:20 New York time', () => {
		// 11:19 UTC is 06:19 EST.
		expect(runDue(new Date('2026-11-09T11:19:00Z'), '2026-11-08')).toBe(false);
		expect(runDue(new Date('2026-11-09T11:20:00Z'), '2026-11-08')).toBe(true);
	});
	it('runs once a New York day', () => {
		expect(runDue(new Date('2026-11-09T15:00:00Z'), '2026-11-09')).toBe(false);
		expect(runDue(new Date('2026-11-09T15:00:00Z'), '2026-11-05')).toBe(true);
	});
	it('catches up when there has never been a run', () => {
		expect(runDue(new Date('2026-11-09T12:00:00Z'), undefined)).toBe(true);
		expect(runDue(new Date('2026-11-09T10:00:00Z'), undefined)).toBe(false);
	});
	it('reads New York’s date, not UTC’s, late in the evening', () => {
		// 03:00 UTC on the 10th is 22:00 on the 9th in New York.
		expect(runDue(new Date('2026-11-10T03:00:00Z'), '2026-11-09')).toBe(false);
	});
	it('keeps 06:20 local across the changeover to standard time (1 Nov 2026)', () => {
		// EDT before: 06:20 is 10:20 UTC on 31 October.
		expect(runDue(new Date('2026-10-31T10:19:00Z'), '2026-10-30')).toBe(false);
		expect(runDue(new Date('2026-10-31T10:20:00Z'), '2026-10-30')).toBe(true);
		// EST on the day itself: 06:20 is 11:20 UTC; 10:20 UTC is 05:20.
		expect(runDue(new Date('2026-11-01T10:20:00Z'), '2026-10-31')).toBe(false);
		expect(runDue(new Date('2026-11-01T11:20:00Z'), '2026-10-31')).toBe(true);
	});
	it('keeps 06:20 local across the changeover to daylight time (8 Mar 2026)', () => {
		expect(runDue(new Date('2026-03-08T10:19:00Z'), '2026-03-07')).toBe(false);
		expect(runDue(new Date('2026-03-08T10:20:00Z'), '2026-03-07')).toBe(true);
		expect(newYorkClock(new Date('2026-03-08T10:20:00Z'))).toEqual({ date: '2026-03-08', minutes: 6 * 60 + 20 });
	});
	it('reads midnight as minute 0', () =>
		expect(newYorkClock(new Date('2026-11-09T05:00:00Z'))).toEqual({ date: '2026-11-09', minutes: 0 }));
});

describe('the run', () => {
	it('is dated in New York', () => {
		// 03:00 UTC on 7 November is still 6 November in New York.
		expect(runDate(new Date('2026-11-07T03:00:00Z'))).toBe('2026-11-06');
		expect(runDate(new Date('2026-11-07T11:20:00Z'))).toBe('2026-11-07');
	});
	it('names itself honestly', () => expect(SCRAPE_USER_AGENT).toBe('MeridianScraper/1.0 (+https://meridianstock.app)'));
});
