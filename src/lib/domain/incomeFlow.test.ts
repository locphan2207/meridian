import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ApiIncomeLines, ApiIncomeStatement } from '$lib/data/api';
import {
	buildGraph,
	changeText,
	layout,
	shareText,
	TOLERANCE,
	valueText,
	wrap,
	type FlowGraph,
	type LabelLine,
	type PlacedNode
} from './incomeFlow';
import { SAMPLE_INCOME } from '$lib/data/samples';
import { segmentsOf } from './incomeSegments';
import { incomeStatementOf, type CompanyFacts } from './incomeStatement';

const NOW = Date.parse('2026-10-28T12:00:00Z');
const real = (symbol: string): ApiIncomeStatement => {
	const doc: CompanyFacts = JSON.parse(
		readFileSync(new URL(`./fixtures/companyfacts/${symbol}.json`, import.meta.url), 'utf8')
	);
	return incomeStatementOf(symbol, doc, NOW).statement!;
};
/** The year-ago quarter of a real filer, as a statement of its own. */
const yearAgo = (symbol: string): ApiIncomeStatement => {
	const s = real(symbol);
	return { ...s, ...s.prev!, prev: undefined };
};
const statement = (lines: ApiIncomeLines, prev?: ApiIncomeLines): ApiIncomeStatement => ({
	start: '2026-04-01',
	period: '2026-06-30',
	lines,
	derived: [],
	form: '10-Q',
	filed: '2026-07-30',
	accession: 'x',
	...(prev ? { prev: { start: '2025-04-01', period: '2025-06-30', lines: prev, derived: [] } } : {})
});

const graph = (s: ApiIncomeStatement): FlowGraph => {
	const f = buildGraph(s);
	if (!f.graph) throw new Error(`refused: ${f.refused}`);
	return f.graph;
};
const ids = (g: FlowGraph) => g.nodes.map((n) => n.id);
const node = (g: FlowGraph, id: string) => g.nodes.find((n) => n.id === id)!;
const edge = (g: FlowGraph, from: string, to: string) => g.links.find((l) => l.from === from && l.to === to)?.value;

/**
 * Every figure balances, counting what a loss matches: a node's ribbons in,
 * plus what is matched on that side, equal its figure, and so do its ribbons
 * out. A root has no in side and the bottom line no out side.
 */
const unbalanced = (g: FlowGraph) => {
	const rev = g.nodes.find((n) => n.id === 'revenue')!.value;
	const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
	const bad: string[] = [];
	for (const n of g.nodes) {
		const pairs = g.nodes.filter((m) => m.matched?.loss === n.id);
		const into =
			sum(g.links.filter((l) => l.to === n.id).map((l) => l.value)) +
			(n.role === 'cost' ? (n.matched?.value ?? 0) : 0) +
			sum(pairs.filter((m) => m.role === 'cost').map((m) => m.matched!.value));
		const out =
			sum(g.links.filter((l) => l.from === n.id).map((l) => l.value)) +
			(n.role === 'source' ? (n.matched?.value ?? 0) : 0) +
			sum(pairs.filter((m) => m.role === 'source').map((m) => m.matched!.value));
		for (const side of [into, out]) if (side > 0 && Math.abs(side - n.value) > TOLERANCE * rev) bad.push(`${n.id}: ${side} ≠ ${n.value}`);
		if (into === 0 && out === 0 && n.value > 0) bad.push(`${n.id}: nothing reaches or leaves it`);
	}
	return bad;
};

