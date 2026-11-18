/**
 * Where a filed quarter's revenue came from: the column the Flow view draws
 * to the left of Revenue, and the operating income it calls out beside
 * Operating profit.
 *
 * `companyfacts` carries no breakdowns, so these are read out of the filing's
 * own XBRL instance (`server/xbrl.ts`), as facts with *dimensions*: META's
 * revenue under `StatementBusinessSegmentsAxis = FamilyOfAppsMember`, or
 * under that and `ProductOrServiceAxis = AdvertisingMember` at once. A filing
 * carries several breakdowns of the same revenue — by segment, by product, by
 * country — and they overlap, so the work here is choosing one and refusing
 * the rest. The rule, in order:
 *
 * 1. **The reported business segments**, when they sum to revenue within half
 *    a percent (`BALANCE`). GOOGL's three miss by 0.09% — hedging gains it
 *    keeps outside them — and are drawn; a filer whose segments include
 *    intersegment sales overshoots, and is not: DIS's three come to 2% more
 *    than its revenue, and the eliminations that close the gap are a negative
 *    member no ribbon can draw.
 * 2. **Products nest inside a segment only where the filing nests them**:
 *    a fact on both axes at once, as META's Advertising inside Family of Apps.
 *    A product split filed on its own axis is never assigned to a segment.
 * 3. **A filer whose segments are only regions draws its products**, when they
 *    sum to revenue — Apple's Americas, Europe and Greater China say less than
 *    iPhone against Services. The owner's call, October 2026. The segments'
 *    operating income is still the regions', because that is what is filed.
 * 4. **Otherwise no column**, with the reason: no segments, one segment, or
 *    segments that do not sum. Never an "Other" to make them balance — the
 *    same refusal `incomeFlow.ts` makes about lines (`design/README.md`,
 *    rule 2).
 *
 * Banks do not reach here: their shape is drawn without a segment column and
 * the server does not read their (13 MB) instances.
 *
 * ## Choosing among overlapping members
 *
 * A product axis is usually a tree flattened into one list — Apple's Products
 * and Services, *and* iPhone, Mac, iPad and Wearables that make up Products.
 * Which members are a partition is in the presentation linkbase, a further
 * request; the arithmetic says it as well. So the parts drawn are the
 * **largest set of members that sums to the whole**, which is the finest
 * breakdown the filing states — and if two different sets of that size both
 * sum, the filing has not said which it means and nothing is drawn. A member
 * with a negative value (Visa's client incentives) cannot be a ribbon, so a
 * split that needs one is not drawn either.
 *
 * ## Which quarter
 *
 * The statement's own: the facts whose period is its quarter, and the
 * year-ago comparative in the same filing. A fiscal Q4 statement is a 10-K's
 * year less the third quarter's nine months, and so is every segment figure
 * here, from the same two filings — `derived` says so.
 *
 * Pure. The server hands this the instance's facts and caches what it returns.
 */

import type {
	ApiIncomeSegments,
	ApiIncomeStatement,
	ApiRevenueSegment,
	ApiSegmentFigure,
	ApiSegmentsAbsence
} from '$lib/data/api';
import { usd } from './format';
import { CONCEPTS } from './incomeStatement';

/** One fact out of a filing's instance: a concept, a period, a value, a breakdown. */
export interface DimFact {
	concept: string;
	start: string;
	end: string;
	value: number;
	/** Axis local name → member as written, `meta:FamilyOfAppsMember`. */
	dims: Record<string, string>;
}

export const SEGMENT_AXIS = 'StatementBusinessSegmentsAxis';
export const PRODUCT_AXIS = 'ProductOrServiceAxis';
const CONSOLIDATION_AXIS = 'ConsolidationItemsAxis';

/** The concepts read out of an instance: every revenue concept, and operating income. */
export const SEGMENT_CONCEPTS: readonly string[] = [...CONCEPTS.revenue, 'OperatingIncomeLoss'];

/** Parts within this share of their whole sum to it. */
export const BALANCE = 0.005;

/** More candidate members than this and the search for a partition is not attempted. */
const MAX_MEMBERS = 22;

const local = (qname: string) => qname.slice(qname.indexOf(':') + 1);

/**
 * `ConsolidationItemsAxis = OperatingSegmentsMember` is how filers after ASU
 * 2023-07 mark a figure as the segment's own — NVDA and AAPL tag every
 * segment fact with it, META none. It says nothing a reader needs, so a fact
 * with it and one without are the same breakdown. Any *other* consolidation
 * member — eliminations, corporate, reconciling items — is not a segment's
 * figure, and the fact is not read.
 */
const isOperatingSegments = (axis: string, member: string) =>
	axis === CONSOLIDATION_AXIS && local(member) === 'OperatingSegmentsMember';

