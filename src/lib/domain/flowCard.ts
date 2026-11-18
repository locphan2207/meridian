import type { ApiEarningsPrint, ApiIncomeStatement } from '$lib/data/api';
import { epsText, surpriseOf, verdictFor, verdictLean, verdictWord, type EarningsVerdict } from './earnings';
import { monthDayYear, NONE } from './format';
import type { ApiIncomeAbsence } from '$lib/data/api';
import {
	ABSENT_TEXT,
	layout,
	shareText,
	valueText,
	whole,
	type Flow,
	type FlowGraph,
	type FlowLayout,
	type FlowNode
} from './incomeFlow';
import { SITE } from './shareCard';

/**
 * The earnings share card (#270): the Earnings tab's income flow as a
 * 1600 × 900 image, with a header, one row of figures and a foot.
 *
 * Nothing here is computed for the card. The figures are the flow's own
 * nodes — revenue, gross, operating and net, with the shares and changes
 * `buildGraph` gave them — in the board's words ("+12% year on year" where
 * the flow's label says "+12% Y/Y", the same rounding). EPS is the surprise
 * table's, and only for the quarter the statement is: when Nasdaq's latest
 * print is a quarter whose 10-Q is not in EDGAR yet, the card leaves EPS out
 * rather than set one quarter's EPS beside another quarter's statement.
 */

/* ---- Which print is the statement's quarter ------------------------------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = 86_400_000;

/**
 * The statement's quarter and the print's are the same quarter.
 *
 * The surprise table names a quarter by its month (`Sep 2026`); the filing
 * by its last day (`2026-09-26`). The same month is a match, and so is a
 * quarter-end within a week of the month's end on either side — a 52/53-week
 * filer's quarter can end on the 1st of the next month (`2027-01-01` for
 * `Dec 2026`). Quarters are thirteen weeks apart, so a week cannot reach the
 * next one.
 */
export function samePeriod(statementPeriod: string, printPeriod: string): boolean {
	const [y, m, d] = statementPeriod.split('-').map(Number);
	const [mon, yr] = printPeriod.trim().split(/\s+/);
	const pm = MONTHS.indexOf(mon);
	const py = Number(yr);
	if (!y || !m || !d || pm < 0 || !py) return false;
	if (y === py && m - 1 === pm) return true;
	const monthEnd = Date.UTC(py, pm + 1, 0);
	return Math.abs(Date.UTC(y, m - 1, d) - monthEnd) <= 7 * DAY;
}

export interface FlowEps {
	actual?: number;
	estimate?: number;
	verdict: EarningsVerdict;
}

/**
 * EPS for the card: the latest print's, when the latest print is the
 * statement's quarter; otherwise none. `prints` is newest first, as the
 * history answers it.
 */
export function epsFor(statement: ApiIncomeStatement, prints: readonly ApiEarningsPrint[] | undefined): FlowEps | undefined {
	const latest = prints?.[0];
	if (!latest || !samePeriod(statement.period, latest.period)) return undefined;
	return {
		actual: latest.epsActual,
		estimate: latest.epsEstimate,
		verdict: verdictFor(surpriseOf(latest.epsEstimate, latest.epsActual))
	};
}

/* ---- The row of figures --------------------------------------------------- */

export interface FlowFigure {
	label: string;
	value: string;
	/** The figure's colour: a profit up, a loss down. */
	tone?: 'up' | 'down';
	/** The line under it, or none. */
	sub?: string;
	/** EPS only: the verdict's mark and word, before `sub`. */
	verdict?: { lean: 'up' | 'down' | 'level'; word: string };
}

/** `+12% year on year`, `−1 pt year on year`: a node's change in the card's words. */
export function changeWords(change: FlowNode['change']): string | undefined {
	if (!change) return undefined;
	const rounded = Math.round(change.value * 100);
	const sign = rounded > 0 ? '+' : '';
	if (change.unit === 'growth') return `${sign}${whole(change.value)}% year on year`;
	return `${sign}${whole(change.value)} ${Math.abs(rounded) === 1 ? 'pt' : 'pts'} year on year`;
}

/** A margin cell: the node's margin and its move in points, or a dash where the statement has no such line. */
function marginCell(label: string, node: FlowNode | undefined): FlowFigure {
	if (!node?.share) return { label, value: NONE };
	return { label, value: `${whole(node.share.value)}%`, sub: changeWords(node.change) };
}

/**
 * The card's five figures (four without EPS), from the flow's own nodes.
 * A bank has no gross or operating line, and its cells say so with a dash.
 */
