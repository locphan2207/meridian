import type { ApiEarningsPrint, ApiIncomeAbsence, ApiIncomeStatement } from '$lib/data/api';
import { epsText, surpriseOf, verdictFor, verdictLean, verdictWord, type EarningsVerdict } from './earnings';
import { monthDayYear } from './format';
import {
	ABSENT_TEXT,
	layout,
	nameOf,
	valueText,
	whole,
	type Flow,
	type FlowGraph,
	type FlowLayout,
	type FlowNode,
	type LabelLine,
	type PlacedLabel,
	type PlacedLink,
	type PlacedNode
} from './incomeFlow';
import { SITE } from './shareCard';

/**
 * The earnings share card (#270, revised for the feed by #292): the Earnings
 * tab's income flow as a 1600 × 900 image that still reads at the 390px X
 * draws it in a phone's feed — no text under 28px (#290).
 *
 * Nothing here is computed for the card. The flow is the tab's `FlowGraph`,
 * viewed one level coarser (`cardGraph`): the operating-cost breakdown folds
 * back into the Operating expenses node the graph already has, and the
 * products a filing nests inside a segment fold into that segment. Every
 * figure on the card is a node's own figure, as the tab prints it. EPS is the
 * surprise table's, and only for the quarter the statement is: when Nasdaq's
 * latest print is a quarter whose 10-Q is not in EDGAR yet, the corner is
 * empty rather than one quarter's EPS beside another quarter's statement.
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

/** `2026-11-03` → `Nov 3 2026`, the board's spelling. */
export function cardDate(iso: string): string {
	return monthDayYear(iso).replace(/ 0(\d) /, ' $1 ');
}

/** "How Apple made its money". */
export function flowTitle(company: string): string {
	return `How ${company} made its money`;
}

/** "AAPL · quarter to Sep 26 2026 · as filed". */
export function flowSubtitle(symbol: string, statement: ApiIncomeStatement): string {
	return `${symbol.toUpperCase()} · quarter to ${cardDate(statement.period)} · as filed`;
}

/** The footer's stamp, before its source ("· SEC"): "10-K filed Nov 3 2026". */
export function flowFiled(statement: ApiIncomeStatement): string {
	return `${statement.form} filed ${cardDate(statement.filed)}`;
}

/**
 * The header's corner: "2.05", then "▲ beat 1.98" — the mark is drawn, the
 * words are `verdict` and `estimate`. No reported EPS, no corner; no
 * estimate, the figure alone under "EPS" (absent is never a zero).
 */
export interface EpsCorner {
	label: string;
	actual: string;
	verdict?: { lean: 'up' | 'down' | 'level'; word: string };
	estimate?: string;
}

export function epsCorner(eps: FlowEps | undefined): EpsCorner | undefined {
	if (!eps || eps.actual === undefined || !Number.isFinite(eps.actual)) return undefined;
	const lean = verdictLean(eps.verdict);
	if (eps.estimate === undefined || !lean) return { label: 'EPS', actual: epsText(eps.actual) };
	return {
		label: 'EPS vs estimate',
		actual: epsText(eps.actual),
		verdict: { lean, word: verdictWord(eps.verdict).toLowerCase() },
		estimate: epsText(eps.estimate)
	};
}

/**
 * The Earnings tab's address for a name, as Copy link copies it:
 * `/terminal/AAPL/earnings`, which selects the tab and opens the terminal.
 */
export function earningsUrl(symbol: string): string {
	return `${SITE}/terminal/${encodeURIComponent(symbol.toUpperCase())}/earnings`;
}

/* ---- The coarser view ----------------------------------------------------- */

/**
 * The tab's graph, one level coarser, for the card.
 *
 * Two kinds of node are folded into the node above them, and nothing else
 * changes: the operating-cost breakdown (R&D, sales & marketing, G&A, SG&A,
 * the unnamed remainder — every node Operating expenses sends to) and the
 * products a filing nests inside a segment. Both parents are already in the
 * graph with their own filed figures, so folding is dropping the children
 * and the ribbons to them; no figure is added, summed anew or invented. The
 * segments' operating-income callouts go too: the card states no figure
 * beside a node, and the segments are ordered largest first, as the board
 * draws them. A loss keeps its shape, because the nodes and ribbons that
 * carry it — the loss, the matched ends — are not touched.
 */
