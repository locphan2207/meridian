import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ApiEarningsPrint, ApiIncomeStatement } from '$lib/data/api';
import {
	cardDate,
	cardFigure,
	cardFlowLayout,
	cardGraph,
	cardName,
	CARD_LINE,
	earningsUrl,
	epsCorner,
	epsFor,
	flowFiled,
	flowSubtitle,
	flowTitle,
	flowUnavailable,
	samePeriod
} from './flowCard';
import { ABSENT_TEXT, buildGraph, valueText, type FlowGraph } from './incomeFlow';
import { segmentsOf } from './incomeSegments';
import { incomeStatementOf, type CompanyFacts } from './incomeStatement';

const NOW = Date.parse('2026-10-28T12:00:00Z');
const real = (symbol: string): ApiIncomeStatement => {
	const doc: CompanyFacts = JSON.parse(
		readFileSync(new URL(`./fixtures/companyfacts/${symbol}.json`, import.meta.url), 'utf8')
	);
	return incomeStatementOf(symbol, doc, NOW).statement!;
};
const graph = (s: ApiIncomeStatement): FlowGraph => {
	const f = buildGraph(s);
	if (!f.graph) throw new Error(`refused: ${f.refused}`);
	return f.graph;
};

const AAPL = {
	start: '2026-06-28',
	period: '2026-09-26',
	lines: {},
	derived: [],
	form: '10-K',
	filed: '2026-11-03',
	accession: 'x'
} as ApiIncomeStatement;
const print = (period: string, epsActual?: number, epsEstimate?: number): ApiEarningsPrint => ({
	period,
	reported: '2026-10-30',
	epsActual,
	epsEstimate
});

describe('samePeriod — the surprise table’s month against the filing’s last day', () => {
	it('the same month is the same quarter', () => {
		expect(samePeriod('2026-09-26', 'Sep 2026')).toBe(true);
		expect(samePeriod('2026-06-30', 'Jun 2026')).toBe(true);
	});

	it('a 52/53-week quarter that ends on the next month’s first days is still that quarter', () => {
		expect(samePeriod('2027-01-01', 'Dec 2026')).toBe(true);
		expect(samePeriod('2026-10-03', 'Sep 2026')).toBe(true);
	});

	it('the quarter before or after is not', () => {
		expect(samePeriod('2026-06-27', 'Sep 2026')).toBe(false);
		expect(samePeriod('2026-09-26', 'Dec 2026')).toBe(false);
		expect(samePeriod('2025-09-27', 'Sep 2026')).toBe(false);
	});

	it('words it cannot read match nothing', () => {
		expect(samePeriod('2026-09-26', 'Q3 2026')).toBe(false);
		expect(samePeriod('', 'Sep 2026')).toBe(false);
	});
});

describe('epsFor — the same fiscal quarter, or none', () => {
	it('the latest print, when it is the statement’s quarter, with its verdict', () => {
		expect(epsFor(AAPL, [print('Sep 2026', 2.05, 1.98), print('Jun 2026', 1.6, 1.5)])).toEqual({
			actual: 2.05,
			estimate: 1.98,
			verdict: 'BEAT'
		});
	});

	it('a latest print the filing does not cover yet leaves EPS out, rather than mixing quarters', () => {
		const statement = { ...AAPL, period: '2026-06-27', filed: '2026-08-01' };
		expect(epsFor(statement, [print('Sep 2026', 2.05, 1.98), print('Jun 2026', 1.6, 1.5)])).toBeUndefined();
	});

	it('no prints, no EPS', () => {
		expect(epsFor(AAPL, [])).toBeUndefined();
		expect(epsFor(AAPL, undefined)).toBeUndefined();
	});

	it('a print with no estimate keeps its EPS and has no verdict', () => {
		expect(epsFor(AAPL, [print('Sep 2026', 2.05)])).toEqual({ actual: 2.05, estimate: undefined, verdict: 'ABSENT' });
	});
});

