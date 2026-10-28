/**
 * A filed quarter drawn as a flow: revenue on the left, what was spent peeling
 * away below, what was kept running on to net profit.
 *
 * Two pure functions. `buildGraph` decides what the statement can honestly be
 * drawn as — which nodes exist, what flows where, and the notes that say why —
 * and refuses, with a reason, when the lines do not support a drawing.
 * `layout` places that graph in a box, left to right on a desk and top to
 * bottom on a phone. The component only turns the result into SVG.
 *
 * ## The shape follows the filing
 *
 * There is no template here, because no single statement is typical: four in
 * ten large filers have no cost of revenue, one in ten splits sales and
 * marketing from G&A, and a bank has no operating income at all. The rules, in
 * the order they are applied:
 *
 * 1. **A bank is its own shape**: no cost of revenue and a filed noninterest
 *    expense. Its revenue is net of interest expense, and what it spends is
 *    noninterest expense and the credit provision; net interest income and
 *    noninterest income are its two sources.
 * 2. **Gross profit only when cost of revenue is filed.** The filed GrossProfit
 *    when there is one, else revenue less cost of revenue — marked with an
 *    asterisk and a note, because it is arithmetic rather than a filed line, and
 *    for AMZN it is not comparable with a retailer's (fulfilment sits below it).
 * 3. **Operating costs are what the filer names**: R&D, then S&M and G&A when
 *    both are filed, else SG&A as one node — never split by estimate. Whatever
 *    of operating expense those leave is one unnamed "Other operating costs"
 *    node (AMZN tags fulfilment and technology under its own extension
 *    concepts, which `companyfacts` does not carry).
 * 4. **Non-operating income or loss, and pre-tax**, only when material — half a
 *    percent of revenue. Below that the pre-tax column is a column of one.
 * 5. **Tax**, as an outflow; a tax *benefit* is an inflow into net profit
 *    rather than a negative ribbon.
 * 6. **Losses are shortfalls.** An operating loss enters as a dashed inflow
 *    beside the costs it failed to cover, and nothing flows on to pre-tax or
 *    net, because nothing was left to: the net loss is stated in text. A gross
 *    loss means revenue flows wholly into cost of revenue, the gross loss
 *    enters beside it, and operating expenses are drawn wholly uncovered.
 * 7. **Segments are a column before revenue**, when `incomeSegments.ts` found
 *    a breakdown that sums to it: each segment flows into revenue, and the
 *    products the filing nests inside one flow into it. Operating income by
 *    segment is a callout on Operating profit, not a ribbon — the filer
 *    allocates costs to segments in its own way, and drawing them would split
 *    every cost node by an allocation this view cannot see. A bank never has
 *    the column.
 * 8. **Lines that do not add up draw nothing.** If filed gross profit is not
 *    revenue less cost of revenue, if operating expenses disagree with gross
 *    profit less operating income, if pre-tax less tax is not net income —
 *    minority interests, equity-method income and discontinued operations all
 *    live in that last gap — the panel says which lines disagree and by how
 *    much. A "balancing" remainder would be an invented line, and an invented
 *    line looks exactly like a real one (`design/README.md`, rule 2).
 *
 * ## Colour is not direction
 *
 * Green for profit and red for cost would spend `--up` and `--down` on
 * something that is not a price move (rule 5). So *position* carries kept
 * versus spent — what remains runs along the top, costs peel downward — and the
 * accent marks only where revenue comes from. `role` is that encoding; the
 * component maps it to the flow tokens.
 */

import type { ApiIncomeLines, ApiIncomeSegments, ApiIncomeStatement } from '$lib/data/api';
import { usd } from './format';
import { operatingNote } from './incomeSegments';

/* ---- The graph ---------------------------------------------------------- */

/**
 * What a node is, which decides where it sits and how it is toned.
 *
 * `source` feeds revenue or a node below it (a segment, net interest income,
 * non-operating income, a tax benefit); `kept` is what remains at each stage;
 * `cost` is spent; `deficit` is a shortfall — a loss — drawn as an inflow that
 * did not come from revenue.
 */
export type FlowRole = 'revenue' | 'source' | 'kept' | 'cost' | 'deficit';

export interface FlowNode {
	id: string;
	label: string;
	/** The magnitude drawn, always positive. A loss's sign is in its role and label. */
	value: number;
	role: FlowRole;
	/** A margin (kept), a share of revenue (costs, sources) or a tax rate, as a fraction. */
	share?: { value: number; of: 'margin' | 'revenue' | 'rate' };
	/** Against the same quarter a year earlier: growth for a figure, points for a margin or rate. */
	change?: { value: number; unit: 'growth' | 'points' };
	/** How a computed node was computed. Present means the label carries an asterisk. */
	derived?: string;
	/** Drawn on the desk; folded into the list under the chart on a phone. */
	detail?: boolean;
	/** In the list, a part of the node above it — a product inside a segment — and indented again. */
	nested?: boolean;
	/**
	 * Figures stated beside the node rather than drawn from it: operating
	 * income by segment, on Operating profit.
	 */
	callout?: FlowCallout[];
}

export interface FlowCallout {
	label: string;
	value: number;
	change?: FlowNode['change'];
}

export interface FlowLink {
	from: string;
	to: string;
	value: number;
}

export interface FlowGraph {
	shape: 'standard' | 'bank';
	nodes: FlowNode[];
	links: FlowLink[];
	/** Sentences for under the chart: what was computed, what is absent and why. */
	notes: string[];
	/**
	 * A result the flow stops short of — the net loss after an operating loss —
	 * stated in text because nothing flows on to it.
	 */
	stated?: FlowNode;
}

export type Flow = { graph: FlowGraph; refused?: undefined } | { graph?: undefined; refused: string };

/** Lines that disagree by more than this share of revenue do not balance. */
export const TOLERANCE = 0.015;
/** Non-operating income below this share of revenue is not drawn as its own column. */
export const MATERIAL = 0.005;
/** The least gap, in px, between two columns of segments before revenue: room for the ribbons to turn. */
const SOURCE_GAP = 80;
/** A remainder of operating expense below this share of it is rounding, not a line. */
const REMAINDER = 0.005;

/** The figures a graph is built from, computed the same way for both quarters. */
interface Figures {
	rev?: number;
	cogs?: number;
	gross?: number;
	op?: number;
	opex?: number;
	rnd?: number;
	sm?: number;
	ga?: number;
	sga?: number;
	nonop?: number;
	pre?: number;
	tax?: number;
	net?: number;
	nii?: number;
	nonii?: number;
	nie?: number;
	prov?: number;
	/** Which of the above are arithmetic on filed lines rather than filed. */
	computed: Set<'gross' | 'opex' | 'nonop' | 'pre' | 'tax' | 'nonii'>;
}

