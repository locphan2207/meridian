import { checks, type Check } from './checks';
import type { Range } from './series';
import type { Verdict } from './screenerQuery';

/**
 * The read — the product's signature.
 *
 * Seven checks in, one English sentence out. The rule the design sets is that
 * the terminal states an opinion rather than listing numbers, so the sentence
 * always has a stance and always names what's driving it.
 */
export interface Read {
	sentence: string;
	stance: string;
	forCount: number;
	againstCount: number;
	flatCount: number;
	/** 0–100. Distance from a tie, not a probability. */
	conviction: number;
	/** One cell per check, in check order. */
	meter: Verdict[];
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
	return check.name
		.split(' · ')[0]
		.replace(' 12/26/9', '')
		.replace(' 14', '')
		.toLowerCase();
}

/** The two loudest voices on a side, joined. */
function voices(list: Check[]): string {
	return list.slice(0, 2).map(shortName).join(' and ');
}

export function read(symbol: string, range: Range): Read {
	const rows = checks(symbol, range);
	const bull = rows.filter((r) => r.verdict === 'BULLISH');
	const bear = rows.filter((r) => r.verdict === 'BEARISH');
	const net = bull.length - bear.length;
	const stance = stanceFor(net);

	// The clause has to work in all four shapes: contested, one-sided either
	// way, and the rare case where nothing takes a side at all.
	const clause =
		bull.length && bear.length
			? `${voices(bull)} favour it, ${voices(bear)} argue the other way`
			: bull.length
				? `${voices(bull)} lead and nothing pushes back`
				: bear.length
					? `${voices(bear)} weigh, with no offset`
					: 'not one check will take a side';

	return {
		stance,
		sentence: `${symbol} is ${stance} — ${clause}.`,
		forCount: bull.length,
		againstCount: bear.length,
		flatCount: rows.length - bull.length - bear.length,
		conviction: Math.round((Math.abs(net) / rows.length) * 100),
		meter: rows.map((r) => r.verdict),
		checks: rows
	};
}