describe('words', () => {
	it('the header and the footer, in the board’s words', () => {
		expect(flowTitle('Apple')).toBe('How Apple made its money');
		expect(flowSubtitle('aapl', AAPL)).toBe('AAPL · quarter to Sep 26 2026 · as filed');
		expect(flowFiled(AAPL)).toBe('10-K filed Nov 3 2026 · SEC');
		expect(cardDate('2026-11-03')).toBe('Nov 3 2026');
		expect(cardDate('2026-09-26')).toBe('Sep 26 2026');
	});

	it('the link opens the Earnings tab', () => {
		expect(earningsUrl('brk.b')).toBe('https://meridianstock.app/terminal/BRK.B/earnings');
	});
});

describe('epsCorner — the print against its estimate, or no corner', () => {
	it('a beat: the figure, the verdict in lower case, the estimate', () => {
		expect(epsCorner({ actual: 2.05, estimate: 1.98, verdict: 'BEAT' })).toEqual({
			label: 'EPS vs estimate',
			actual: '2.05',
			verdict: { lean: 'up', word: 'beat' },
			estimate: '1.98'
		});
		expect(epsCorner({ actual: -0.7, estimate: -0.62, verdict: 'MISS' })?.verdict).toEqual({ lean: 'down', word: 'miss' });
	});

	it('no estimate: the figure alone, under “EPS” — never a zero estimate', () => {
		expect(epsCorner({ actual: 2.05, verdict: 'ABSENT' })).toEqual({ label: 'EPS', actual: '2.05' });
	});

	it('no reported EPS, or a print that is not the statement’s quarter, is no corner', () => {
		expect(epsCorner({ estimate: 1.98, verdict: 'ABSENT' })).toBeUndefined();
		expect(epsCorner(undefined)).toBeUndefined();
	});
});

describe('flowUnavailable — no flow, no card, and the section’s reason', () => {
	it('a drawn flow has a card', () => {
		expect(flowUnavailable({ pending: false, flow: buildGraph(real('META')) })).toBeUndefined();
	});

	it('a fund, a foreign filer: the section’s own sentence', () => {
		expect(flowUnavailable({ pending: false, absent: 'no-facts' })).toBe(ABSENT_TEXT['no-facts']);
		expect(flowUnavailable({ pending: false, absent: 'no-quarters' })).toBe(ABSENT_TEXT['no-quarters']);
	});

	it('lines that do not add up: the refusal, as the section renders it', () => {
		const flow = { refused: 'Pre-tax less tax is not net income.' };
		expect(flowUnavailable({ pending: false, flow })).toBe('Pre-tax less tax is not net income.');
	});

	it('loading and failure say so', () => {
		expect(flowUnavailable({ pending: true })).toMatch(/loading/);
		expect(flowUnavailable({ pending: false, failure: 'SEC answered 503' })).toMatch(/SEC answered 503/);
	});
});

const withSegments = (symbol: string) => {
	const f = JSON.parse(readFileSync(new URL(`./fixtures/segments/${symbol}.json`, import.meta.url), 'utf8'));
	const segments = segmentsOf(f.statement, f.facts).segments!;
	const flow = buildGraph(f.statement, segments);
	if (!flow.graph) throw new Error(`refused: ${flow.refused}`);
	return flow.graph;
};
const yearAgo = (symbol: string): ApiIncomeStatement => {
	const s = real(symbol);
	return { ...s, lines: s.prev!.lines, prev: undefined };
};
const FIXTURES: [string, () => FlowGraph][] = [
	...['META', 'NVDA', 'AMZN', 'JPM', 'RIVN', 'MSFT'].map((s) => [s, () => graph(real(s))] as [string, () => FlowGraph]),
	...['AAPL', 'META', 'MSFT', 'GOOGL', 'NVDA', 'AMZN', 'NFLX', 'TSLA'].map(
		(s) => [`${s} with segments`, () => withSegments(s)] as [string, () => FlowGraph]
	),
	['RIVN a year earlier', () => graph(yearAgo('RIVN'))]
];
const BOX = { width: 1472, height: 540 };