export function cardGraph(graph: FlowGraph): FlowGraph {
	const breakdown = new Set(graph.links.filter((l) => l.from === 'opex').map((l) => l.to));
	const folded = new Set(graph.nodes.filter((n) => n.nested || breakdown.has(n.id)).map((n) => n.id));
	const kept = graph.nodes
		.filter((n) => !folded.has(n.id))
		.map((n) => {
			const { callout: _callout, ...rest } = n;
			return rest;
		});
	// The segments largest first, as the board draws them; the order is the only change.
	const segment = (n: FlowNode) => n.id.startsWith('seg:');
	const bySize = kept.filter(segment).sort((a, b) => b.value - a.value);
	return {
		...graph,
		nodes: kept.map((n) => (segment(n) ? bySize.shift()! : n)),
		links: graph.links.filter((l) => !folded.has(l.from) && !folded.has(l.to))
	};
}

/** What the card calls a node: the tab's name, shortened where the board shortened it. */
const CARD_NAMES: Record<string, string> = {
	'Operating profit': 'Operating',
	'Operating expenses': 'Expenses'
};

export function cardName(node: FlowNode): string {
	const name = CARD_NAMES[node.label];
	return name ? nameOf({ ...node, label: name }) : nameOf(node);
}

/** The figure line: the node's figure, and the margin on gross and operating profit — `$54.8B · 48%`. */
export function cardFigure(node: FlowNode): string {
	const margin = node.role === 'kept' && node.share?.of === 'margin' && (node.id === 'gross' || node.id === 'operating');
	return margin ? `${valueText(node)} · ${whole(node.share!.value)}%` : valueText(node);
}

/* ---- The card's layout ---------------------------------------------------- */

/** The card's one type size: the floor #290 sets, and every label sits on it. */
export const CARD_TYPE_PX = 28;
/** Baseline to baseline, two lines of a label. */
export const CARD_LINE = 34;
/** The bars' thickness, along the flow. */
export const CARD_NODE = 22;
/** From a bar to its label. */
const LABEL_PAD = 14;
/** Between a segment's name and its figure, on one line. */
export const INLINE_GAP = 10;
/** Between two labels stacked in a column. */
const LABEL_GAP = 4;
/** Between bars in one column. */
const NODE_GAP = 14;
/** A label left of its bar wider than this breaks its name, the figure on its last line where it fits. */
const LEFT_MAX = 330;
/** From a line's centre to its baseline, at 28px. */
const BASELINE = 10;

/** A string's width at the card's size: the browser's measure on the card, an estimate in tests. */
export type Measure = (text: string, kind: 'name' | 'value') => number;
export const estimate: Measure = (text, kind) => text.length * CARD_TYPE_PX * (kind === 'name' ? 0.58 : 0.6);

/**
 * The card's flow: the coarser graph, placed by the tab's own `layout()` and
 * then set out at the card's size.
 *
 * The geometry — which column each node is in, where it sits in it, every
 * ribbon, the matched ends of a loss — is `layout()`'s, unchanged; the card
 * only spreads the columns evenly across its width, after the room its
 * outer labels take, and sizes the bars so the flow fills the box's height.
 * The labels are the card's (the board's, `Share-Flow-X`): two lines at
 * 28px, the name in 600 and the figure in mono, right of the bar and centred
 * on it; a segment's (any source before revenue) on one line left of its
 * bar, "iPhone $57.6B". **Never smaller:** a bar too short for its two lines
 * keeps its label beside it, centred where it can be, and labels that would
 * meet in a column are spaced apart; a line too wide for the gap to the next
 * column breaks — the name at its spaces (or after a hyphen), the figure
 * before its margin —
 * rather than shrinking. `crowded` reports any label that still meets
 * another, or a bar, by `measure`.
 */