function figures(l: ApiIncomeLines): Figures {
	const computed: Figures['computed'] = new Set();
	const rev = l.revenue;
	const cogs = l.costOfRevenue;
	const op = l.operatingIncome;
	const net = l.netIncome;

	let gross = l.grossProfit;
	if (gross === undefined && rev !== undefined && cogs !== undefined) {
		gross = rev - cogs;
		computed.add('gross');
	}

	const top = cogs !== undefined ? gross : rev;
	let opex: number | undefined;
	if (top !== undefined && op !== undefined) {
		opex = top - op;
		if (l.operatingExpenses === undefined) computed.add('opex');
	}

	let pre = l.pretaxIncome;
	let nonop = l.nonOperating;
	let tax = l.incomeTax;
	if (nonop === undefined && pre !== undefined && op !== undefined) {
		nonop = pre - op;
		computed.add('nonop');
	}
	if (pre === undefined && op !== undefined && nonop !== undefined) {
		pre = op + nonop;
		computed.add('pre');
	}
	if (pre === undefined && net !== undefined && tax !== undefined) {
		pre = net + tax;
		computed.add('pre');
	}
	if (tax === undefined && pre !== undefined && net !== undefined) {
		tax = pre - net;
		computed.add('tax');
	}

	let nonii = l.noninterestIncome;
	if (nonii === undefined && rev !== undefined && l.netInterestIncome !== undefined) {
		nonii = rev - l.netInterestIncome;
		computed.add('nonii');
	}

	return {
		rev,
		cogs,
		gross,
		op,
		opex,
		rnd: l.researchAndDevelopment,
		sm: l.sellingAndMarketing,
		ga: l.generalAndAdministrative,
		sga: l.sellingGeneralAndAdministrative,
		nonop,
		pre,
		tax,
		net,
		nii: l.netInterestIncome,
		nonii,
		nie: l.noninterestExpense,
		prov: l.creditProvision,
		computed
	};
}

const growth = (cur: number | undefined, prev: number | undefined) =>
	cur !== undefined && prev !== undefined && cur > 0 && prev > 0 ? cur / prev - 1 : undefined;

const DERIVED = {
	gross: 'Revenue less cost of revenue; the filer reports no gross-profit line',
	opex: 'Gross profit less operating income; the filer reports no operating-expense total',
	opexNoCogs: 'Revenue less operating income; the filer reports no operating-expense total',
	nonop: 'Pre-tax income less operating income; the filer reports no non-operating total',
	pre: 'Operating income plus non-operating income; the filer reports no pre-tax line',
	tax: 'Pre-tax income less net income; the filer reports no tax line',
	nonii: 'Revenue less net interest income',
	other:
		"Operating expenses less the lines named beside it; the filer tags the rest under its own XBRL concepts, which SEC's figures do not carry"
} as const;

/**
 * The statement as a flow, or why it cannot be one.
 *
 * Every refusal is a sentence the panel renders as-is, naming the lines that
 * disagree — the reader is owed the reason there is no chart, not a blank.
 */