describe('buildGraph — the shape follows the filing', () => {
	it('META: gross profit derived and marked, S&M and G&A split, no pre-tax column for $13M', () => {
		const g = graph(real('META'));
		expect(g.shape).toBe('standard');
		expect(ids(g)).toEqual(['revenue', 'cogs', 'gross', 'opex', 'operating', 'rnd', 'sm', 'ga', 'net', 'tax']);
		expect(node(g, 'gross').derived).toMatch(/revenue less cost of revenue/i);
		expect(node(g, 'gross').value).toBe(64_601_000_000 - 13_369_000_000);
		// Nothing left unnamed: the three lines are the whole of operating expense.
		expect(ids(g)).not.toContain('otherOpex');
		expect(g.notes.join(' ')).toMatch(/Gross profit\* is revenue less cost of revenue/);
	});

	it('every node carries its share and its Y/Y change', () => {
		const g = graph(real('META'));
		expect(node(g, 'revenue').change).toEqual({ value: 64_601 / 51_242 - 1, unit: 'growth' });
		expect(node(g, 'operating').share).toEqual({ value: 12_988 / 64_601, of: 'margin' });
		expect(node(g, 'operating').change?.unit).toBe('points');
		expect(node(g, 'tax').share?.of).toBe('rate');
		expect(node(g, 'ga').change?.unit).toBe('growth');
	});

	it('NVDA: filed gross profit, SG&A as one node with a note, non-operating income joining pre-tax', () => {
		const g = graph(real('NVDA'));
		expect(node(g, 'gross').derived).toBeUndefined();
		expect(ids(g)).toContain('sga');
		expect(ids(g)).not.toContain('sm');
		expect(g.notes.join(' ')).toMatch(/not split by any estimate/);
		expect(node(g, 'nonop').role).toBe('source');
		expect(edge(g, 'nonop', 'pretax')).toBe(7_773_000_000);
		expect(edge(g, 'pretax', 'net')).toBe(59_688_000_000);
	});

	it('AMZN: what the named lines leave is one unnamed, derived remainder', () => {
		const g = graph(real('AMZN'));
		const other = node(g, 'otherOpex');
		expect(other.value).toBe(104_828_000_000 - 27_461_000_000 - 11_698_000_000 - 2_788_000_000);
		expect(other.derived).toMatch(/own XBRL concepts/);
		expect(other.detail).toBe(true);
	});

	it('JPM: the bank shape — two sources, noninterest expense and the provision, no gross profit', () => {
		const g = graph(real('JPM'));
		expect(g.shape).toBe('bank');
		expect(ids(g)).toEqual(['revenue', 'nii', 'nonii', 'pretax', 'nie', 'provision', 'net', 'tax']);
		expect(edge(g, 'nii', 'revenue')).toBe(25_511_000_000);
		expect(g.notes[0]).toMatch(/A bank/);
	});

	it('RIVN: gross profit pays what it can of opex; the rest is the operating loss, which flows on to net', () => {
		const g = graph(real('RIVN'));
		expect(ids(g)).toEqual(['revenue', 'cogs', 'gross', 'opex', 'operating', 'rnd', 'sga', 'taxBenefit', 'net']);
		expect(edge(g, 'revenue', 'gross')).toBe(179_000_000);
		expect(edge(g, 'gross', 'opex')).toBe(179_000_000);
		// What gross profit did not cover is the loss beside it, not a ribbon into opex.
		expect(node(g, 'opex').matched).toEqual({ value: 836_000_000, loss: 'operating' });
		expect(node(g, 'operating')).toMatchObject({ role: 'loss', label: 'Operating loss', value: 836_000_000 });
		expect(node(g, 'operating').share).toEqual({ value: -836 / 1658, of: 'margin' });
		expect(g.links.some((l) => l.to === 'operating')).toBe(false);
		// The loss carries on: the $1M benefit branches off, the rest is the net loss.
		expect(edge(g, 'operating', 'net')).toBe(833_000_000);
		expect(edge(g, 'operating', 'taxBenefit')).toBe(1_000_000);
		expect(node(g, 'net')).toMatchObject({ role: 'loss', label: 'Net loss', value: 833_000_000 });
		expect(valueText(node(g, 'net'))).toBe('−$833M');
		expect(g.notes.join(' ')).toMatch(/Operating expenses \(\$1\.0B\) exceeded gross profit \(\$179M\), which covers only part of it; the uncovered \$836M, outlined in red, is the operating loss/);
		expect(g.notes.join(' ')).toMatch(/\$833M carries on as the net loss/);
		expect(unbalanced(g)).toEqual([]);
	});

	it('RIVN a year earlier: a gross loss, which every uncovered cost after it adds to, ends on the net loss', () => {
		const g = graph(yearAgo('RIVN'));
		expect(edge(g, 'revenue', 'cogs')).toBe(1_303_000_000);
		expect(node(g, 'cogs').matched).toEqual({ value: 206_000_000, loss: 'gross' });
		expect(node(g, 'gross')).toMatchObject({ role: 'loss', label: 'Gross loss', value: 206_000_000 });
		// Nothing is left to cover operating expenses: wholly matched, and the loss grows by them.
		expect(node(g, 'opex').matched).toEqual({ value: 908_000_000, loss: 'operating' });
		expect(g.links.some((l) => l.to === 'opex')).toBe(false);
		expect(edge(g, 'gross', 'operating')).toBe(206_000_000);
		expect(node(g, 'operating')).toMatchObject({ role: 'loss', label: 'Operating loss', value: 1_114_000_000 });
		// A $2M tax on a loss makes it larger.
		expect(node(g, 'tax').matched).toEqual({ value: 2_000_000, loss: 'net' });
		expect(edge(g, 'operating', 'net')).toBe(1_114_000_000);
		expect(node(g, 'net')).toMatchObject({ role: 'loss', label: 'Net loss', value: 1_117_000_000 });
		expect(ids(g)).not.toContain('opLoss');
		expect(unbalanced(g)).toEqual([]);
	});

	it('an operating profit that non-operating costs overtake: it pays what it can, and a pre-tax loss carries on to net', () => {
		const g = graph(statement({ revenue: 100, costOfRevenue: 40, operatingIncome: 10, nonOperating: -16, pretaxIncome: -6, incomeTax: 1, netIncome: -7 }));
		expect(node(g, 'operating')).toMatchObject({ role: 'kept', value: 10 });
		expect(node(g, 'nonop')).toMatchObject({ role: 'cost', label: 'Non-operating costs', value: 16, matched: { value: 6, loss: 'pretax' } });
		expect(edge(g, 'operating', 'nonop')).toBe(10);
		expect(node(g, 'pretax')).toMatchObject({ role: 'loss', label: 'Pre-tax loss', value: 6 });
		expect(edge(g, 'pretax', 'net')).toBe(6);
		expect(node(g, 'tax').matched).toEqual({ value: 1, loss: 'net' });
		expect(node(g, 'net')).toMatchObject({ role: 'loss', label: 'Net loss', value: 7 });
		expect(unbalanced(g)).toEqual([]);
	});

	it('a tax larger than the profit before it turns the bottom line into a net loss', () => {
		const g = graph(statement({ revenue: 100, operatingIncome: 4, incomeTax: 10, netIncome: -6 }));
		expect(edge(g, 'operating', 'tax')).toBe(4);
		expect(node(g, 'tax').matched).toEqual({ value: 6, loss: 'net' });
		expect(node(g, 'net')).toMatchObject({ role: 'loss', value: 6 });
		expect(unbalanced(g)).toEqual([]);
	});

	it('non-operating income narrows a loss, and branches off it', () => {
		const g = graph(statement({ revenue: 100, operatingIncome: -30, nonOperating: 10, pretaxIncome: -20, incomeTax: 0, netIncome: -20 }));
		expect(edge(g, 'operating', 'pretax')).toBe(20);
		expect(edge(g, 'operating', 'nonop')).toBe(10);
		expect(node(g, 'nonop').role).toBe('source');
		expect(node(g, 'pretax')).toMatchObject({ role: 'loss', value: 20 });
		expect(unbalanced(g)).toEqual([]);
	});

	it('income larger than the loss cancels it, and the rest flows on to a profit', () => {
		const g = graph(statement({ revenue: 100, operatingIncome: -30, nonOperating: 50, pretaxIncome: 20, incomeTax: 4, netIncome: 16 }));
		expect(node(g, 'operating')).toMatchObject({ role: 'loss', value: 30 });
		expect(node(g, 'nonop').matched).toEqual({ value: 30, loss: 'operating' });
		expect(edge(g, 'nonop', 'pretax')).toBe(20);
		expect(node(g, 'net')).toMatchObject({ role: 'kept', value: 16 });
		expect(unbalanced(g)).toEqual([]);
	});

	it('a bank with a pre-tax loss carries it to the net loss', () => {
		const g = graph(statement({ revenue: 100, noninterestExpense: 90, creditProvision: 20, pretaxIncome: -10, incomeTax: -2, netIncome: -8 }));
		expect(g.shape).toBe('bank');
		expect(edge(g, 'revenue', 'nie')).toBe(90);
		expect(edge(g, 'revenue', 'provision')).toBe(10);
		expect(node(g, 'provision').matched).toEqual({ value: 10, loss: 'pretax' });
		expect(edge(g, 'pretax', 'net')).toBe(8);
		expect(node(g, 'net')).toMatchObject({ role: 'loss', value: 8 });
		expect(unbalanced(g)).toEqual([]);
	});

	it('every real filer balances, and every flow ends on its bottom line', () => {
		for (const s of [...['META', 'NVDA', 'AMZN', 'JPM', 'RIVN', 'MSFT'].map(real), yearAgo('RIVN'), yearAgo('META')]) {
			const g = graph(s);
			expect(unbalanced(g), s.period).toEqual([]);
			expect(g.links.some((l) => l.from === 'net'), s.period).toBe(false);
		}
	});

	it('a tax benefit is an inflow into net, not a negative ribbon', () => {
		const g = graph(statement({ revenue: 100, operatingIncome: 20, incomeTax: -5, netIncome: 25 }));
		expect(node(g, 'taxBenefit').role).toBe('source');
		expect(edge(g, 'taxBenefit', 'net')).toBe(5);
		expect(edge(g, 'operating', 'net')).toBe(20);
		expect(g.links.every((l) => l.value > 0)).toBe(true);
	});

	it('no cost of revenue: no gross node, and revenue less operating income is the costs', () => {
		const g = graph(statement({ revenue: 100, operatingIncome: 30, incomeTax: 6, netIncome: 24 }));
		expect(ids(g)).not.toContain('gross');
		expect(node(g, 'opex')).toMatchObject({ value: 70, derived: expect.stringMatching(/Revenue less operating income/) });
	});

	it('non-operating costs are a cost of operating profit', () => {
		const g = graph(statement({ revenue: 100, operatingIncome: 30, nonOperating: -10, pretaxIncome: 20, incomeTax: 4, netIncome: 16 }));
		expect(node(g, 'nonop')).toMatchObject({ label: 'Non-operating costs', role: 'cost', value: 10 });
		expect(edge(g, 'operating', 'pretax')).toBe(20);
	});

	it('an immaterial non-operating line folds into the column rather than drawing one', () => {
		const g = graph(statement({ revenue: 1000, operatingIncome: 300, nonOperating: 2, pretaxIncome: 302, incomeTax: 60, netIncome: 242 }));
		expect(ids(g)).not.toContain('pretax');
	});

	it('never splits SG&A, and draws S&M alone as itself', () => {
		const g = graph(statement({ revenue: 100, costOfRevenue: 40, operatingIncome: 20, sellingAndMarketing: 15, researchAndDevelopment: 10, incomeTax: 4, netIncome: 16 }));
		expect(ids(g)).toEqual(expect.arrayContaining(['rnd', 'sm', 'otherOpex']));
		expect(ids(g)).not.toContain('ga');
	});

	it('drops a breakdown that adds up to more than operating expenses, and says so', () => {
		const g = graph(statement({ revenue: 100, costOfRevenue: 40, operatingIncome: 20, researchAndDevelopment: 30, sellingGeneralAndAdministrative: 25, incomeTax: 4, netIncome: 16 }));
		expect(ids(g)).not.toContain('rnd');
		expect(g.notes.join(' ')).toMatch(/come to more than its operating expenses/);
	});
});

