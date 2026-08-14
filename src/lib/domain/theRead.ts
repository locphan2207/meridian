import type { SymbolView } from '$lib/data/view';
import type { Check, CheckVerdict } from './checks';

/**
 * The read — the product's signature.
 *
 * Seven checks in, one English sentence out. The rule the design sets is that
 * the terminal states an opinion rather than listing numbers, so the sentence
 * always has a stance and always names what is driving it.
 *
 * ## Why this had to change
 *
 * The sentence was always confident, because it was always built on seven
 * verdicts — and it was always built on seven because the checks read a fixture
 * that had a value for everything. Real inputs are sparse: an ETF has no analyst
 * coverage, most listings have no options chain, a name nobody discusses has no
 * crowd reading, and a recent listing has too little history for a moving
 * average. So a check can now come back `ABSENT`, and this module's job is to
 * make sure absence is never mistaken for agreement.
 *
 * Two consequences, both deliberate:
 *
 * - **Conviction divides by the checks that answered**, not by seven. Dividing
 *   by seven when three answered caps conviction at 43% and quietly reports
 *   uncertainty that isn't there; the opposite error — treating absence as a
 *   neutral vote — reports a balance that isn't there either.
 * - **The sentence says how much it is standing on.** Three of seven checks
 *   agreeing is a real reading and a differently-hedged one from seven of seven,
 *   and stating "on 3 of 7 checks" is the difference between an opinion and an
 *   overreach.
 */
export interface Read {
	sentence: string;
	stance: string;
	forCount: number;
	againstCount: number;
	flatCount: number;
	/** Checks with no input at all. Not counted as evidence in either direction. */
	absentCount: number;
	/** How many checks returned a verdict — the denominator for `conviction`. */
	answeredCount: number;
	/** 0–100. Distance from a tie among the checks that answered. */
	conviction: number;
	/** One cell per check, in check order. */
	meter: CheckVerdict[];
	checks: Check[];
}

const STANCES: Record<number, string> = {
	3: 'strongly bid',
	2: 'leaning higher',
	1: 'mildly constructive',
	0: 'finely balanced',
	[-1]: 'slipping',
	[-2]: 'losing its footing',
	[-3]: 'under pressure'
};

function stanceFor(net: number): string {
	return STANCES[Math.max(-3, Math.min(3, net))];
}

/** "Trend · MA20" -> "trend". Names the check the way a person would say it. */
function shortName(check: Check): string {
	return check.name.split(' · ')[0].replace(' 12/26/9', '').replace(' 14', '').toLowerCase();
}

/** The two loudest voices on a side, joined. */
function voices(list: Check[]): string {
	return list.slice(0, 2).map(shortName).join(' and ');
}

export function read(checks: Check[], view: SymbolView | undefined): Read {
	const symbol = view?.symbol ?? '';
	const bull = checks.filter((c) => c.verdict === 'BULLISH');
	const bear = checks.filter((c) => c.verdict === 'BEARISH');
	const flat = checks.filter((c) => c.verdict === 'NEUTRAL');
	const missing = checks.filter((c) => c.verdict === 'ABSENT');

	const answered = bull.length + bear.length + flat.length;
	const net = bull.length - bear.length;
	const stance = stanceFor(net);

	// Nothing has answered yet — a symbol whose reads are still in flight, or one
	// so thinly covered that no check has an input. Asserting a stance here would
	// be inventing one, so the sentence says what is true instead.
	if (!answered) {
		return {
			stance: 'not yet readable',
			sentence: symbol
				? `${symbol} has nothing to read yet — no check has an input.`
				: 'Nothing selected.',
			forCount: 0,
			againstCount: 0,
			flatCount: 0,
			absentCount: missing.length,
			answeredCount: 0,
			conviction: 0,
			meter: checks.map((c) => c.verdict),
			checks
		};
	}

	// The clause has to work in all four shapes: contested, one-sided either way,
	// and the case where the checks that answered all decline to take a side.
	const clause =
		bull.length && bear.length
			? `${voices(bull)} favour it, ${voices(bear)} argue the other way`
			: bull.length
				? `${voices(bull)} lead and nothing pushes back`
				: bear.length
					? `${voices(bear)} weigh, with no offset`
					: 'not one check will take a side';

	// Named only when some check had nothing to say. On a fully covered name the
	// qualifier is noise, and the design asks for a sentence rather than a
	// disclosure with a sentence attached.
	const basis = missing.length ? ` (on ${answered} of ${checks.length} checks)` : '';

	return {
		stance,
		sentence: `${symbol} is ${stance} — ${clause}${basis}.`,
		forCount: bull.length,
		againstCount: bear.length,
		flatCount: flat.length,
		absentCount: missing.length,
		answeredCount: answered,
		conviction: Math.round((Math.abs(net) / answered) * 100),
		meter: checks.map((c) => c.verdict),
		checks
	};
}
