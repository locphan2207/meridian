import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BadSelector, extractFields } from './extract';

const html = `<!doctype html><html><head><title>T &amp; Co</title></head><body>
<h1>  Example
  Domain </h1>
<p class="a">one</p><p class="a">two</p><p class="b"></p>
<a href="/x">x</a><a>no href</a><a href="/y">y</a>
<script>var h1 = "<h1>fake</h1>";</script>
</body></html>`;

describe('extractFields', () => {
	it('reads text, first or all, attributes, and absent as null', () => {
		expect(
			extractFields(html, {
				title: { selector: 'title' },
				h1: { selector: 'h1' },
				first: { selector: 'p.a' },
				all: { selector: 'p.a', all: true },
				empty: { selector: 'p.b' },
				hrefs: { selector: 'a', attr: 'href', all: true },
				missing: { selector: 'table' },
				missingAll: { selector: 'table', all: true },
				noAttr: { selector: 'h1', attr: 'data-x' }
			})
		).toEqual({
			title: 'T & Co',
			h1: 'Example Domain',
			first: 'one',
			all: ['one', 'two'],
			empty: '',
			hrefs: ['/x', '/y'],
			missing: null,
			missingAll: null,
			noAttr: null
		});
	});

	it('does not match inside a script', () => expect(extractFields(html, { h: { selector: 'h1', all: true } }).h).toHaveLength(1));

	it('throws BadSelector for a selector it cannot read', () =>
		expect(() => extractFields(html, { bad: { selector: 'p[' } })).toThrow(BadSelector));
});

describe('label fields on finviz’s snapshot table', () => {
	const fixture = readFileSync(new URL('./fixtures/finviz/rivn-snapshot.html', import.meta.url), 'utf8');

	it('reads the cell after each label', () =>
		expect(
			extractFields(fixture, {
				shortFloat: { label: 'Short Float' },
				shortRatio: { label: 'Short Ratio' },
				shortInterest: { label: 'Short Interest' },
				sharesFloat: { label: 'Shs Float' },
				sharesOutstanding: { label: 'Shs Outstand' }
			})
		).toEqual({
			shortFloat: '17.26%',
			shortRatio: '6.53',
			shortInterest: expect.stringMatching(/^\d+(\.\d+)?[MBK]$/),
			sharesFloat: '950.54M',
			sharesOutstanding: '1.46B'
		}));

	it('reads "-" as null, and a missing label as null', () =>
		expect(extractFields(fixture, { dividend: { label: 'Dividend TTM' }, nope: { label: 'No Such Label' } })).toEqual({
			dividend: null,
			nope: null
		}));

	it('matches the whole cell, not a part of it', () =>
		expect(extractFields(fixture, { f: { label: 'Short' } }).f).toBeNull());
});