describe('buildGraph — refuses rather than invents', () => {
	const refusal = (lines: ApiIncomeLines) => buildGraph(statement(lines)).refused;

	it('filed gross profit that is not revenue less cost of revenue', () => {
		expect(refusal({ revenue: 100, costOfRevenue: 40, grossProfit: 50, operatingIncome: 10, incomeTax: 2, netIncome: 8 })).toMatch(
			/do not add up: revenue less cost of revenue is \$60/
		);
	});

	it('pre-tax less tax that is not net income — the minority-interest gap', () => {
		expect(refusal({ revenue: 1000, operatingIncome: 300, incomeTax: 60, netIncome: 200 })).toMatch(/minority interests/);
	});

	it('filed operating expenses that disagree with the lines around them', () => {
		expect(refusal({ revenue: 100, costOfRevenue: 40, operatingIncome: 20, operatingExpenses: 30, incomeTax: 4, netIncome: 16 })).toMatch(
			/against filed operating expenses/
		);
	});

	it('no operating-income line outside a bank — the insurer shape', () => {
		expect(refusal({ revenue: 100, pretaxIncome: 20, incomeTax: 4, netIncome: 16 })).toMatch(/insurers, REITs/);
	});

	it('no revenue, or no net income', () => {
		expect(refusal({ operatingIncome: 5, netIncome: 4 })).toMatch(/no revenue line/);
		expect(refusal({ revenue: 100, operatingIncome: 5 })).toMatch(/no net-income line/);
	});

	it('a bank whose costs do not reach its pre-tax line', () => {
		expect(refusal({ revenue: 100, noninterestExpense: 50, creditProvision: 5, pretaxIncome: 20, incomeTax: 4, netIncome: 16 })).toMatch(
			/revenue less noninterest expense and the credit provision is \$45/
		);
	});

	it('within tolerance is not a refusal: AMZN’s $11M equity-method gap still draws', () => {
		expect(buildGraph(real('AMZN')).refused).toBeUndefined();
	});
});