describe('cardGraph — the tab’s graph, one level coarser', () => {
	it('AAPL: operating expenses are one node, and it is the sum of the tab’s expense nodes', () => {
		const tab = withSegments('AAPL');
		const card = cardGraph(tab);
		const kids = tab.links.filter((l) => l.from === 'opex').map((l) => tab.nodes.find((n) => n.id === l.to)!);
		expect(kids.map((n) => n.label)).toEqual(['R&D', 'Sales & marketing', 'G&A']);
		const opex = card.nodes.find((n) => n.id === 'opex')!;
		expect(opex.value).toBeCloseTo(kids.reduce((a, n) => a + n.value, 0), -6);
		expect(card.nodes.some((n) => kids.includes(n))).toBe(false);
		expect(card.links.some((l) => l.from === 'opex')).toBe(false);
	});

	it('every fixture: the opex node is the tab’s own, equal to its children within the tab’s rounding — no remainder added', () => {
		for (const [name, g] of FIXTURES) {
			const tab = g();
			const opex = tab.nodes.find((n) => n.id === 'opex');
			if (!opex) continue;
			const kids = tab.links.filter((l) => l.from === 'opex');
			const card = cardGraph(tab).nodes.find((n) => n.id === 'opex')!;
			expect(card.value, name).toBe(opex.value);
			if (kids.length) expect(Math.abs(kids.reduce((a, l) => a + l.value, 0) - opex.value), name).toBeLessThanOrEqual(0.005 * opex.value);
		}
	});

	it('nothing is invented: every card node and ribbon is the tab’s, figure for figure', () => {
		for (const [name, g] of FIXTURES) {
			const tab = g();
			const card = cardGraph(tab);
			for (const n of card.nodes) {
				const t = tab.nodes.find((m) => m.id === n.id);
				expect(t, `${name} ${n.id}`).toBeDefined();
				expect({ ...n }, `${name} ${n.id}`).toEqual((({ callout: _c, ...rest }) => rest)(t!));
			}
			for (const l of card.links) expect(tab.links, `${name} ${l.from}>${l.to}`).toContainEqual(l);
			// Only the opex breakdown and nested products go.
			const gone = tab.nodes.filter((n) => !card.nodes.some((m) => m.id === n.id));
			for (const n of gone) expect(n.nested || tab.links.some((l) => l.from === 'opex' && l.to === n.id), `${name} ${n.id}`).toBe(true);
		}
	});

	it('META: the segments stay, the products nested inside them fold in, the callouts go', () => {
		const tab = withSegments('META');
		const card = cardGraph(tab);
		expect(tab.nodes.some((n) => n.nested)).toBe(true);
		expect(card.nodes.some((n) => n.nested)).toBe(false);
		const segs = card.nodes.filter((n) => n.id.startsWith('seg:'));
		expect(segs.length).toBeGreaterThan(1);
		expect(segs.reduce((a, n) => a + n.value, 0)).toBeCloseTo(card.nodes.find((n) => n.id === 'revenue')!.value, -8);
		expect(card.nodes.some((n) => n.callout)).toBe(false);
	});

	it('AAPL: the segments are ordered largest first, as the board draws them', () => {
		const segs = cardGraph(withSegments('AAPL')).nodes.filter((n) => n.id.startsWith('seg:'));
		expect(segs.map((n) => n.value)).toEqual([...segs.map((n) => n.value)].sort((a, b) => b - a));
	});

	it('RIVN: a loss keeps #270’s shape — the red nodes carry on rightward to the net loss', () => {
		for (const s of [real('RIVN'), yearAgo('RIVN')]) {
			const tab = graph(s);
			const card = cardGraph(tab);
			const losses = card.nodes.filter((n) => n.role === 'loss').map((n) => n.id);
			expect(losses).toEqual(tab.nodes.filter((n) => n.role === 'loss').map((n) => n.id));
			expect(losses).toContain('net');
			expect(card.nodes.find((n) => n.id === 'opex')?.matched).toEqual(tab.nodes.find((n) => n.id === 'opex')?.matched);
			const chain = card.links.filter((l) => losses.includes(l.from) && losses.includes(l.to));
			expect(chain.length).toBeGreaterThan(0);
		}
	});
});