export function buildGraph(statement: ApiIncomeStatement, segments?: ApiIncomeSegments): Flow {
	const c = figures(statement.lines);
	const p = figures(statement.prev?.lines ?? {});
	if (c.rev === undefined || c.rev <= 0)
		return { refused: 'The filing has no revenue line SEC’s figures can read, so there is nothing to draw a flow from.' };

	const rev: number = c.rev;
	const tol = TOLERANCE * rev;
	const off = (a: number, b: number) => Math.abs(a - b) > tol;
	const prevRev = p.rev;

	const nodes: FlowNode[] = [];
	const links: FlowLink[] = [];
	const notes: string[] = [];
	const add = (n: FlowNode) => (nodes.push(n), n);
	const link = (from: string, to: string, value: number) => {
		if (value > 0) links.push({ from, to, value });
	};

	/** A node for what remains, with its margin and the margin's move in points. */
	const kept = (id: string, label: string, cur: number, prev: number | undefined): FlowNode => ({
		id,
		label,
		value: cur,
		role: 'kept',
		share: { value: cur / rev, of: 'margin' },
		...points(cur / rev, prev !== undefined && prevRev ? prev / prevRev : undefined)
	});
	/** A node for what was spent (or a source), with its share of revenue and its growth. */
	const part = (
		id: string,
		label: string,
		role: 'cost' | 'source',
		cur: number,
		prev: number | undefined
	): FlowNode => ({
		id,
		label,
		value: cur,
		role,
		share: { value: cur / rev, of: 'revenue' },
		...grew(cur, prev)
	});

	add({ id: 'revenue', label: 'Revenue', value: rev, role: 'revenue', ...grew(rev, prevRev) });

	const net = c.net;
	if (net === undefined)
		return { refused: 'The filing has no net-income line SEC’s figures can read, so the flow has nowhere to end.' };

	/* ---- 1. A bank -------------------------------------------------------- */

	if (c.cogs === undefined && c.nie !== undefined) {
		const pre = c.pre;
		if (pre === undefined)
			return { refused: 'This bank’s filing has no pre-tax line SEC’s figures can read, so its flow cannot be closed.' };
		const prov = c.prov ?? 0;
		if (off(rev - c.nie - prov, pre))
			return {
				refused: `The lines do not add up: revenue less noninterest expense${c.prov !== undefined ? ' and the credit provision' : ''} is ${usd(rev - c.nie - prov)}, against filed pre-tax income of ${usd(pre)}. Nothing is drawn rather than a balancing line nobody filed.`
			};

		// The two sources, when they are both there and are the whole of revenue.
		if (c.nii !== undefined && c.nonii !== undefined && c.nii > 0 && c.nonii > 0 && !off(c.nii + c.nonii, rev)) {
			add(part('nii', 'Net interest income', 'source', c.nii, p.nii));
			add({
				...part('nonii', 'Noninterest income', 'source', c.nonii, p.nonii),
				...(c.computed.has('nonii') ? { derived: DERIVED.nonii } : {})
			});
			link('nii', 'revenue', c.nii);
			link('nonii', 'revenue', c.nonii);
		}

		if (pre >= 0) {
			add({ ...kept('pretax', 'Pre-tax profit', pre, p.pre), ...(c.computed.has('pre') ? { derived: DERIVED.pre } : {}) });
			link('revenue', 'pretax', pre);
		}
		add(part('nie', 'Noninterest expense', 'cost', c.nie, p.nie));
		link('revenue', 'nie', Math.min(c.nie, rev));
		if (c.prov !== undefined && c.prov > 0) {
			add(part('provision', 'Credit provision', 'cost', c.prov, p.prov));
			link('revenue', 'provision', c.prov);
		}
		notes.push(
			'A bank: its statement has no cost of revenue, gross profit or operating-expense split, so those nodes are absent rather than zero. Revenue is net of the interest it pays.'
		);
		if (pre < 0) {
			add(deficit('shortfall', 'Pre-tax loss', -pre));
			link('shortfall', 'nie', -pre);
			return { graph: { shape: 'bank', nodes, links, notes, stated: statedNet() } };
		}
		const closed = taxAndNet('pretax', pre);
		if (closed) return closed;
		return { graph: { shape: 'bank', nodes, links, notes } };
	}

	/* ---- 7. Segments, before revenue --------------------------------------- */

	if (segments)
		for (const s of segments.revenue) {
			const id = `seg:${s.member}`;
			add({ ...part(id, s.label, 'source', s.value, s.prev), detail: true });
			link(id, 'revenue', s.value);
			for (const p of s.parts ?? []) {
				const pid = `seg:${s.member}:${p.member}`;
				add({ ...part(pid, p.label, 'source', p.value, p.prev), detail: true, nested: true });
				link(pid, id, p.value);
			}
		}
	const callout: FlowCallout[] | undefined = segments?.operating?.map((o) => ({
		label: o.label,
		value: o.value,
		...grew(o.value, o.prev)
	}));
	const opNote = segments ? operatingNote(segments, c.op, rev) : undefined;
	if (opNote) notes.push(opNote);

	/* ---- The operating line ---------------------------------------------- */

	const op = c.op;
	if (op === undefined)
		return {
			refused:
				'The statement has no operating-income line — the shape insurers, REITs and some holding companies file — and this view reads no concepts for those. Nothing is drawn rather than a forced shape.'
		};

	/* ---- 2. Gross profit, only over a filed cost of revenue --------------- */

	let parent: string | undefined = 'revenue';
	let top = rev;
	let prevTop = prevRev;
	let grossLoss = false;
	if (c.cogs !== undefined) {
		const gross = c.gross!;
		if (statementHasGross(statement.lines) && off(rev - c.cogs, gross))
			return {
				refused: `The lines do not add up: revenue less cost of revenue is ${usd(rev - c.cogs)}, against filed gross profit of ${usd(gross)}.`
			};
		add(part('cogs', 'Cost of revenue', 'cost', c.cogs, p.cogs));
		if (gross >= 0) {
			add({ ...kept('gross', 'Gross profit', gross, p.gross), ...(c.computed.has('gross') ? { derived: DERIVED.gross } : {}) });
			link('revenue', 'gross', gross);
			link('revenue', 'cogs', c.cogs);
			parent = 'gross';
			if (c.computed.has('gross'))
				notes.push(
					`Gross profit* is revenue less cost of revenue (${usd(rev)} − ${usd(c.cogs)}); the filer reports no gross-profit line. What a filer counts as cost of revenue varies, so its margin is not comparable across companies.`
				);
		} else {
			grossLoss = true;
			add({
				id: 'grossLoss',
				label: 'Gross loss',
				value: -gross,
				role: 'deficit',
				share: { value: gross / rev, of: 'margin' },
				...points(gross / rev, p.gross !== undefined && prevRev ? p.gross / prevRev : undefined)
			});
			link('revenue', 'cogs', rev);
			link('grossLoss', 'cogs', -gross);
			parent = undefined;
			notes.push(
				`A gross loss: cost of revenue (${usd(c.cogs)}) exceeded revenue (${usd(rev)}), so revenue flows wholly into it and the ${usd(-gross)} shortfall enters beside it. None of the operating expenses were covered.`
			);
		}
		top = gross;
		prevTop = p.gross;
	} else {
		notes.push('The filer reports no cost of revenue, so there is no gross-profit node.');
	}

	/* ---- 3. Operating expenses, as the filer names them ------------------- */

	const opex = c.opex!;
	if (opex < 0)
		return {
			refused: `Operating income (${usd(op)}) exceeds ${c.cogs !== undefined ? 'gross profit' : 'revenue'} (${usd(top)}): the statement carries operating gains its standard lines do not name, so the flow would not balance.`
		};
	if (statement.lines.operatingExpenses !== undefined && off(statement.lines.operatingExpenses, opex))
		return {
			refused: `The lines do not add up: ${c.cogs !== undefined ? 'gross profit' : 'revenue'} less operating income is ${usd(opex)}, against filed operating expenses of ${usd(statement.lines.operatingExpenses)}.`
		};
	const prevOpex = prevTop !== undefined && p.op !== undefined ? prevTop - p.op : undefined;
	add({
		...part('opex', 'Operating expenses', 'cost', opex, prevOpex),
		...(c.computed.has('opex') ? { derived: c.cogs !== undefined ? DERIVED.opex : DERIVED.opexNoCogs } : {})
	});

	if (op >= 0) {
		add({ ...kept('operating', 'Operating profit', op, p.op), ...(callout ? { callout } : {}) });
		link(parent!, 'operating', op);
		link(parent!, 'opex', opex);
	} else {
		const covered = parent ? Math.max(0, top) : 0;
		if (covered > 0) link(parent!, 'opex', covered);
		add({
			...deficit('opLoss', covered > 0 ? 'Operating loss' : 'Opex not covered', opex - covered),
			...(callout ? { callout } : {}),
			...(covered > 0
				? { share: { value: op / rev, of: 'margin' as const }, ...points(op / rev, p.op !== undefined && prevRev ? p.op / prevRev : undefined) }
				: {})
		});
		link('opLoss', 'opex', opex - covered);
		if (!grossLoss)
			notes.push(
				`An operating loss of ${usd(op)}: operating expenses exceeded ${c.cogs !== undefined ? 'gross profit' : 'revenue'}, so the shortfall is drawn as an inflow and nothing flows on to pre-tax or net profit.`
			);
	}

	const items: [string, string, number, number | undefined][] = [];
	if (c.rnd !== undefined) items.push(['rnd', 'R&D', c.rnd, p.rnd]);
	if (c.sm !== undefined && c.ga !== undefined)
		items.push(['sm', 'Sales & marketing', c.sm, p.sm], ['ga', 'G&A', c.ga, p.ga]);
	else if (c.sga !== undefined) {
		items.push(['sga', 'SG&A', c.sga, p.sga]);
		notes.push(
			'Selling, general and administrative costs are one line in this filing, so sales & marketing and G&A are not drawn separately, and are not split by any estimate.'
		);
	} else if (c.sm !== undefined) items.push(['sm', 'Sales & marketing', c.sm, p.sm]);
	else if (c.ga !== undefined) items.push(['ga', 'G&A', c.ga, p.ga]);

	const named = items.reduce((a, i) => a + i[2], 0);
	if (items.length && named > opex + tol) {
		notes.push(
			`The operating costs this filing names (${usd(named)}) come to more than its operating expenses (${usd(opex)}), so some sit elsewhere on the statement; the breakdown is left out rather than drawn wrong.`
		);
	} else if (items.length) {
		for (const [id, label, v, pv] of items) {
			add({ ...part(id, label, 'cost', v, pv), detail: true });
			link('opex', id, v);
		}
		const rest = opex - named;
		if (rest > REMAINDER * opex) {
			const prevNamed = items.every((i) => i[3] !== undefined) ? items.reduce((a, i) => a + i[3]!, 0) : undefined;
			const prevRest = prevOpex !== undefined && prevNamed !== undefined ? prevOpex - prevNamed : undefined;
			add({
				...part('otherOpex', 'Other operating costs', 'cost', rest, prevRest !== undefined && prevRest > 0 ? prevRest : undefined),
				derived: DERIVED.other,
				detail: true
			});
			link('opex', 'otherOpex', rest);
			notes.push(
				`${usd(rest)} of operating expense is under the filer’s own XBRL concepts, which SEC’s figures do not carry. It is drawn as one unnamed remainder, not guessed into lines.`
			);
		}
	}

	if (op < 0) return { graph: { shape: 'standard', nodes, links, notes, stated: statedNet() } };

	/* ---- 4. Non-operating, and pre-tax, when material --------------------- */

	const pre = c.pre;
	if (pre !== undefined && c.nonop !== undefined && off(op + c.nonop, pre))
		return {
			refused: `The lines do not add up: operating income plus non-operating income is ${usd(op + c.nonop)}, against filed pre-tax income of ${usd(pre)}.`
		};

	let from = 'operating';
	let fromValue = op;
	if (pre !== undefined && c.nonop !== undefined && Math.abs(c.nonop) >= MATERIAL * rev) {
		const derivedPre = c.computed.has('pre') ? { derived: DERIVED.pre } : {};
		const derivedNonop = c.computed.has('nonop') ? { derived: DERIVED.nonop } : {};
		if (c.nonop > 0) {
			add({ ...kept('pretax', 'Pre-tax profit', pre, p.pre), ...derivedPre });
			add({ ...part('nonop', 'Non-operating income', 'source', c.nonop, p.nonop), ...derivedNonop });
			link('operating', 'pretax', op);
			link('nonop', 'pretax', c.nonop);
		} else {
			add({ ...part('nonop', 'Non-operating loss', 'cost', -c.nonop, p.nonop !== undefined && p.nonop < 0 ? -p.nonop : undefined), ...derivedNonop });
			if (pre <= 0) {
				link('operating', 'nonop', op);
				add(deficit('shortfall', 'Pre-tax loss', -pre));
				link('shortfall', 'nonop', -pre);
				notes.push(`Non-operating costs exceeded operating profit, leaving a pre-tax loss of ${usd(pre)}; nothing flows on to net profit.`);
				return { graph: { shape: 'standard', nodes, links, notes, stated: statedNet() } };
			}
			add({ ...kept('pretax', 'Pre-tax profit', pre, p.pre), ...derivedPre });
			link('operating', 'pretax', pre);
			link('operating', 'nonop', -c.nonop);
		}
		from = 'pretax';
		fromValue = pre;
	}

	const closed = taxAndNet(from, fromValue);
	if (closed) return closed;
	return { graph: { shape: 'standard', nodes, links, notes } };

	/* ---- 5. Tax, and net ---------------------------------------------------- */

	function taxAndNet(parentId: string, parentValue: number): Flow | undefined {
		const tax = c.tax;
		if (tax === undefined)
			return { refused: 'The filing has no tax line SEC’s figures can read, so pre-tax profit cannot be followed to net.' };
		if (off(parentValue - tax, net!))
			return {
				refused: `The lines do not add up: ${parentId === 'operating' ? 'operating' : 'pre-tax'} profit less tax is ${usd(parentValue - tax)}, against net income of ${usd(net!)}. The gap is usually minority interests, equity-method income or discontinued operations, which this view does not read, so nothing is drawn rather than an invented line.`
			};
		const derivedTax = c.computed.has('tax') ? { derived: DERIVED.tax } : {};
		const rate = c.pre !== undefined && c.pre > 0 ? tax / c.pre : parentValue > 0 ? tax / parentValue : undefined;
		const prevRate = p.tax !== undefined && p.pre !== undefined && p.pre > 0 ? p.tax / p.pre : undefined;
		const taxShare = rate !== undefined ? { share: { value: rate, of: 'rate' as const } } : {};

		if (tax >= 0 && net! >= 0) {
			add(kept('net', 'Net profit', net!, p.net));
			add({ id: 'tax', label: 'Tax', value: tax, role: 'cost', ...taxShare, ...points(rate, prevRate), ...derivedTax });
			link(parentId, 'net', net!);
			link(parentId, 'tax', tax);
		} else if (tax >= 0) {
			// Tax larger than what was left: a net loss after tax. Rare, and drawn
			// the way every other shortfall is.
			add({ id: 'tax', label: 'Tax', value: tax, role: 'cost', ...taxShare, ...derivedTax });
			link(parentId, 'tax', parentValue);
			add(deficit('shortfall', 'Net loss', -net!));
			link('shortfall', 'tax', -net!);
			return { graph: { shape: nodes.some((n) => n.id === 'nie') ? 'bank' : 'standard', nodes, links, notes, stated: statedNet() } };
		} else {
			add({ id: 'taxBenefit', label: 'Tax benefit', value: -tax, role: 'source', share: { value: -tax / rev, of: 'revenue' }, ...derivedTax });
			add(kept('net', 'Net profit', net!, p.net));
			link(parentId, 'net', parentValue);
			link('taxBenefit', 'net', -tax);
			notes.push(`A tax benefit of ${usd(-tax)} this quarter, drawn as an inflow into net profit rather than a negative cost.`);
		}
		return undefined;
	}

	function deficit(id: string, label: string, value: number): FlowNode {
		return { id, label, value, role: 'deficit' };
	}

	/** The net result an interrupted flow states in text. */
	function statedNet(): FlowNode {
		return {
			id: 'statedNet',
			label: net! < 0 ? 'Net loss' : 'Net profit',
			value: net!,
			role: 'kept',
			share: { value: net! / rev, of: 'margin' },
			...points(net! / rev, p.net !== undefined && prevRev ? p.net / prevRev : undefined)
		};
	}
}