describe('words', () => {
	it('shares and changes, with a real minus', () => {
		expect(shareText({ value: 0.2011, of: 'margin' })).toBe('20% margin');
		expect(shareText({ value: 0.2069, of: 'revenue' })).toBe('21% of revenue');
		expect(shareText({ value: 0.24, of: 'rate' })).toBe('24% tax rate');
		expect(changeText({ value: 0.26, unit: 'growth' })).toBe('+26% Y/Y');
		expect(changeText({ value: -0.2, unit: 'points' })).toBe('−20pp Y/Y');
		expect(changeText({ value: -0.003, unit: 'points' })).toBe('0pp Y/Y');
		expect(changeText({ value: 0.001, unit: 'points' })).toBe('0pp Y/Y');
	});

	it('wraps a name at its spaces', () => {
		expect(wrap('Non-operating income', 11)).toEqual(['Non-operating', 'income']);
		expect(wrap('Cost of revenue', 11)).toEqual(['Cost of', 'revenue']);
		expect(wrap('Tax', 11)).toEqual(['Tax']);
	});
});

describe('layout', () => {
	const cases = [
		...['META', 'NVDA', 'AMZN', 'JPM', 'RIVN', 'MSFT'].map((s) => [s, graph(real(s))] as const),
		['RIVN a year earlier', graph(yearAgo('RIVN'))] as const,
		[
			'a profit turned to a loss below operating',
			graph(statement({ revenue: 100, costOfRevenue: 40, researchAndDevelopment: 20, sellingGeneralAndAdministrative: 30, operatingIncome: 10, nonOperating: -16, pretaxIncome: -6, incomeTax: 1, netIncome: -7 }))
		] as const
	];

	/** Two rectangles overlap. */
	const hit = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
		a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

	it.each(cases)('%s across: bars never overlap, and every ribbon starts and ends on a bar', (_, g) => {
		const l = layout(g, { orientation: 'across', width: 1100 });
		for (const a of l.nodes) for (const b of l.nodes) if (a !== b) expect(hit(a, b)).toBe(false);
		for (const link of l.links) {
			expect(link.d.startsWith('M')).toBe(true);
			expect(l.nodes.find((n) => n.id === link.from)!.depth).toBeLessThan(l.nodes.find((n) => n.id === link.to)!.depth);
		}
		expect(l.nodes.every((n) => n.x >= 0 && n.x + n.w <= 1100)).toBe(true);
	});

	it.each(cases)('%s across: a profit or a loss above the costs in every column', (_, g) => {
		const l = layout(g, { orientation: 'across', width: 1100 });
		for (const kept of l.nodes.filter((n) => n.role === 'kept' || n.role === 'loss'))
			for (const cost of l.nodes.filter((n) => n.role === 'cost' && n.depth === kept.depth)) expect(kept.y).toBeLessThan(cost.y);
	});

	it.each(cases)('%s: the bottom line is the last column, and every ribbon runs left to right', (_, g) => {
		for (const orientation of ['across', 'down'] as const) {
			const l = layout(g, { orientation, width: orientation === 'across' ? 1100 : 358, fold: true });
			const net = l.nodes.find((n) => n.id === 'net')!;
			expect(net.depth).toBe(Math.max(...l.nodes.map((n) => n.depth)));
			const at = (id: string) => l.nodes.find((n) => n.id === id)!.depth;
			for (const link of l.links) expect(at(link.from)).toBeLessThan(at(link.to));
		}
	});

	it.each(cases)('%s: a matched end of a bar sits beside the loss it is, in the same column', (_, g) => {
		const l = layout(g, { orientation: 'across', width: 1100 });
		for (const n of l.nodes.filter((n) => n.matched)) {
			const loss = l.nodes.find((m) => m.id === n.matched!.loss)!;
			expect(loss.depth).toBe(n.depth);
			expect(n.matchedBox!.y).toBe(n.y);
			// No ribbon lands on the matched end.
			const edge = n.role === 'cost' ? n.x : n.x + n.w;
			for (const link of l.links.filter((k) => (n.role === 'cost' ? k.to : k.from) === n.id)) {
				const ys = [...link.d.matchAll(/([\d.]+),([\d.]+)/g)]
					.filter((m) => Math.abs(Number(m[1]) - edge) < 0.1)
					.map((m) => Number(m[2]));
				expect(Math.min(...ys)).toBeGreaterThanOrEqual(n.y + n.matchedBox!.h - 0.1);
			}
		}
	});

	it.each(cases)('%s down at 358px: fits without scrolling, the breakdown folded', (_, g) => {
		const l = layout(g, { orientation: 'down', width: 358, fold: true });
		expect(l.overflow).toBe(false);
		expect(l.width).toBe(358);
		expect(l.nodes.some((n) => n.detail)).toBe(false);
		for (const n of l.nodes) expect(n.x + n.w).toBeLessThanOrEqual(358.5);
		// Down labels are the name and the figure, nothing else.
		expect(l.nodes.every((n) => n.labelBox.lines.every((line) => line.kind !== 'detail'))).toBe(true);
	});

	it.each(cases)('%s across at desk width is not crowded', (_, g) => {
		expect(layout(g, { orientation: 'across', width: 1100 }).crowded).toBe(false);
	});

	it('across too narrow for its labels says so, and the caller lays it out down', () => {
		expect(layout(graph(real('META')), { orientation: 'across', width: 640 }).crowded).toBe(true);
	});

	it('down: when the labels cannot fit, it says so rather than overlapping them', () => {
		const l = layout(graph(real('JPM')), { orientation: 'down', width: 200, fold: true });
		expect(l.overflow).toBe(true);
		expect(l.width).toBeGreaterThan(200);
	});

	describe('down at 390px: labels keep clear of ribbons, bars and each other (#446)', () => {
		// The phone's chart box at 390 and its 13px labels, as IncomeFlow.svelte measures them.
		const W = 334;
		const sc = 13 / 11;
		const type = { lineHeight: Math.round(13 * sc), glyph: { name: 6.3 * sc, value: 7.2 * sc, detail: 5.6 * sc } };
		const glyph: Record<LabelLine['kind'], number> = { ...type.glyph, callout: type.glyph.detail };
		const lh = type.lineHeight;
		type Rect = { x: number; y: number; w: number; h: number };
		const boxOf = (n: PlacedNode): Rect => ({
			x: n.labelBox.x,
			y: n.labelBox.y - lh + 3,
			w: Math.max(...n.labelBox.lines.map((l) => l.text.length * glyph[l.kind])),
			h: n.labelBox.lines.length * lh
		});
		/** Points along both edges of a ribbon's path, its straight runs and its curves. */
		const along = (d: string): [number, number][] => {
			const out: [number, number][] = [];
			let at: [number, number] = [0, 0];
			for (const [, cmd, args] of d.matchAll(/([MLC])([^MLCZ]*)/g)) {
				const ps = [...args.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as [number, number]);
				if (cmd === 'M') at = ps[0];
				else if (cmd === 'L') {
					for (let t = 0; t <= 1; t += 0.05) out.push([at[0] + (ps[0][0] - at[0]) * t, at[1] + (ps[0][1] - at[1]) * t]);
					at = ps[0];
				} else {
					const [b, c, e] = ps;
					for (let t = 0; t <= 1; t += 0.02) {
						const u = 1 - t;
						const f = (i: 0 | 1) => u * u * u * at[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * e[i];
						out.push([f(0), f(1)]);
					}
					at = e;
				}
			}
			return out;
		};
		const gapTo = (r: Rect, [x, y]: [number, number]) =>
			Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));
		const meet = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
		const renamed = (g: FlowGraph, id: string, label: string): FlowGraph => ({
			...g,
			nodes: g.nodes.map((n) => (n.id === id ? { ...n, label } : n))
		});
		const sample = buildGraph(SAMPLE_INCOME.statement!, SAMPLE_INCOME.segments).graph!;
		const phone = [
			['the Plus sample', sample] as const,
			['a long cost name', renamed(sample, 'cogs', 'Cost of goods and services sold')] as const,
			['a very long expense name', renamed(sample, 'opex', 'Selling, general and administrative expenses')] as const,
			...cases
		];

		it.each(phone)('%s: no label comes within 8px of a ribbon, or meets a bar or another label', (_, g) => {
			const l = layout(g, { orientation: 'down', width: W, fold: true, crossLen: 150, ...type });
			const boxes = l.nodes.map((n) => [n.id, boxOf(n)] as const);
			const points = l.links.map((k) => along(k.d));
			for (const [id, box] of boxes) {
				const nearest = Math.min(...points.flat().map((p) => gapTo(box, p)));
				expect(nearest, `${id}'s label against the ribbons`).toBeGreaterThanOrEqual(7.9);
				for (const [other, b] of boxes) if (other !== id) expect(meet(box, b), `${id} and ${other}`).toBe(false);
				for (const n of l.nodes) expect(meet(box, n), `${id}'s label on ${n.id}'s bar`).toBe(false);
			}
		});

		it('a long name takes more lines, never a wider one than its longest word', () => {
			const l = layout(renamed(sample, 'opex', 'Selling, general and administrative expenses'), {
				orientation: 'down',
				width: W,
				fold: true,
				crossLen: 150,
				...type
			});
			const names = l.nodes.find((n) => n.id === 'opex')!.labelBox.lines.filter((x) => x.kind === 'name');
			expect(names.map((x) => x.text)).toEqual(['Selling,', 'general and', 'administrative', 'expenses']);
		});

		it('a ribbon falls straight past its row\'s labels before it turns', () => {
			const l = layout(sample, { orientation: 'down', width: W, fold: true, crossLen: 150, ...type });
			const gross = l.nodes.find((n) => n.id === 'gross')!;
			const ribbon = l.links.find((k) => k.id === 'gross>opex')!;
			// M at the bar's foot, then a straight run down to below the label, then the curve.
			const [, m, line] = ribbon.d.match(/^M([\d.]+,[\d.]+) L([\d.]+,[\d.]+) C/)!;
			const [mx, my] = m.split(',').map(Number);
			const [lx, ly] = line.split(',').map(Number);
			expect(lx).toBe(mx);
			expect(my).toBe(gross.y + gross.h);
			expect(ly).toBeGreaterThanOrEqual(boxOf(gross).y + boxOf(gross).h + 8);
		});
	});

	it('ribbons are keyed by their ends, so a re-layout keeps the same elements', () => {
		const g = graph(real('META'));
		const a = layout(g, { orientation: 'across', width: 1100 }).links.map((l) => l.id);
		const b = layout(g, { orientation: 'down', width: 358, fold: true }).links.map((l) => l.id);
		expect(b.every((id) => a.includes(id))).toBe(true);
		expect(new Set(a).size).toBe(a.length);
	});
});