/**
 * Whether an instance fact is a breakdown this module reads: by segment, by
 * product, or both, and by nothing else. What the server keeps of a 13 MB
 * document is decided here.
 */
export function isSegmentBreakdown(dims: Record<string, string>): boolean {
	const axes = Object.keys(dims).filter((a) => !isOperatingSegments(a, dims[a]));
	return axes.length > 0 && axes.every((a) => a === SEGMENT_AXIS || a === PRODUCT_AXIS);
}

/** A breakdown's identity: its segment and product, whatever else it carried. */
function keyOf(dims: Record<string, string>): string | undefined {
	if (!isSegmentBreakdown(dims)) return undefined;
	return `${dims[SEGMENT_AXIS] ?? ''}|${dims[PRODUCT_AXIS] ?? ''}`;
}

/* ---- Periods ------------------------------------------------------------- */

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const span = (f: DimFact) => days(f.start, f.end);
const near = (a: string, b: string, slack: number) => Math.abs(days(a, b)) <= slack;

/** A figure for one quarter, and whether it was year less nine months. */
interface At {
	value: number;
	derived: boolean;
}

/**
 * One breakdown's value for the quarter `start`…`end`: filed directly, or —
 * for a fiscal Q4 — a year ending there less the nine months that start
 * with it. Both halves must be filed; one alone gives nothing.
 */
function quarterValue(facts: DimFact[], start: string, end: string): At | undefined {
	const direct = facts.find((f) => near(f.end, end, 3) && near(f.start, start, 3) && span(f) >= 80 && span(f) <= 100);
	if (direct) return { value: direct.value, derived: false };
	const year = facts.find((f) => near(f.end, end, 3) && span(f) >= 350 && span(f) <= 380);
	if (!year) return undefined;
	const nine = facts.find((f) => near(f.start, year.start, 5) && span(f) >= 260 && span(f) <= 285);
	if (!nine) return undefined;
	return { value: year.value - nine.value, derived: true };
}

/** The facts of a filing, indexed by concept and breakdown. */
class Book {
	private byKey = new Map<string, DimFact[]>();

	constructor(facts: readonly DimFact[]) {
		for (const f of facts) {
			const key = keyOf(f.dims);
			if (key === undefined) continue;
			const k = `${f.concept}#${key}`;
			this.byKey.set(k, [...(this.byKey.get(k) ?? []), f]);
		}
	}

	at(concept: string, segment: string | undefined, product: string | undefined, start: string, end: string): At | undefined {
		const facts = this.byKey.get(`${concept}#${segment ?? ''}|${product ?? ''}`);
		return facts ? quarterValue(facts, start, end) : undefined;
	}

	/** Every member on `axis` that has a fact under `concept` with exactly this breakdown. */
	members(concept: string, axis: 'segment' | 'product', within?: string): string[] {
		const out: string[] = [];
		for (const k of this.byKey.keys()) {
			const [c, key] = k.split('#');
			if (c !== concept) continue;
			const [seg, prod] = key.split('|');
			if (axis === 'segment' && seg && !prod) out.push(seg);
			if (axis === 'product' && prod && seg === (within ?? '')) out.push(prod);
		}
		return out;
	}
}

/* ---- Names ----------------------------------------------------------------- */

const SMALL = new Set(['and', 'of', 'the', 'for', 'in', 'on', 'to', 'a', 'an', 'or']);

/**
 * A member's name read off its QName, for when the filer's label is not to
 * hand: `meta:FamilyOfAppsMember` → `Family of Apps`,
 * `nvda:ComputeAndNetworkingSegmentMember` → `Compute and Networking`.
 */
export function nameOfMember(member: string): string {
	const words = local(member)
		.replace(/Member$/, '')
		.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.split(' ')
		.filter(Boolean);
	return tidy(words.map((w, i) => (i > 0 && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w)).join(' '));
}

/** `North America Segment` → `North America`: the column already says segment. */
const tidy = (label: string) => label.replace(/\s+segments?$/i, '').trim() || label;

/**
 * Words a region's name is made of. A segment is regional when every word of
 * its name is one of these or a connective: `Americas`, `Rest of Asia
 * Pacific`, `Europe, Middle East and Africa`. AMZN's `International` is
 * regional too, but its `Amazon Web Services` is not, so AMZN's segments
 * are drawn as segments.
 */
const REGION = new Set(
	(
		'americas america north south latin central europe european emea asia pacific apac apj greater china japan ' +
		'international domestic united states us usa u.s. uk kingdom canada mexico middle east africa india korea ' +
		'taiwan germany france brazil australia world countries foreign worldwide emerging markets hong kong'
	).split(' ')
);
const FILLER = new Set(['and', 'of', 'the', 'rest', 'other', 'segment', 'segments', 'region', 'regions', 'operations', 'excluding', '&']);