function statementHasGross(lines: ApiIncomeLines): boolean {
	return lines.grossProfit !== undefined;
}

function grew(cur: number, prev: number | undefined): Pick<FlowNode, 'change'> {
	const g = growth(cur, prev);
	return g === undefined ? {} : { change: { value: g, unit: 'growth' } };
}

function points(cur: number | undefined, prev: number | undefined): Pick<FlowNode, 'change'> {
	return cur === undefined || prev === undefined || !Number.isFinite(prev)
		? {}
		: { change: { value: cur - prev, unit: 'points' } };
}

/* ---- Words ---------------------------------------------------------------- */

const MINUS = '−';
const whole = (x: number) => `${x < 0 ? MINUS : ''}${Math.abs(Math.round(x * 100))}`;

/** `20% margin`, `21% of revenue`, `24% tax rate`. */
export function shareText(share: FlowNode['share']): string | undefined {
	if (!share) return undefined;
	const noun = share.of === 'margin' ? 'margin' : share.of === 'rate' ? 'tax rate' : 'of revenue';
	return `${whole(share.value)}% ${noun}`;
}

/** `+26% Y/Y`, `−20pp Y/Y`. A change that rounds to nothing still says so: `0pp Y/Y`. */
export function changeText(change: FlowNode['change']): string | undefined {
	if (!change) return undefined;
	const sign = Math.round(change.value * 100) > 0 ? '+' : '';
	return `${sign}${whole(change.value)}${change.unit === 'points' ? 'pp' : '%'} Y/Y`;
}