describe('cardName and cardFigure — the board’s two lines', () => {
	it('the board’s short names, the tab’s figures, the margin on gross and operating profit only', () => {
		const card = cardGraph(withSegments('AAPL'));
		const node = (id: string) => card.nodes.find((n) => n.id === id)!;
		expect(cardName(node('operating'))).toBe('Operating');
		expect(cardName(node('opex'))).toBe('Expenses');
		expect(cardName(node('gross'))).toBe('Gross profit');
		expect(cardFigure(node('gross'))).toMatch(/^\$[\d.]+B · \d+%$/);
		expect(cardFigure(node('operating'))).toMatch(/ · \d+%$/);
		expect(cardFigure(node('net'))).toBe(valueText(node('net')));
		expect(cardFigure(node('revenue'))).toBe(valueText(node('revenue')));
	});

	it('a loss keeps its sign and takes no margin', () => {
		const card = cardGraph(graph(real('RIVN')));
		const op = card.nodes.find((n) => n.id === 'operating')!;
		expect(cardName(op)).toBe('Operating loss');
		expect(cardFigure(op)).toMatch(/^−\$/);
	});
});

describe('cardFlowLayout — the coarser graph at the card’s size', () => {
	it('fills the box, inside it, with every label at two lines or one — never a smaller type', () => {
		for (const [name, g] of FIXTURES) {
			const l = cardFlowLayout(g(), BOX);
			expect(l.orientation, name).toBe('across');
			expect([l.width, l.height], name).toEqual([BOX.width, BOX.height]);
			const bottom = Math.max(...l.nodes.map((n) => n.y + n.h));
			expect(bottom, name).toBeLessThanOrEqual(BOX.height + 0.5);
			expect(bottom, name).toBeGreaterThan(BOX.height * 0.9);
			for (const n of l.nodes) {
				expect(n.x, `${name} ${n.id}`).toBeGreaterThanOrEqual(0);
				expect(n.x + n.w, `${name} ${n.id}`).toBeLessThanOrEqual(BOX.width + 0.5);
				const top = n.labelBox.y - CARD_LINE / 2 - 10;
				const lines = n.labelBox.lines.length - (n.labelBox.inline ? 1 : 0);
				expect(top, `${name} ${n.id}`).toBeGreaterThanOrEqual(-0.5);
				expect(top + lines * CARD_LINE, `${name} ${n.id}`).toBeLessThanOrEqual(BOX.height + 0.5);
				expect(n.labelBox.lines.filter((x) => x.kind === 'name').length, `${name} ${n.id}`).toBeGreaterThan(0);
				expect(n.labelBox.lines.filter((x) => x.kind === 'value').length, `${name} ${n.id}`).toBeGreaterThan(0);
			}
		}
	});

	it('AAPL, JPM and RIVN are drawn with no label meeting another, or a bar', () => {
		for (const g of [withSegments('AAPL'), graph(real('JPM')), graph(real('RIVN'))])
			expect(cardFlowLayout(g, BOX).crowded).toBe(false);
	});

	it('the columns are evenly spaced, segments left of their bars with the figure on the name’s line, everything else right of its bar', () => {
		const l = cardFlowLayout(withSegments('AAPL'), BOX);
		const xs = [...new Set(l.nodes.map((n) => Math.round(n.x * 10) / 10))].sort((a, b) => a - b);
		expect(xs.length).toBeGreaterThanOrEqual(5);
		const steps = xs.slice(1).map((x, i) => x - xs[i]);
		for (const s of steps) expect(s).toBeCloseTo(steps[0], 0);
		for (const n of l.nodes) {
			if (n.id.startsWith('seg:')) expect(n.labelBox).toMatchObject({ anchor: 'end', inline: true });
			else expect(n.labelBox.anchor).toBe('start');
		}
	});

	it('a bar too short for its label keeps it beside it, spaced from its neighbour rather than shrunk', () => {
		const l = cardFlowLayout(withSegments('AAPL'), BOX);
		const tax = l.nodes.find((n) => n.id === 'tax')!;
		expect(tax.h).toBeLessThan(2 * CARD_LINE);
		expect(tax.labelBox.lines.map((x) => x.kind)).toEqual(['name', 'value']);
		expect(tax.labelBox.x).toBeGreaterThan(tax.x + tax.w);
	});

	it('the ribbons are the tab layout’s, moved along the flow only', () => {
		const tab = cardGraph(withSegments('AAPL'));
		const l = cardFlowLayout(withSegments('AAPL'), BOX);
		expect(l.links.map((x) => x.id).sort()).toEqual(tab.links.map((x) => `${x.from}>${x.to}`).sort());
		for (const link of l.links) expect(link.width).toBeGreaterThan(0);
	});
});