export function isRegion(name: string): boolean {
	const words = name
		.toLowerCase()
		.split(/[\s,/]+|(?<=\w)-(?=\w)/)
		.filter(Boolean);
	const meaningful = words.filter((w) => !FILLER.has(w));
	return meaningful.length > 0 && meaningful.every((w) => REGION.has(w));
}

/* ---- Partitions ------------------------------------------------------------ */

interface Candidate {
	member: string;
	value: number;
}

/**
 * The largest set of members that sums to `whole` within `BALANCE` — or
 * nothing, when no set of two or more does, when a member needed is not
 * positive, or when two different sets of the largest size both do, which
 * means the filing has not said which breakdown it is.
 */
export function partition(candidates: readonly Candidate[], whole: number): Candidate[] | undefined {
	const pool = candidates.filter((c) => c.value > 0).sort((a, b) => b.value - a.value);
	if (pool.length < 2 || pool.length > MAX_MEMBERS || whole <= 0) return undefined;
	const tol = BALANCE * whole;
	const suffix = pool.map((_, i) => pool.slice(i).reduce((a, c) => a + c.value, 0));

	let best: number[][] = [];
	const chosen: number[] = [];
	const walk = (i: number, sum: number) => {
		if (Math.abs(sum - whole) <= tol && chosen.length >= 2) {
			if (!best.length || chosen.length > best[0].length) best = [[...chosen]];
			else if (chosen.length === best[0].length) best.push([...chosen]);
		}
		if (i >= pool.length) return;
		if (sum + suffix[i] < whole - tol) return; // the rest cannot reach it
		if (sum + pool[i].value <= whole + tol) {
			chosen.push(i);
			walk(i + 1, sum + pool[i].value);
			chosen.pop();
		}
		walk(i + 1, sum);
	};
	walk(0, 0);
	if (best.length !== 1) return undefined;
	// In the filing's order, which is the order the filer reads them in.
	const picked = new Set(best[0].map((i) => pool[i]));
	return candidates.filter((c) => picked.has(c));
}

/* ---- The selection --------------------------------------------------------- */

export type SegmentRead = { segments: ApiIncomeSegments; absent?: undefined } | { segments?: undefined; absent: ApiSegmentsAbsence };

/**
 * The statement's revenue broken down by the rule above, or why it is not.
 *
 * Labels are read off the members here; `withLabels` puts the filer's own on
 * once the server has them, which it asks for only when there is a column to
 * name.
 */
export function segmentsOf(statement: ApiIncomeStatement, facts: readonly DimFact[]): SegmentRead {
	const revenue = statement.lines.revenue;
	if (revenue === undefined || revenue <= 0) return { absent: { reason: 'none' } };
	const book = new Book(facts);
	const prev = statement.prev;
	let derived = false;

	/** A breakdown's current and year-ago figures. */
	const figure = (concept: string, segment?: string, product?: string): ApiSegmentFigure | undefined => {
		const cur = book.at(concept, segment, product, statement.start, statement.period);
		if (!cur) return undefined;
		derived ||= cur.derived;
		const before = prev ? book.at(concept, segment, product, prev.start, prev.period) : undefined;
		const member = (product ?? segment)!;
		return { member, label: nameOfMember(member), value: cur.value, ...(before ? { prev: before.value } : {}) };
	};
	const sum = (xs: { value: number }[]) => xs.reduce((a, x) => a + x.value, 0);
	const balances = (xs: { value: number }[], whole: number) => Math.abs(sum(xs) - whole) <= BALANCE * whole;

	// 1. The reported segments: the first revenue concept under which they sum.
	let segments: { concept: string; items: ApiSegmentFigure[] } | undefined;
	let unbalanced: { sum: number } | undefined;
	let single = false;
	for (const concept of CONCEPTS.revenue) {
		// A member below zero is not a segment but the eliminations between them
		// (DIS files one on the segment axis): it cannot be a ribbon, and what
		// the segments sum to is asked without it.
		const items = book
			.members(concept, 'segment')
			.map((m) => figure(concept, m))
			.filter((f): f is ApiSegmentFigure => f !== undefined && f.value > 0);
		if (items.length === 1) single = true;
		if (items.length < 2) continue;
		if (balances(items, revenue)) {
			segments = { concept, items };
			break;
		}
		unbalanced ??= { sum: sum(items) };
	}

	if (!segments) {
		if (unbalanced) return { absent: { reason: 'unbalanced', sum: unbalanced.sum, revenue } };
		return { absent: { reason: single ? 'single' : 'none' } };
	}

	const operating = (() => {
		const items = segments.items.map((s) => figure('OperatingIncomeLoss', s.member));
		return items.every((i) => i !== undefined) ? (items as ApiSegmentFigure[]) : undefined;
	})();

	// 3. Regions only: the products instead, when they are a partition of revenue.
	if (segments.items.every((s) => isRegion(nameOfMember(s.member)))) {
		const concepts = [segments.concept, ...CONCEPTS.revenue.filter((c) => c !== segments.concept)];
		for (const concept of concepts) {
			const candidates = book
				.members(concept, 'product')
				.map((m) => figure(concept, undefined, m))
				.filter((f): f is ApiSegmentFigure => f !== undefined);
			const parts = partition(candidates, revenue) as ApiSegmentFigure[] | undefined;
			if (parts)
				return {
					segments: { by: 'product', revenue: parts, ...(operating ? { operating } : {}), derived }
				};
		}
	}

	// 2. Each segment, with the parts the filing nests inside it.
	const items: ApiRevenueSegment[] = segments.items.map((s) => {
		const candidates = book
			.members(segments!.concept, 'product', s.member)
			.map((p) => figure(segments!.concept, s.member, p))
			.filter((f): f is ApiSegmentFigure => f !== undefined);
		const parts = partition(candidates, s.value) as ApiSegmentFigure[] | undefined;
		return parts ? { ...s, parts } : s;
	});
	return { segments: { by: 'segment', revenue: items, ...(operating ? { operating } : {}), derived } };
}