describe('buildGraph — the segment column', () => {
	const fixture = (symbol: string) =>
		JSON.parse(readFileSync(new URL(`./fixtures/segments/${symbol}.json`, import.meta.url), 'utf8'));
	const withSegments = (symbol: string) => {
		const f = fixture(symbol);
		const s = segmentsOf(f.statement, f.facts).segments!;
		return { statement: f.statement as ApiIncomeStatement, segments: s, g: buildGraph(f.statement, s).graph! };
	};

	it('META: products into their segment, segments into revenue, all sources, all folded on a phone', () => {
		const { g } = withSegments('META');
		const fam = 'seg:meta:FamilyOfAppsMember';
		expect(ids(g).slice(0, 5)).toEqual([
			'revenue',
			fam,
			`${fam}:us-gaap:AdvertisingMember`,
			`${fam}:us-gaap:ServiceOtherMember`,
			'seg:meta:RealityLabsMember'
		]);
		expect(edge(g, fam, 'revenue')).toBe(64_158_000_000);
		expect(edge(g, `${fam}:us-gaap:AdvertisingMember`, fam)).toBe(63_061_000_000);
		expect(edge(g, 'seg:meta:RealityLabsMember', 'revenue')).toBe(443_000_000);
		const segs = g.nodes.filter((n) => n.id.startsWith('seg:'));
		expect(segs.every((n) => n.role === 'source' && n.detail)).toBe(true);
		expect(segs.filter((n) => n.nested).map((n) => n.label)).toEqual(['Advertising', 'Service Other']);
		expect(node(g, fam).change).toEqual({ value: 64_158 / 50_772 - 1, unit: 'growth' });
		expect(node(g, fam).share).toEqual({ value: 64_158 / 64_601, of: 'revenue' });
	});

	it('operating income by segment is a callout on Operating profit, not a ribbon', () => {
		const { g } = withSegments('META');
		expect(node(g, 'operating').callout).toEqual([
			{ label: 'Family of Apps', value: 17_117_000_000, change: { value: 17_117 / 24_967 - 1, unit: 'growth' } },
			{ label: 'Reality Labs', value: -4_129_000_000 }
		]);
		expect(g.links.some((l) => l.to === 'operating' && l.from.startsWith('seg:'))).toBe(false);
	});

	it('NVDA: the segments’ operating income against the company’s is stated', () => {
		expect(withSegments('NVDA').g.notes.join(' ')).toMatch(/sums to \$66\.6B against \$63\.7B/);
	});

	it('the statement’s own nodes are the same with the column as without it', () => {
		const { statement, g } = withSegments('AMZN');
		const plain = graph(statement);
		expect(ids(g).filter((id) => !id.startsWith('seg:'))).toEqual(ids(plain));
		expect(g.links.filter((l) => !l.from.startsWith('seg:'))).toEqual(plain.links);
	});

	it('a bank never has the column', () => {
		const { segments } = withSegments('META');
		expect(ids(buildGraph(real('JPM'), segments).graph!).some((id) => id.startsWith('seg:'))).toBe(false);
	});

	it('fits across at the desk’s width for every filer with a column, the callout under Operating profit', () => {
		for (const symbol of ['META', 'NVDA', 'AMZN', 'AAPL', 'MSFT', 'GOOGL', 'TSLA']) {
			const placed = layout(withSegments(symbol).g, { orientation: 'across', width: 1100 });
			expect(placed.crowded, symbol).toBe(false);
		}
		const placed = layout(withSegments('META').g, { orientation: 'across', width: 1100 });
		const op = placed.nodes.find((n) => n.id === 'operating')!;
		expect(op.labelBox.lines.filter((l) => l.kind === 'callout').map((l) => l.text)).toEqual([
			'Family of Apps $17.1B',
			'Reality Labs −$4.1B'
		]);
		// The segment columns keep to their labels; the statement's columns keep their room.
		const x = (id: string) => placed.nodes.find((n) => n.id === id)!.x;
		expect(x('revenue') - x('seg:meta:FamilyOfAppsMember')).toBeLessThan(x('gross') - x('revenue'));
	});

	it('GOOG: a cost label crowded by its neighbour moves along its bar, and the flow stays across', () => {
		// The record as /api/income/GOOG answered it for the 10-Q of 2026-10-29.
		const r = JSON.parse(readFileSync(new URL('./fixtures/income/GOOG.json', import.meta.url), 'utf8'));
		const g = buildGraph(r.statement, r.segments).graph!;
		const glyph: Record<LabelLine['kind'], number> = { name: 6.3, value: 6, detail: 5.6, callout: 5.6 };
		const boxOf = (n: PlacedNode) => {
			const w = Math.max(...n.labelBox.lines.map((l) => l.text.length * glyph[l.kind]));
			const { x, anchor } = n.labelBox;
			const x0 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
			return { id: n.id, x: x0, y: n.labelBox.y - 10, w, h: n.labelBox.lines.length * 13 };
		};
		type Rect = { x: number; y: number; w: number; h: number };
		const meet = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
		for (const width of [900, 1100]) {
			const placed = layout(g, { orientation: 'across', width });
			expect(placed.crowded, `${width}`).toBe(false);
			const boxes = placed.nodes.map(boxOf);
			for (const a of boxes) {
				expect(boxes.filter((b) => b !== a && meet(a, b)).map((b) => b.id), `${a.id} at ${width}`).toEqual([]);
				expect(placed.nodes.filter((n) => n.id !== a.id && meet(a, n)).map((n) => n.id), `${a.id} at ${width}`).toEqual([]);
			}
			// Cost of revenue's label stays on its own bar.
			const cogs = placed.nodes.find((n) => n.id === 'cogs')!;
			const box = boxOf(cogs);
			expect(box.y).toBeGreaterThanOrEqual(cogs.y);
			expect(box.y + box.h).toBeLessThanOrEqual(cogs.y + cogs.h);
		}
		expect(layout(g, { orientation: 'across', width: 358 }).crowded).toBe(true);
	});

	it('down, the column folds into the list and revenue is the top row', () => {
		const placed = layout(withSegments('META').g, { orientation: 'down', width: 358, fold: true });
		expect(placed.nodes.some((n) => n.id.startsWith('seg:'))).toBe(false);
		expect(placed.nodes.find((n) => n.id === 'revenue')!.depth).toBe(0);
		expect(placed.overflow).toBe(false);
		expect(placed.nodes.find((n) => n.id === 'operating')!.labelBox.lines.some((l) => l.kind === 'callout')).toBe(false);
	});
});
