/**
 * The facts a filing's XBRL instance carries for a few concepts, and the
 * filer's own names for the members they are broken down by — and nothing
 * else.
 *
 * `companyfacts` omits every dimensional fact, so a segment's revenue is only
 * in the filing itself: the instance document EDGAR extracts from the inline
 * 10-Q (`*_htm.xml`), 1–13 MB of XML. An XML library would be the first
 * dependency of its kind here, for a document whose structure is generated
 * by a filing agent and is the same few elements every time:
 *
 * - **contexts** — `<context id>` with a period (`startDate`/`endDate`, or an
 *   `instant`) and, under `<segment>`, zero or more `explicitMember`s, each an
 *   axis and a member;
 * - **units** — `<unit id>` with a `measure`; the one read here is
 *   `iso4217:USD`;
 * - **facts** — `<prefix:Concept contextRef unitRef …>value</prefix:Concept>`.
 *
 * So the facts are matched directly, by a pattern naming only the concepts
 * asked for: on JPM's 13 MB instance that is one pass over the text that skips
 * everything else at the speed of a string search, where a DOM would build a
 * tree of every element to answer about a few dozen. Measured on 28 October
 * 2026, downloaded through `upstream` and parsed in a fresh process: META's
 * 1.2 MB 10-Q in 4 ms; JPM's 13 MB 10-Q in 35 ms, 48 MB of RSS at its peak;
 * Citigroup's 19 MB 10-K, the largest instance found, in 59 ms and 69 MB —
 * the text held twice for a moment, as the bytes read and as the string.
 *
 * What is deliberately not read: typed members (a context that carries one is
 * skipped — its member is a value, not a name, and no segment is filed that
 * way), facts in any unit but US dollars, `xsi:nil` facts, and footnotes.
 *
 * The label linkbase is read the same way: `loc` → `labelArc` → `label`,
 * resolved for the members asked for and no others.
 *
 * Pure: text in, values out. The caller fetches, caps the size and caches.
 */

/** One fact: a concept's value for one period, broken down by zero or more axes. */
export interface InstanceFact {
	/** The concept's local name — `Revenues`, `OperatingIncomeLoss`. */
	concept: string;
	start: string;
	end: string;
	value: number;
	/** Axis local name → member as written, `meta:FamilyOfAppsMember`. */
	dims: Record<string, string>;
}

interface Context {
	start?: string;
	end?: string;
	dims: Record<string, string>;
	typed: boolean;
}

const US_GAAP = /^http:\/\/fasb\.org\/us-gaap\/\d{4}/;

/** `xmlns:prefix="uri"` declarations on the root, prefix by URI. */
function prefixesOf(xml: string): Map<string, string> {
	const head = xml.slice(0, xml.indexOf('>', xml.search(/<(?:[\w-]+:)?xbrl[\s>]/)) + 1);
	const out = new Map<string, string>();
	for (const m of head.matchAll(/xmlns:([\w-]+)="([^"]+)"/g)) out.set(m[2], m[1]);
	return out;
}

const localName = (qname: string) => qname.slice(qname.indexOf(':') + 1);

/** Every context, by id. An instant's has neither date; the caller keeps durations. */
function contextsOf(xml: string): Map<string, Context> {
	const out = new Map<string, Context>();
	const re = /<(?:[\w-]+:)?context\b[^>]*?\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?context>/g;
	for (const m of xml.matchAll(re)) {
		const body = m[2];
		const dims: Record<string, string> = {};
		for (const d of body.matchAll(/<(?:[\w-]+:)?explicitMember\b[^>]*?\bdimension="([^"]+)"[^>]*>\s*([^<\s]+)\s*</g))
			dims[localName(d[1])] = d[2];
		out.set(m[1], {
			start: body.match(/<(?:[\w-]+:)?startDate>\s*([\d-]+)/)?.[1],
			end: body.match(/<(?:[\w-]+:)?endDate>\s*([\d-]+)/)?.[1],
			dims,
			typed: /typedMember\b/.test(body)
		});
	}
	return out;
}