/** `Family of Apps $17.1B · −31% Y/Y`: one segment's operating income, as the callout states it. */
export function calloutText(c: FlowCallout): string {
	const change = changeText(c.change);
	return `${c.label} ${usd(c.value)}${change ? ` · ${change}` : ''}`;
}

/** The label as drawn: the name, with an asterisk on a computed node. */
export function nameOf(node: FlowNode): string {
	return node.derived ? `${node.label}*` : node.label;
}

/** The figure as drawn. A loss node's magnitude is drawn; a stated net keeps its sign. */
export function valueText(node: FlowNode): string {
	return usd(node.value);
}

/** Breaks a name at spaces into lines of about `width` characters. */
export function wrap(text: string, width: number): string[] {
	const lines: string[] = [];
	for (const word of text.split(' ')) {
		const last = lines.length - 1;
		if (last >= 0 && lines[last].length + 1 + word.length <= width) lines[last] += ` ${word}`;
		else lines.push(word);
	}
	return lines;
}

/* ---- Layout --------------------------------------------------------------- */

export type Orientation = 'across' | 'down';

export interface LayoutOptions {
	orientation: Orientation;
	/** The box's width. The height follows from the graph. */
	width: number;
	/** Bar thickness along the flow. */
	nodeT?: number;
	/** Space between neighbouring nodes across the flow. */
	gap?: number;
	/** Label line height, and an average glyph width per line kind, in px. */
	lineHeight?: number;
	glyph?: { name: number; value: number; detail: number; callout?: number };
	/** Revenue's bar length across the flow; shrunk if the labels need the room. */
	crossLen?: number;
	/** Down only: drop `detail` nodes (the opex breakdown) — they go in a list. */
	fold?: boolean;
}

export interface LabelLine {
	text: string;
	/** `callout` is a segment's operating income under Operating profit's own lines. */
	kind: 'name' | 'value' | 'detail' | 'callout';
}

export interface PlacedLabel {
	x: number;
	y: number;
	anchor: 'start' | 'middle' | 'end';
	lines: LabelLine[];
}

export interface PlacedNode extends FlowNode {
	depth: number;
	x: number;
	y: number;
	w: number;
	h: number;
	labelBox: PlacedLabel;
}

export interface PlacedLink extends FlowLink {
	id: string;
	d: string;
	tone: 'source' | 'kept' | 'cost' | 'deficit';
	/** The column it leaves from: what an arrival is staggered by. */
	depth: number;
	/** Flow-axis start and end, for a reveal along the flow. */
	width: number;
}

export interface FlowLayout {
	orientation: Orientation;
	width: number;
	height: number;
	nodes: PlacedNode[];
	links: PlacedLink[];
	/** True when the labels need more than the width, and the box must scroll. */
	overflow: boolean;
	/**
	 * Across only: the columns are closer together than the widest label
	 * between them, so neighbouring labels would collide. The caller lays the
	 * graph out down instead — it is the width, not the device, that decides.
	 */
	crowded: boolean;
}

interface Work extends FlowNode {
	ins: FlowLink[];
	outs: FlowLink[];
	depth: number;
	/** Position across the flow, and the bar's length across it. */
	c: number;
	len: number;
	want: number;
	lines: LabelLine[];
	/** Label extent across the flow, and along it. */
	labelCross: number;
	labelFlow: number;
	placed: boolean;
}

const ORDER: Record<FlowRole, number> = { source: 0, revenue: 1, kept: 2, deficit: 3, cost: 4 };

/**
 * Places a graph in a box.
 *
 * **Across** is the desk's: columns by depth from revenue, what is kept along
 * the top of each column and costs below it, each node's children starting
 * where it sends them. Labels sit beside a terminal node, above a kept one,
 * below a cost with children, and to the left of a source — and each node's
 * footprint across the flow includes its label, so neighbours in a column are
 * spaced to keep labels apart rather than overlapping them.
 *
 * **Down** is the phone's: the same graph turned to run top to bottom, each
 * depth a row. A terminal's label sits under its bar; an interior node's label
 * beside it, because below it is where its ribbons leave. Labels carry the
 * name and the figure only — the margin and the change go in the list under
 * the chart, with the folded operating-cost breakdown — and the footprints
 * across a row are measured from those labels, so no two can collide. Within a
 * row, the kept node comes first, then whatever feeds the next row, then the
 * costs, so a ribbon never sweeps across a cost's label on its way down.
 *
 * Text is measured by an average glyph width rather than by the browser, so
 * the layout stays pure; the averages are generous for that reason.
 */
