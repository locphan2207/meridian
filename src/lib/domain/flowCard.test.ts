import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ApiEarningsPrint, ApiIncomeStatement } from '$lib/data/api';
import {
	cardFlowLayout,
	changeWords,
	earningsUrl,
	epsFor,
	flowFigures,
	flowSource,
	flowSubtitle,
	flowTitle,
	flowUnavailable,
	samePeriod
} from './flowCard';
import { ABSENT_TEXT, buildGraph, type FlowGraph } from './incomeFlow';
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

describe('changeWords — the flow’s change in the board’s words', () => {
	it('growth and points, rounded as the flow’s labels round them', () => {
		expect(changeWords({ value: 0.1204, unit: 'growth' })).toBe('+12% year on year');
		expect(changeWords({ value: -0.081, unit: 'growth' })).toBe('−8% year on year');
		expect(changeWords({ value: 0.012, unit: 'points' })).toBe('+1 pt year on year');
		expect(changeWords({ value: -0.008, unit: 'points' })).toBe('−1 pt year on year');
		expect(changeWords({ value: 0.031, unit: 'points' })).toBe('+3 pts year on year');
		expect(changeWords({ value: 0.001, unit: 'points' })).toBe('0 pts year on year');
		expect(changeWords({ value: -0.004, unit: 'points' })).toBe('0 pts year on year');
	});

	it('no change, no words', () => {
		expect(changeWords(undefined)).toBeUndefined();
	});
});

describe('flowFigures — the row, from the flow’s own nodes', () => {
	it('META: revenue, both margins, the bottom line and EPS, each with its change', () => {
		const g = graph(real('META'));
		const f = flowFigures(g, { actual: 7.25, estimate: 6.7, verdict: 'BEAT' });
		expect(f.map((x) => x.label)).toEqual(['Revenue', 'Gross margin', 'Operating margin', 'Net profit', 'EPS']);
		expect(f[0]).toMatchObject({ value: '$64.6B', sub: '+26% year on year' });
		expect(f[1].value).toMatch(/^\d+%$/);
		expect(f[1].sub).toMatch(/pts? year on year$/);
		expect(f[2].value).toBe('20%');
		expect(f[3]).toMatchObject({ tone: 'up' });
		expect(f[3].sub).toMatch(/% margin$/);
		expect(f[4]).toMatchObject({ value: '7.25', sub: 'vs 6.70 est', verdict: { lean: 'up', word: 'Beat' } });
	});

	it('JPM, a bank: no gross or operating line, so those cells are dashes — never a zero', () => {
		const f = flowFigures(graph(real('JPM')));
		expect(f).toHaveLength(4);
		expect(f[1]).toEqual({ label: 'Gross margin', value: '—' });
		expect(f[2]).toEqual({ label: 'Operating margin', value: '—' });
		expect(f[3].label).toBe('Net profit');
	});

	it('RIVN: a loss is the net loss, red, with its sign and a negative margin', () => {
		const f = flowFigures(graph(real('RIVN')));
		expect(f[2].value).toBe('−50%');
		expect(f[3]).toMatchObject({ label: 'Net loss', value: '−$833M', tone: 'down', sub: '−50% margin' });
	});

	it('EPS with no estimate is a dash beside it, and no verdict mark', () => {
		const f = flowFigures(graph(real('META')), { actual: 7.25, verdict: 'ABSENT' });
		expect(f[4]).toEqual({ label: 'EPS', value: '7.25', sub: 'vs — est', verdict: undefined });
	});
});

describe('words', () => {
	it('the header, the subtitle and the foot', () => {
		expect(flowTitle('Apple')).toBe('How Apple made its money');
		expect(flowSubtitle('aapl', AAPL)).toBe('AAPL · quarter ended Sep 26 2026 · as filed, not adjusted');
		expect(flowSource('Apple', AAPL, true)).toBe('Apple’s 10-K, filed Nov 03 2026 · SEC EDGAR · EPS estimate from Nasdaq');
		expect(flowSource('Apple', AAPL, false)).toBe('Apple’s 10-K, filed Nov 03 2026 · SEC EDGAR');
	});

	it('the link opens the Earnings tab', () => {
		expect(earningsUrl('brk.b')).toBe('https://meridianstock.app/terminal/BRK.B/earnings');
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

describe('cardFlowLayout — the tab’s layout, across, in the card’s proportions', () => {
	const box = { width: 1494, height: 484 };
	it('every fixture is drawn left to right, filling the box’s width without overrunning its height', () => {
		for (const s of ['META', 'NVDA', 'AMZN', 'JPM', 'RIVN', 'MSFT']) {
			const l = cardFlowLayout(graph(real(s)), box);
			expect(l.orientation, s).toBe('across');
			expect(l.width, s).toBeGreaterThanOrEqual(1100);
			const fit = Math.min(box.width / l.width, box.height / Math.ceil(l.height));
			// Within a few percent of the full width: the height barely moves with it.
			expect(l.width * fit, s).toBeGreaterThan(box.width * 0.9);
		}
	});

	it('a short flow keeps the tab’s own 1100', () => {
		const l = cardFlowLayout(graph(real('JPM')), { width: 1494, height: 900 });
		expect(l.width).toBe(1100);
	});
});