export function flowFigures(graph: FlowGraph, eps?: FlowEps): FlowFigure[] {
	const node = (id: string) => graph.nodes.find((n) => n.id === id);
	const revenue = node('revenue');
	const net = node('net');
	const figures: FlowFigure[] = [
		{ label: 'Revenue', value: revenue ? valueText(revenue) : NONE, sub: changeWords(revenue?.change) },
		marginCell('Gross margin', node('gross')),
		marginCell('Operating margin', node('operating')),
		net
			? {
					label: net.label,
					value: valueText(net),
					tone: net.role === 'loss' ? 'down' : 'up',
					sub: shareText(net.share)
				}
			: { label: 'Net profit', value: NONE }
	];
	if (eps) {
		const lean = verdictLean(eps.verdict);
		figures.push({
			label: 'EPS',
			value: epsText(eps.actual),
			verdict: lean ? { lean, word: verdictWord(eps.verdict) } : undefined,
			sub: `vs ${epsText(eps.estimate)} est`
		});
	}
	return figures;
}

/* ---- Whether there is a card ---------------------------------------------- */

export interface FlowState {
	/** The statement is still being read. */
	pending: boolean;
	/** The read failed, in the upstream's words. */
	failure?: string;
	absent?: ApiIncomeAbsence;
	/** The section's flow, when there is a statement. */
	flow?: Flow;
}

/**
 * Why there is no card, in the section's own words — the Share button's
 * title while it is disabled — or nothing when the flow is drawn. A card
 * is never drawn with an empty middle.
 */
export function flowUnavailable(s: FlowState): string | undefined {
	if (s.pending) return 'The filed statement is still loading.';
	if (s.failure) return `The filed statement is unavailable: ${s.failure}`;
	if (s.absent) return ABSENT_TEXT[s.absent];
	if (!s.flow) return ABSENT_TEXT['no-facts'];
	return s.flow.refused;
}

/* ---- Words ---------------------------------------------------------------- */

/** "How Apple made its money". */
export function flowTitle(company: string): string {
	return `How ${company} made its money`;
}

/** "AAPL · quarter ended Sep 26 2026 · as filed, not adjusted". */
export function flowSubtitle(symbol: string, statement: ApiIncomeStatement): string {
	return `${symbol.toUpperCase()} · quarter ended ${monthDayYear(statement.period)} · as filed, not adjusted`;
}

/** "Apple’s 10-K, filed Nov 03 2026 · SEC EDGAR · EPS estimate from Nasdaq" — the last only with an EPS figure. */
export function flowSource(company: string, statement: ApiIncomeStatement, eps: boolean): string {
	const filing = `${company}’s ${statement.form}, filed ${monthDayYear(statement.filed)} · SEC EDGAR`;
	return eps ? `${filing} · EPS estimate from Nasdaq` : filing;
}

/**
 * The Earnings tab's address for a name, as Copy link copies it:
 * `/terminal/AAPL/earnings`, which selects the tab and opens the terminal.
 */
export function earningsUrl(symbol: string): string {
	return `${SITE}/terminal/${encodeURIComponent(symbol.toUpperCase())}/earnings`;
}

/* ---- The flow, laid out for the card -------------------------------------- */

/**
 * The tab's own layout, across, in the label type at its desk size (12px;
 * the tab's `scale` is that over 11), at a width chosen so the result has
 * the card's proportions: the card then scales it to its whole width.
 *
 * A flow's height is mostly its label stacks — Apple's segment callouts are
 * nine lines over Operating profit — and barely moves with the width, so the
 * tab's own 1100 would leave a card's flow two-thirds of the width and the
 * rest empty. The width is the tab's (1100) where that already fits, wider
 * where the labels make the flow tall, and never narrower than the card where
 * the labels would collide at 1100. Never the phone's top-to-bottom shape.
 */
export const FLOW_TYPE_PX = 12;
const TAB_WIDTH = 1100;

export function cardFlowLayout(graph: FlowGraph, box: { width: number; height: number }): FlowLayout {
	const scale = FLOW_TYPE_PX / 11;
	const type = {
		lineHeight: Math.round(13 * scale),
		glyph: { name: 6.3 * scale, value: 7.2 * scale, detail: 5.6 * scale }
	};
	const tab = layout(graph, { orientation: 'across', width: TAB_WIDTH, ...type });
	const tall = Math.round((box.width * Math.ceil(tab.height)) / box.height);
	const width = Math.max(TAB_WIDTH, tall, tab.crowded ? box.width : 0);
	if (width === TAB_WIDTH) return tab;
	return layout(graph, { orientation: 'across', width, ...type });
}

/** The label line spacing the layout above set, for the drawing's `tspan`s. */
export const CARD_FLOW_LINE = Math.round((13 * FLOW_TYPE_PX) / 11);