export function layout(graph: FlowGraph, options: LayoutOptions): FlowLayout {
	const down = options.orientation === 'down';
	const nodeT = options.nodeT ?? (down ? 8 : 10);
	const gap = options.gap ?? (down ? 12 : 18);
	const lh = options.lineHeight ?? 13;
	const given = options.glyph ?? { name: 6.3, value: 6, detail: 5.6 };
	const glyph = { ...given, callout: given.callout ?? given.detail };

	const keptIds = new Set(
		graph.nodes.filter((n) => !(down && options.fold && n.detail)).map((n) => n.id)
	);
	const all: Work[] = graph.nodes
		.filter((n) => keptIds.has(n.id))
		.map((n) => ({
			...n,
			ins: [],
			outs: [],
			depth: 0,
			c: 0,
			len: 0,
			want: 0,
			lines: [],
			labelCross: 0,
			labelFlow: 0,
			placed: false
		}));
	const byId = new Map(all.map((n) => [n.id, n]));
	const links = graph.links.filter((l) => byId.has(l.from) && byId.has(l.to)).map((l) => ({ ...l }));
	for (const l of links) {
		byId.get(l.from)!.outs.push(l);
		byId.get(l.to)!.ins.push(l);
	}

	// Depth: the longest path from a root. A pure source then sits one column
	// before the first node it feeds, so non-operating income lands beside
	// operating profit rather than out at the revenue column.
	const seen = new Set<string>();
	const depthOf = (n: Work): number => {
		if (seen.has(n.id)) return n.depth;
		seen.add(n.id);
		n.depth = n.ins.length ? Math.max(...n.ins.map((l) => depthOf(byId.get(l.from)!))) + 1 : 0;
		return n.depth;
	};
	all.forEach(depthOf);
	for (let pass = 0; pass < 3; pass++)
		for (const n of all)
			if (!n.ins.length && n.outs.length) n.depth = Math.min(...n.outs.map((l) => byId.get(l.to)!.depth)) - 1;
	const minDepth = Math.min(...all.map((n) => n.depth));
	all.forEach((n) => (n.depth -= minDepth));
	const cols = Math.max(...all.map((n) => n.depth)) + 1;
	const revenue = byId.get('revenue')!;

	const interior = (n: Work) => n.ins.length > 0 && n.outs.length > 0;
	const terminal = (n: Work) => n.outs.length === 0;
	const feeds = (n: Work) => n.ins.length === 0;
	/** A source or a shortfall that joins downstream of revenue. */
	const joining = (n: Work) => feeds(n) && (n.depth >= revenue.depth || n.role === 'deficit');

	// Labels, and how much room each takes on each axis.
	for (const n of all) {
		// Down, a long name takes two lines: a phone's row is three labels
		// wide at most, and "Non-operating income" on one line is a third of it.
		// Across, a segment's name takes two lines past eighteen characters:
		// its label sits left of its bar, and "Productivity and Business
		// Processes" on one line was a third of the statement's width.
		const names = down ? wrap(nameOf(n), 11) : n.detail && n.role === 'source' ? wrap(nameOf(n), 18) : [nameOf(n)];
		const lines: LabelLine[] = [
			...names.map((text) => ({ text, kind: 'name' as const })),
			{ text: valueText(n), kind: 'value' }
		];
		if (!down) {
			const share = shareText(n.share);
			const change = changeText(n.change);
			if (share) lines.push({ text: share, kind: 'detail' });
			if (change) lines.push({ text: change, kind: 'detail' });
			// The figure only, and long names on two lines: the label is centred
			// over its bar, so its width is taken from both neighbouring columns.
			// The change is in the bar's title and in the phone's list.
			for (const c of n.callout ?? [])
				for (const text of wrap(`${c.label} ${usd(c.value)}`, 24)) lines.push({ text, kind: 'callout' });
		}
		n.lines = lines;
		const wide = Math.max(...lines.map((l) => l.text.length * glyph[l.kind]));
		const tall = lines.length * lh;
		// Across: the cross axis is vertical, so a label's cross extent is its height.
		n.labelCross = down ? wide : tall;
		n.labelFlow = down ? tall : wide;
	}

	/** Where a node's label goes, by orientation and by what the node is. */
	type Side = 'before' | 'after' | 'start' | 'end' | 'beside';
	const side = (n: Work): Side => {
		if (down) {
			// Above the bar for the top row, where nothing arrives from above;
			// otherwise to its right, in the band of its own row. Ribbons run
			// between the rows and the rows are spaced (below) so that a ribbon
			// does its sideways travel under that band, not through it — a
			// label under a terminal's bar sat exactly where a ribbon to the
			// next row's costs crossed.
			if (feeds(n) && n.depth === 0) return 'before';
			return 'beside';
		}
		if (feeds(n) && !joining(n)) return 'start'; // left of a source
		if (n.id === 'revenue' && feeds(n)) return 'start';
		if (joining(n)) return 'after'; // below
		if (terminal(n)) return 'end'; // right
		if (n.role === 'cost') return 'after'; // below a cost with children
		return 'before'; // above
	};

	/** Room a node needs across the flow before its bar, and in all. */
	const lead = (n: Work) => (!down && side(n) === 'before' ? n.labelCross + 4 : 0);
	const foot = (n: Work) => {
		const s = side(n);
		if (down) return s === 'beside' ? n.len + 6 + n.labelCross : Math.max(n.len, n.labelCross);
		if (s === 'after') return n.len + 4 + n.labelCross;
		if (s === 'start' || s === 'end') return Math.max(n.len, n.labelCross);
		return n.len;
	};

	const colTotals = Array.from({ length: cols }, (_, d) =>
		all.filter((n) => n.depth === d).reduce((a, n) => a + n.value, 0)
	);
	const widest = Math.max(...colTotals);

	/** Places every node across the flow for one bar scale; returns the extent. */
	const place = (crossLen: number): number => {
		const k = crossLen / widest;
		for (const n of all) {
			n.len = Math.max(1, n.value * k);
			n.placed = false;
		}
		revenue.c = lead(revenue);
		revenue.placed = true;

		const rowOrder = (n: Work) =>
			down ? (n.role === 'kept' || n.role === 'revenue' ? 0 : feeds(n) ? 1 : 2) : 0;

		// Forward from revenue: children start where their parent sends them.
		for (let d = revenue.depth + 1; d < cols; d++) {
			const col = all.filter((n) => n.depth === d && n.ins.length);
			for (const n of col) {
				const parents = n.ins
					.map((l) => byId.get(l.from)!)
					.filter((q) => q.placed)
					.sort((a, b) => ORDER[a.role] - ORDER[b.role]);
				const main = parents[0];
				if (!main) {
					n.want = 0;
					continue;
				}
				const sibs = main.outs.map((l) => byId.get(l.to)!).sort((a, b) => ORDER[a.role] - ORDER[b.role]);
				let offset = 0;
				for (const s of sibs) {
					if (s === n) break;
					offset += s.len;
				}
				n.want = main.c + offset;
			}
			col.sort((a, b) => rowOrder(a) - rowOrder(b) || a.want - b.want || ORDER[a.role] - ORDER[b.role]);
			let floor = -Infinity;
			for (const n of col) {
				n.c = Math.max(n.want, floor + lead(n));
				n.placed = true;
				floor = n.c + foot(n) + gap;
			}
		}

		// Sources before revenue: stacked against their target, in the order it receives them.
		for (let d = revenue.depth - 1; d >= 0; d--) {
			const col = all.filter((n) => n.depth === d && !n.placed && !joining(n));
			const groups = new Map<string, Work[]>();
			for (const n of col) {
				const to = n.outs[0].to;
				groups.set(to, [...(groups.get(to) ?? []), n]);
			}
			let floor = -Infinity;
			for (const [to, group] of [...groups].sort((a, b) => byId.get(a[0])!.c - byId.get(b[0])!.c)) {
				const t = byId.get(to)!;
				const span = group.reduce((a, n) => a + foot(n), 0) + gap * (group.length - 1);
				let c = down ? Math.max(t.c, floor) : Math.max(t.c + t.len / 2 - span / 2, floor);
				for (const n of group) {
					n.c = c;
					n.placed = true;
					c += foot(n) + gap;
				}
				floor = c;
			}
		}

		// Joining sources and shortfalls: straight after the kept node of their
		// column, ahead of its costs, which move along to make room. Below the
		// costs, non-operating income's ribbon had to climb across the whole
		// operating-cost fan to reach pre-tax; beside the kept node it runs
		// level, and a shortfall sits between what was kept and what it failed
		// to cover.
		for (const n of all)
			if (!n.placed && !down && n.role === 'deficit') {
				// Across, a shortfall goes under the column instead: between gross
				// profit and a cost of revenue that is most of revenue, it pushed
				// that ribbon into a dive. Down, the row order above keeps it.
				const peers = all.filter((m) => m.depth === n.depth && m.placed && m !== n);
				const t = byId.get(n.outs[0].to)!;
				const bottom = peers.length ? Math.max(...peers.map((m) => m.c + foot(m))) : 0;
				n.c = Math.max(bottom + gap, t.c + t.len);
				n.placed = true;
			}
		for (const n of all)
			if (!n.placed) {
				const peers = all.filter((m) => m.depth === n.depth && m.placed && m !== n);
				const keptPeers = peers.filter((m) => m.role === 'kept' || m.role === 'revenue');
				const after = keptPeers.length ? Math.max(...keptPeers.map((m) => m.c + foot(m))) + gap : 0;
				n.c = after + lead(n);
				n.placed = true;
				let floor = n.c + foot(n) + gap;
				for (const m of peers.filter((m) => !keptPeers.includes(m)).sort((a, b) => a.c - b.c)) {
					if (m.c < floor + lead(m)) m.c = floor + lead(m);
					floor = m.c + foot(m) + gap;
				}
			}

		const lo = Math.min(...all.map((n) => n.c - lead(n)));
		all.forEach((n) => (n.c -= lo));
		return Math.max(...all.map((n) => n.c + foot(n)));
	};

	// Down, the row must fit the phone: shrink the bars until the labels fit,
	// and if they cannot, the box scrolls — deliberately, and says so.
	let crossLen = options.crossLen ?? (down ? 150 : 340);
	let extent = place(crossLen);
	let overflow = false;
	if (down) {
		for (let i = 0; i < 8 && extent > options.width && crossLen > 60; i++) {
			crossLen = Math.max(60, crossLen * 0.85);
			extent = place(crossLen);
		}
		overflow = extent > options.width + 0.5;
	}

	// Link ends, ordered by the far end's position so ribbons do not cross.
	const k = crossLen / widest;
	const ends = new Map<FlowLink, { s: number; t: number }>();
	for (const n of all) {
		let o = 0;
		for (const l of [...n.outs].sort((a, b) => byId.get(a.to)!.c - byId.get(b.to)!.c)) {
			ends.set(l, { s: n.c + o, t: 0 });
			o += l.value * k;
		}
	}
	for (const n of all) {
		let o = 0;
		for (const l of [...n.ins].sort((a, b) => byId.get(a.from)!.c - byId.get(b.from)!.c)) {
			ends.get(l)!.t = n.c + o;
			o += l.value * k;
		}
	}

	// The flow axis.
	let flowAt: (d: number) => number;
	let crossPad: number;
	let crowded = false;
	let size: { width: number; height: number };
	if (down) {
		const before = Math.max(0, ...all.filter((n) => side(n) === 'before').map((n) => n.labelFlow + 4));
		const band = Math.max(0, ...all.filter((n) => side(n) === 'beside').map((n) => n.labelFlow));
		// A ribbon's S-curve crosses most of its sideways distance around the
		// middle of the gap, so the gap is twice the tallest label band.
		const step = nodeT + 2 * band + 8;
		const below = band;
		flowAt = (d) => before + d * step;
		crossPad = 0; // flush left: the kept stem is the left edge
		size = { width: overflow ? Math.ceil(extent) : options.width, height: before + (cols - 1) * step + nodeT + below + 4 };
	} else {
		const startPad = Math.max(0, ...all.filter((n) => side(n) === 'start').map((n) => n.labelFlow + 10));
		const endPad = Math.max(0, ...all.filter((n) => side(n) === 'end').map((n) => n.labelFlow + 10));
		// A column of segments before revenue needs only the room its ribbons
		// and the labels beside it take, so its gap is that and no more; the
		// statement's own columns share what is left, and keep the width they
		// had without a segment column. Taken evenly, two segment columns cost
		// every gap a fifth of its width and set the cost labels into each other.
		const span = options.width - startPad - endPad - nodeT;
		const gaps: number[] = [];
		for (let d = 0; d < revenue.depth; d++) {
			const here = all.filter((n) => n.depth === d);
			if (!here.length || !here.every((n) => n.detail && n.role === 'source')) break;
			const beside = all.filter((n) => n.depth === d + 1 && side(n) === 'start');
			gaps.push(Math.max(SOURCE_GAP, ...beside.map((n) => n.labelFlow + 34)));
		}
		const fixed = gaps.reduce((a, g) => a + g, 0);
		const rest = cols - 1 - gaps.length;
		let step = rest > 0 ? (span - fixed) / rest : 0;
		if (gaps.length && step < Math.max(...gaps)) {
			gaps.length = 0;
			step = span / Math.max(1, cols - 1);
		}
		const offsets = gaps.reduce<number[]>((a, g) => [...a, a[a.length - 1] + g], [0]);
		flowAt = (d) =>
			startPad + (d < offsets.length ? offsets[d] : offsets[offsets.length - 1] + (d - offsets.length + 1) * step);
		crossPad = 4;
		size = { width: options.width, height: extent + crossPad * 2 };
	}

	const toXY = (f: number, c: number): [number, number] => (down ? [c + crossPad, f] : [f, c + crossPad]);

	const nodes: PlacedNode[] = all.map((n) => {
		const f = flowAt(n.depth);
		const [x, y] = toXY(f, n.c);
		const [w, h] = down ? [n.len, nodeT] : [nodeT, n.len];
		const s = side(n);
		let label: PlacedLabel;
		if (down) {
			if (s === 'before') label = { x, y: y - 4 - (n.lines.length - 1) * lh - 3, anchor: 'start', lines: n.lines };
			else if (s === 'after') label = { x, y: y + h + lh, anchor: 'start', lines: n.lines };
			else label = { x: x + w + 6, y: y + lh - 3, anchor: 'start', lines: n.lines };
		} else if (s === 'start' || s === 'end') {
			// Centred on the bar when the bar is the taller; otherwise from its
			// top, so a label never reaches up into the footprint of the node
			// above, which is what the footprint was measured to keep clear.
			const top = y + Math.max(0, (h - n.lines.length * lh) / 2);
			label = { x: s === 'start' ? x - 8 : x + w + 8, y: top + lh - 3, anchor: s === 'start' ? 'end' : 'start', lines: n.lines };
		}
		else if (s === 'after' && !joining(n))
			// A cost with children: below the bar and to its left, under the
			// ribbons arriving rather than across the ones fanning out.
			label = { x: x + w, y: y + h + 4 + lh - 3, anchor: 'end', lines: n.lines };
		else if (s === 'after' && n.role === 'source')
			// A joining source: below the bar and to its right, under its own
			// ribbon as it rises to its target, clear of the ones arriving below-left.
			label = { x, y: y + h + 4 + lh - 3, anchor: 'start', lines: n.lines };
		else if (s === 'after') label = { x: x + w / 2, y: y + h + 4 + lh - 3, anchor: 'middle', lines: n.lines };
		else label = { x: x + w / 2, y: y - 4 - (n.lines.length - 1) * lh - 3, anchor: 'middle', lines: n.lines };
		if (!down && label.anchor === 'middle' && n.depth === 0) label = { ...label, x, anchor: 'start' };
		const { ins: _i, outs: _o, c: _c, len: _l, want: _w, lines: _li, labelCross: _lc, labelFlow: _lf, placed: _p, ...node } = n;
		return { ...node, x, y, w, h, labelBox: label };
	});

	// Across, the columns can be too close for the labels between them; that
	// is measured on the placed boxes, by the same glyph estimate, rather
	// than guessed from the width — a label only collides with one beside it.
	if (!down) {
		type Box = { id: string; x: number; y: number; w: number; h: number };
		const boxOf = (n: PlacedNode): Box => {
			const w = n.labelBox.lines.reduce((a, l) => Math.max(a, l.text.length * glyph[l.kind]), 0);
			const x0 = n.labelBox.anchor === 'start' ? n.labelBox.x : n.labelBox.anchor === 'end' ? n.labelBox.x - w : n.labelBox.x - w / 2;
			return { id: n.id, x: x0, y: n.labelBox.y - lh + 3, w, h: n.labelBox.lines.length * lh };
		};
		const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
		const hits = (boxes: Box[]) =>
			boxes.filter(
				(a, i) => boxes.some((b, j) => j !== i && meet(a, b)) || nodes.some((n) => n.id !== a.id && meet(a, n))
			);
		// A terminal's label is centred on a tall bar; where that sets it into
		// a neighbour's, it moves up to the bar's top, which the footprint
		// already keeps clear — a segment column narrows the gaps enough for a
		// cost of revenue's label to reach operating expenses' below it.
		for (const a of hits(nodes.map(boxOf))) {
			const n = nodes.find((m) => m.id === a.id)!;
			if (side(byId.get(n.id)!) !== 'end') continue;
			const top = n.y + lh - 3;
			if (n.labelBox.y > top) n.labelBox = { ...n.labelBox, y: top };
		}
		crowded = hits(nodes.map(boxOf)).length > 0;
	}

	const placedLinks: PlacedLink[] = links.map((l) => {
		const from = byId.get(l.from)!;
		const to = byId.get(l.to)!;
		const { s, t } = ends.get(l)!;
		const w = l.value * k;
		const f0 = flowAt(from.depth) + nodeT;
		const f1 = flowAt(to.depth);
		// Across, the curve turns at the middle of the gap. Down, it drops
		// straight first and turns in the lower part, under the band where
		// the row above keeps its labels beside the bars.
		const m = down ? f0 + 0.72 * (f1 - f0) : (f0 + f1) / 2;
		const pt = (f: number, c: number) => toXY(f, c).map((v) => v.toFixed(1)).join(',');
		const d =
			`M${pt(f0, s)} C${pt(m, s)} ${pt(m, t)} ${pt(f1, t)} ` +
			`L${pt(f1, t + w)} C${pt(m, t + w)} ${pt(m, s + w)} ${pt(f0, s + w)} Z`;
		const tone: PlacedLink['tone'] =
			from.role === 'deficit' ? 'deficit' : to.role === 'cost' ? 'cost' : from.role === 'source' ? 'source' : 'kept';
		return { ...l, id: `${l.from}>${l.to}`, d, tone, depth: from.depth, width: f1 - f0 };
	});

	return { orientation: options.orientation, ...size, nodes, links: placedLinks, overflow, crowded };
}
