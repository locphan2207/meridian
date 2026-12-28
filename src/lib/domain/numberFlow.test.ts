import { describe, expect, it } from 'vitest';
import { NONE } from './format';
import { tokenizeNumber } from './numberFlow';

describe('tokenizeNumber', () => {
	it('treats undefined, empty strings, whitespace, and NONE as absent em dashes', () => {
		for (const input of [undefined, '', '   ', NONE, ` ${NONE} `]) {
			expect(tokenizeNumber(input)).toEqual({
				absent: true,
				text: NONE,
				tokens: []
			});
		}
	});

	it('treats strings with no digits as static non-reel text', () => {
		expect(tokenizeNumber('N/A')).toEqual({
			absent: true,
			text: 'N/A',
			tokens: []
		});
	});

	it('splits standard prices into right-aligned integer and left-aligned fractional place keys', () => {
		const res = tokenizeNumber('345.67');
		expect(res.absent).toBe(false);
		expect(res.text).toBe('345.67');
		expect(res.tokens).toEqual([
			{ kind: 'digit', key: 'int-2', digit: 3, char: '3' },
			{ kind: 'digit', key: 'int-1', digit: 4, char: '4' },
			{ kind: 'digit', key: 'int-0', digit: 5, char: '5' },
			{ kind: 'symbol', key: 'dec', char: '.' },
			{ kind: 'digit', key: 'frac-1', digit: 6, char: '6' },
			{ kind: 'digit', key: 'frac-2', digit: 7, char: '7' }
		]);
	});

	it('anchors thousands separators to their place-value boundary', () => {
		const res = tokenizeNumber('1,234.56');
		expect(res.tokens).toEqual([
			{ kind: 'digit', key: 'int-3', digit: 1, char: '1' },
			{ kind: 'symbol', key: 'sep-3', char: ',' },
			{ kind: 'digit', key: 'int-2', digit: 2, char: '2' },
			{ kind: 'digit', key: 'int-1', digit: 3, char: '3' },
			{ kind: 'digit', key: 'int-0', digit: 4, char: '4' },
			{ kind: 'symbol', key: 'dec', char: '.' },
			{ kind: 'digit', key: 'frac-1', digit: 5, char: '5' },
			{ kind: 'digit', key: 'frac-2', digit: 6, char: '6' }
		]);
	});

	it('keeps shared place keys identical across magnitude transitions (99.95 -> 100.05 and 999.99 -> 1,000.00)', () => {
		const a = tokenizeNumber('99.95').tokens.map((t) => t.key);
		const b = tokenizeNumber('100.05').tokens.map((t) => t.key);
		expect(b.slice(1)).toEqual(a);

		const c = tokenizeNumber('999.99').tokens.map((t) => t.key);
		const d = tokenizeNumber('1,000.00').tokens.map((t) => t.key);
		expect(d.slice(2)).toEqual(c);
	});

	it('handles sub-dollar prices, integers, and multi-comma values', () => {
		expect(tokenizeNumber('0.42').tokens.map((t) => `${t.key}:${t.char}`)).toEqual([
			'int-0:0',
			'dec:.',
			'frac-1:4',
			'frac-2:2'
		]);

		expect(tokenizeNumber('1,000,000').tokens.map((t) => `${t.key}:${t.char}`)).toEqual([
			'int-6:1',
			'sep-6:,',
			'int-5:0',
			'int-4:0',
			'int-3:0',
			'sep-3:,',
			'int-2:0',
			'int-1:0',
			'int-0:0'
		]);

		expect(tokenizeNumber('.42').tokens.map((t) => `${t.key}:${t.char}`)).toEqual([
			'dec:.',
			'frac-1:4',
			'frac-2:2'
		]);
	});

	it('preserves currency, sign prefixes, and percent suffixes without shifting digit place keys', () => {
		const res = tokenizeNumber('−$1,234.50%');
		expect(res.tokens.map((t) => `${t.key}:${t.char}`)).toEqual([
			'pre-0:−',
			'pre-1:$',
			'int-3:1',
			'sep-3:,',
			'int-2:2',
			'int-1:3',
			'int-0:4',
			'dec:.',
			'frac-1:5',
			'frac-2:0',
			'suf-0:%'
		]);
	});

	it('always produces unique keys and reconstructs the exact trimmed input', () => {
		const samples = ['0.01', '65.76', '228.50', '1,234.56', '+12.34%', '−4.28', '$45,678.90'];
		for (const s of samples) {
			const { tokens, text } = tokenizeNumber(s);
			const keys = tokens.map((t) => t.key);
			expect(new Set(keys).size).toBe(keys.length);
			expect(tokens.map((t) => t.char).join('')).toBe(text);
		}
	});
});