export function cardFlowLayout(
	graph: FlowGraph,
	box: { width: number; height: number },
	measure: Measure = estimate
): FlowLayout {
	const coarse = cardGraph(graph);
	// Labels are placed below, so `layout()` gives them no room: a line height
	// of one and no width, which leaves its geometry to the bars alone.
	const at = (crossLen: number) =>
		layout(coarse, {
			orientation: 'across',
			width: 4000,
			nodeT: CARD_NODE,
			gap: NODE_GAP,
			lineHeight: 1,
			glyph: { name: 0, value: 0, detail: 0, callout: 0 },
			crossLen
		});

	// The bars' scale: the flow's height is linear in it, so a secant step or
	// two lands on the box; then trimmed until it is inside.
	let c0 = 300;
	let l0 = at(c0);
	let c1 = 400;
	let l1 = at(c1);
	for (let i = 0; i < 4 && Math.abs(l1.height - box.height) > 0.5 && l1.height !== l0.height; i++) {
		const c2 = c1 + ((box.height - l1.height) * (c1 - c0)) / (l1.height - l0.height);
		[c0, l0, c1] = [c1, l1, Math.max(20, c2)];
		l1 = at(c1);
	}
	let base = l1;
	for (let i = 0; i < 20 && base.height > box.height; i++) base = at((c1 *= 0.98));

	// Columns, as `layout()` placed them, and which nodes sit left of revenue.
	const oldCols = [...new Set(base.nodes.map((n) => n.x))].sort((a, b) => a - b);
	const depthAt = new Map(oldCols.map((x, d) => [x, d]));
	const revenueX = base.nodes.find((n) => n.id === 'revenue')!.x;
	const leftOf = (n: PlacedNode) => n.x < revenueX;
	const last = oldCols.length - 1;

	const nameW = (t: string) => measure(t, 'name');
	const valueW = (t: string) => measure(t, 'value');
	const linesW = (ls: LabelLine[]) => Math.max(0, ...ls.map((l) => (l.kind === 'name' ? nameW(l.text) : valueW(l.text))));

	/**
	 * A left label: one line; or, wider than `LEFT_MAX`, the name broken at
	 * its spaces with the figure on its last line, or under it where that
	 * line has no room.
	 */
	const leftLines = (n: PlacedNode): { lines: LabelLine[]; inline: boolean; width: number; rows: number } => {
		const name = cardName(n);
		const figure = cardFigure(n);
		const one = nameW(name) + INLINE_GAP + valueW(figure);
		if (one <= LEFT_MAX)
			return { lines: [{ text: name, kind: 'name' }, { text: figure, kind: 'value' }], inline: true, width: one, rows: 1 };
		const names = breakName(name, LEFT_MAX);
		const tail = names[names.length - 1];
		const joined = nameW(tail) + INLINE_GAP + valueW(figure) <= LEFT_MAX;
		const lines: LabelLine[] = [
			...names.map((text) => ({ text, kind: 'name' as const })),
			{ text: figure, kind: 'value' }
		];
		const width = Math.max(...names.map(nameW), joined ? nameW(tail) + INLINE_GAP + valueW(figure) : valueW(figure));
		return { lines, inline: joined, width, rows: joined ? names.length : names.length + 1 };
	};
	/**
	 * Breaks a name into lines no wider than `room`, where it can: at its
	 * spaces, and after a hyphen ("Non-" / "operating") when a word alone is
	 * wider. Each line is filled as far as it goes.
	 */
	const breakName = (name: string, room: number): string[] => {
		if (nameW(name) <= room) return [name];
		const tokens = name.split(' ').flatMap((word) => {
			if (nameW(word) <= room) return [{ text: word, space: true }];
			return word.split(/(?<=-)/).map((text, i) => ({ text, space: i === 0 }));
		});
		const lines: string[] = [];
		for (const t of tokens) {
			const lastLine = lines[lines.length - 1];
			const joined = lastLine === undefined ? undefined : `${lastLine}${t.space ? ' ' : ''}${t.text}`;
			if (joined !== undefined && nameW(joined) <= room) lines[lines.length - 1] = joined;
			else lines.push(t.text);
		}
		return lines;
	};
	/** A right label: name, figure; each broken only if it is wider than `room`. */
	const rightLines = (n: PlacedNode, room: number): LabelLine[] => {
		const figure = cardFigure(n);
		// Too wide, the margin takes a line of its own, as the board marks it: "· 48%".
		const figures = valueW(figure) > room && figure !== valueText(n) ? [valueText(n), figure.slice(valueText(n).length + 1)] : [figure];
		return [
			...breakName(cardName(n), room).map((text) => ({ text, kind: 'name' as const })),
			...figures.map((text) => ({ text, kind: 'value' as const }))
		];
	};

	// Room for the outer labels, then the columns spread evenly between.
	const lefts = new Map(base.nodes.filter(leftOf).map((n) => [n.id, leftLines(n)]));
	const leftRoom = lefts.size ? Math.max(...[...lefts.values()].map((l) => l.width)) + LABEL_PAD : 0;
	const lastNodes = base.nodes.filter((n) => depthAt.get(n.x) === last);
	const rightRoom = Math.max(...lastNodes.map((n) => linesW(rightLines(n, Infinity)))) + LABEL_PAD;
	const step = last > 0 ? (box.width - leftRoom - rightRoom - CARD_NODE) / last : 0;
	const newCols = oldCols.map((_, d) => leftRoom + d * step);

	/** `layout()`'s flow axis to the card's: linear between each bar's edges, so a ribbon's turn stays at its gap's middle. */
	const keys = oldCols.flatMap((x, d) => [
		[x, newCols[d]],
		[x + CARD_NODE, newCols[d] + CARD_NODE]
	]);
	const remap = (x: number): number => {
		if (x <= keys[0][0]) return x - keys[0][0] + keys[0][1];
		for (let i = 1; i < keys.length; i++) {
			const [a, A] = keys[i - 1];
			const [b, B] = keys[i];
			if (x <= b) return b === a ? B : A + ((x - a) * (B - A)) / (b - a);
		}
		const [z, Z] = keys[keys.length - 1];
		return x - z + Z;
	};

	const nodes: PlacedNode[] = base.nodes.map((n) => {
		const x = remap(n.x);
		return { ...n, x, ...(n.matchedBox ? { matchedBox: { ...n.matchedBox, x } } : {}) };
	});
	const byId = new Map(nodes.map((n) => [n.id, n]));
	const links: PlacedLink[] = base.links.map((l) => ({
		...l,
		d: l.d.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, x, y) => `${remap(Number(x)).toFixed(1)},${y}`),
		width: byId.get(l.to)!.x - (byId.get(l.from)!.x + CARD_NODE)
	}));

	// Labels: placed beside their bars, then spaced apart within each side of
	// each column. A right label takes the room to the box's edge at first;
	// one that runs past the next column's bar and meets a bar or a label
	// there is broken to the gap before that bar, and the columns are spaced
	// again.
	type Box = { x: number; y: number; w: number; h: number };
	type Slot = { node: PlacedNode; lines: LabelLine[]; inline: boolean; anchor: 'start' | 'end'; x: number; top: number; h: number; w: number; centre: number; room: number };
	const tight = step - CARD_NODE - LABEL_PAD - 8;
	const setRight = (s: Slot, room: number) => {
		s.room = room;
		s.lines = rightLines(s.node, room);
		s.h = s.lines.length * CARD_LINE;
		s.w = linesW(s.lines);
		s.top = s.centre - s.h / 2;
	};
	const slots: Slot[] = nodes.map((n) => {
		const centre = n.y + n.h / 2;
		const left = lefts.get(n.id);
		if (left) {
			const h = left.rows * CARD_LINE;
			return { node: n, lines: left.lines, inline: left.inline, anchor: 'end', x: n.x - LABEL_PAD, top: centre - h / 2, h, w: left.width, centre, room: LEFT_MAX };
		}
		const x = n.x + CARD_NODE + LABEL_PAD;
		const slot: Slot = { node: n, lines: [], inline: false, anchor: 'start', x, top: 0, h: 0, w: 0, centre, room: 0 };
		setRight(slot, box.width - x + 1);
		return slot;
	});
	const rect = (s: Slot): Box => ({ x: s.anchor === 'start' ? s.x : s.x - s.w, y: s.top, w: s.w, h: s.h });
	const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
	const meets = (s: Slot) =>
		slots.some((t) => t !== s && meet(rect(s), rect(t))) ||
		nodes.some((n) => n !== s.node && meet(rect(s), { x: n.x, y: n.y, w: n.w, h: n.h }));
	const columns = new Map<string, Slot[]>();
	for (const s of slots) {
		const key = `${s.anchor}:${Math.round(s.node.x)}`;
		columns.set(key, [...(columns.get(key) ?? []), s]);
	}
	const spaceAll = () => {
		for (const s of slots) s.top = s.centre - s.h / 2;
		for (const group of columns.values()) spread(group, box.height);
	};
	spaceAll();
	const overruns = (s: Slot) => s.node.x < newCols[last] - 0.5 && s.x + s.w > s.node.x + step - 8;
	// Breaking one label can move its neighbours into another's way, so again until none changes.
	for (let pass = 0; pass < 4; pass++) {
		const broken = slots.filter((s) => s.anchor === 'start' && s.room > tight && overruns(s) && meets(s));
		if (!broken.length) break;
		for (const s of broken) setRight(s, tight);
		spaceAll();
	}

	const placed = nodes.map((n) => {
		const s = slots.find((x) => x.node === n)!;
		const labelBox: PlacedLabel = {
			x: s.x,
			y: s.top + CARD_LINE / 2 + BASELINE,
			anchor: s.anchor,
			lines: s.lines,
			...(s.inline ? { inline: true } : {})
		};
		return { ...n, labelBox };
	});

	// Crowded: a label that still meets another label, or a bar not its own.
	const crowded = slots.some(meets);

	return { orientation: 'across', width: box.width, height: box.height, nodes: placed, links, overflow: false, crowded };
}

/**
 * Spaces a column's labels so none meets the next: each as near its bar's
 * centre as the ones above allow, then pushed back up from the box's foot
 * if the last ran past it, and never above the top.
 */
function spread(group: { top: number; h: number }[], height: number): void {
	group.sort((a, b) => a.top - b.top);
	let floor = 0;
	for (const s of group) {
		s.top = Math.max(s.top, floor);
		floor = s.top + s.h + LABEL_GAP;
	}
	let ceiling = height;
	for (let i = group.length - 1; i >= 0; i--) {
		const s = group[i];
		s.top = Math.max(0, Math.min(s.top, ceiling - s.h));
		ceiling = s.top - LABEL_GAP;
	}
}