/** Every member a column names, for the label read. */
export function membersOf(segments: ApiIncomeSegments): string[] {
	return [
		...segments.revenue.flatMap((s) => [s.member, ...(s.parts ?? []).map((p) => p.member)]),
		...(segments.operating ?? []).map((s) => s.member)
	];
}

/** The filer's own names, where its label linkbase has them. */
export function withLabels(segments: ApiIncomeSegments, labels: Record<string, string>): ApiIncomeSegments {
	const name = <T extends ApiSegmentFigure>(f: T): T => (labels[f.member] ? { ...f, label: tidy(labels[f.member]) } : f);
	return {
		...segments,
		revenue: segments.revenue.map((s) => ({ ...name(s), ...(s.parts ? { parts: s.parts.map(name) } : {}) })),
		...(segments.operating ? { operating: segments.operating.map(name) } : {})
	};
}

/* ---- Words ------------------------------------------------------------------- */

/**
 * `Apple` from `Apple Inc.`, for a caption. A name SEC writes in capitals
 * (`NVIDIA CORP`) is left to the ticker, which reads better than a shout.
 */
export function shortFiler(filer: string | undefined, symbol: string): string {
	const name = (filer ?? '')
		// EDGAR's conformed names can end on the state of incorporation: `Rivian Automotive, Inc. / DE`.
		.replace(/\s*\/\s*[A-Z]{2}\/?$/, '')
		.replace(/[,.]?\s+(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|n\.?v|s\.?a|ag|holdings?|group)\.?$/i, '')
		.replace(/[,.]?\s+(inc|corp|co)\.?$/i, '')
		// `Chase & Co` loses its `Co`, and so its ampersand.
		.replace(/\s*&$/, '')
		.trim();
	if (!name || (name === name.toUpperCase() && /[A-Z]{2}/.test(name) && name.length > 5)) return symbol;
	return name;
}

/** What the column is split by, for the caption. */
export function segmentCaption(segments: ApiIncomeSegments, filer: string): string {
	return segments.by === 'product' ? `By product · ${filer} reports its segments by region` : 'By segment';
}

/** Why there is no segment column, as the panel says it. */
export function segmentNote(absent: ApiSegmentsAbsence, filer: string): string {
	switch (absent.reason) {
		case 'none':
			return 'No segments in this filing, so the flow starts at revenue.';
		case 'single':
			return `${filer} reports one segment, which is the whole company, so the flow starts at revenue.`;
		case 'unbalanced':
			return `Segments don’t sum to revenue (${usd(absent.sum)} against ${usd(absent.revenue)}), so no segment column is drawn rather than an “Other” nobody filed.`;
		case 'too-large':
			return `The filing’s XBRL is ${Math.round(absent.bytes / 1e6)} MB, more than the ${Math.round(absent.limit / 1e6)} MB this view reads, so its segments are not drawn.`;
		case 'failed':
			return `The segments could not be read (${absent.message}), so the flow starts at revenue. They are asked for again in a few minutes.`;
	}
}

/**
 * The segments' operating income against the company's, when they differ:
 * costs the filer keeps outside its segments (Apple's research and
 * development, GOOGL's Alphabet-level costs). Stated, not drawn.
 */
export function operatingNote(segments: ApiIncomeSegments, operatingIncome: number | undefined, revenue: number): string | undefined {
	if (!segments.operating || operatingIncome === undefined) return undefined;
	const total = segments.operating.reduce((a, s) => a + s.value, 0);
	if (Math.abs(total - operatingIncome) <= BALANCE * revenue) return undefined;
	return `The segments’ operating income sums to ${usd(total)} against ${usd(operatingIncome)} for the company: the filer reports the difference outside its segments.`;
}