/** The ids of every unit that is plain US dollars. */
function dollarsOf(xml: string): Set<string> {
	const out = new Set<string>();
	const re = /<(?:[\w-]+:)?unit\b[^>]*?\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?unit>/g;
	for (const m of xml.matchAll(re)) {
		const measures = [...m[2].matchAll(/<(?:[\w-]+:)?measure>\s*([^<\s]+)\s*</g)].map((x) => x[1]);
		if (measures.length === 1 && /^[\w-]+:USD$/.test(measures[0])) out.add(m[1]);
	}
	return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Duration facts in US dollars for the given us-gaap concepts.
 *
 * `keep` sees each fact's breakdown and decides whether it is wanted, so the
 * caller's reduction is decided once, where the reason for it lives, and an
 * instance's thousands of irrelevant breakdowns are never materialised.
 * The same figure is often tagged twice in an inline filing (once in the
 * statement, once in a note); duplicates are dropped.
 */
export function instanceFacts(
	xml: string,
	concepts: readonly string[],
	keep: (dims: Record<string, string>) => boolean = () => true
): InstanceFact[] {
	const gaap = [...prefixesOf(xml)].find(([uri]) => US_GAAP.test(uri))?.[1];
	if (!gaap || !concepts.length) return [];
	const contexts = contextsOf(xml);
	const usd = dollarsOf(xml);

	const names = concepts.map(escape).join('|');
	const re = new RegExp(`<${escape(gaap)}:(${names})\\b([^>]*?)(?:/>|>([^<]*)</${escape(gaap)}:\\1>)`, 'g');
	const out: InstanceFact[] = [];
	const seen = new Set<string>();
	for (const m of xml.matchAll(re)) {
		const [, concept, attrs, text] = m;
		if (text === undefined) continue; // self-closing: nil
		const ctxId = attrs.match(/\bcontextRef="([^"]+)"/)?.[1];
		const unit = attrs.match(/\bunitRef="([^"]+)"/)?.[1];
		if (!ctxId || !unit || !usd.has(unit)) continue;
		const ctx = contexts.get(ctxId);
		if (!ctx?.start || !ctx.end || ctx.typed) continue;
		const value = Number(text.trim());
		if (!text.trim() || !Number.isFinite(value)) continue;
		if (!keep(ctx.dims)) continue;
		const key = `${concept}|${ctxId}`;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push({ concept, start: ctx.start, end: ctx.end, value, dims: { ...ctx.dims } });
	}
	return out;
}

/** XML's five entities and numeric references; a label is text, not markup. */
function decode(s: string): string {
	return s
		.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
		.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, '&');
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${escape(name)}="([^"]*)"`))?.[1];

/** Label roles, the shortest first: a terse label is the name the filer prints in a table. */
const ROLES = ['terseLabel', 'label'];

/**
 * The filer's label for each member asked for, by the member as the instance
 * writes it (`aapl:IPhoneMember` → `iPhone`).
 *
 * A label linkbase points at an element by its schema id, which by
 * convention is the QName with an underscore (`aapl_IPhoneMember`); a member
 * of the standard taxonomy is labelled only if the filer relabelled it.
 * The terse label is preferred, then the standard one, and the trailing
 * ` [Member]` every standard member label carries is dropped. A member the
 * linkbase does not label is left out, and the caller names it from its QName.
 *
 * Works on a `_lab.xml` and on a schema with the linkbase embedded in it —
 * the layout some filing agents use — alike, because both are the same
 * elements.
 */
export function memberLabels(xml: string, members: readonly string[]): Record<string, string> {
	const wanted = new Map<string, string>();
	for (const m of members) wanted.set(m.replace(':', '_'), m);
	if (!wanted.size) return {};

	// loc label → member.
	const locs = new Map<string, string>();
	for (const m of xml.matchAll(/<(?:[\w-]+:)?loc\b[^>]*>/g)) {
		const href = attr(m[0], 'xlink:href');
		const label = attr(m[0], 'xlink:label');
		const id = href?.slice(href.indexOf('#') + 1);
		if (id && label && wanted.has(id)) locs.set(label, wanted.get(id)!);
	}
	if (!locs.size) return {};

	// Arcs from a wanted loc → the label resources they name.
	const arcs = new Map<string, string[]>();
	for (const m of xml.matchAll(/<(?:[\w-]+:)?labelArc\b[^>]*>/g)) {
		const from = attr(m[0], 'xlink:from');
		const to = attr(m[0], 'xlink:to');
		if (from && to && locs.has(from)) arcs.set(to, [...(arcs.get(to) ?? []), locs.get(from)!]);
	}

	const found = new Map<string, Map<string, string>>();
	const re = /<(?:[\w-]+:)?label\b([^>]*)>([^<]*)<\/(?:[\w-]+:)?label>/g;
	for (const m of xml.matchAll(re)) {
		const label = attr(m[1], 'xlink:label');
		const owners = label ? arcs.get(label) : undefined;
		if (!owners) continue;
		const lang = attr(m[1], 'xml:lang');
		if (lang && !/^en/i.test(lang)) continue;
		const role = attr(m[1], 'xlink:role')?.split('/').pop() ?? 'label';
		const text = decode(m[2]).replace(/\s+/g, ' ').trim();
		if (!text) continue;
		for (const member of owners) {
			const byRole = found.get(member) ?? new Map<string, string>();
			if (!byRole.has(role)) byRole.set(role, text);
			found.set(member, byRole);
		}
	}

	const out: Record<string, string> = {};
	for (const [member, byRole] of found) {
		const text = ROLES.map((r) => byRole.get(r)).find(Boolean);
		if (text) out[member] = text.replace(/\s*\[(?:Member|Domain)\]\s*$/i, '');
	}
	return out;
}
