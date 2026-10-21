import type { SymbolView } from '$lib/data/view';
import { inWords, nameOf } from './checkNames';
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
 * - **The stance is the net of the checks that answered.** Absence is not a
 *   neutral vote, so a name with three bullish checks and four absent ones
 *   reads as strongly bullish, not as a balance that isn't there.
 * - **The sentence says how much it is standing on.** Three of seven checks
 *   agreeing is a real reading and a differently-hedged one from seven of seven,
 *   and stating "on 3 of 7 checks" is the difference between an opinion and an
 *   overreach.
 *
 * ## The stance describes the signals, not the price
 *
 * It used to be a phrase about the stock — "AAPL is slipping" — on a day AAPL
 * was up 1.3%, because the stance is the checks' net and the checks are not the
 * day's move. So the subject is now the signals themselves, in the meter's own
 * words: bullish, bearish, neutral. The sentence and the meter beside it are
 * read against each other, and every check the sentence names is a labelled
 * bar (`checkNames.ts`).
 *
 * There used to be a `conviction` percentage here too — |for − against| over
 * the checks that answered. Nothing reads it any more: unsigned, it could not
 * say which way, and "14%" taught a newcomer nothing the tally does not.
 */
export interface Read {
	sentence: string;
	stance: string;
	bullishCount: number;
	bearishCount: number;
	neutralCount: number;
	/** Checks with no input at all. Not counted as evidence in either direction. */
	absentCount: number;
	/** How many checks returned a verdict. */
	answeredCount: number;
	/** One cell per check, in check order. */
	meter: CheckVerdict[];
	checks: Check[];
}

/** By net, bullish minus bearish. The verb is the stance's, so "are" is part of it. */
const STANCES: Record<number, string> = {
	3: 'are strongly bullish',
	2: 'lean bullish',
	1: 'tilt bullish',
	0: 'are evenly split',
	[-1]: 'tilt bearish',
	[-2]: 'lean bearish',
	[-3]: 'are strongly bearish'
};

function stanceFor(net: number): string {
	return STANCES[Math.max(-3, Math.min(3, net))];
}

/**
 * One side, named: "trend is bullish", "MACD and retail sentiment are bearish",
 * "trend, RSI and two more are bullish".
 *
 * Two names at most, in check order, and the rest counted rather than dropped —
 * the meter shows which bars they are.
 */
function side(list: Check[], word: 'bullish' | 'bearish'): string {
	const names = list.map(nameOf);
	const spoken = names.map((n) => n.spoken);
	const subject =
		spoken.length <= 2
			? spoken.join(' and ')
			: `${spoken.slice(0, 2).join(', ')} and ${inWords(spoken.length - 2)} more`;
	const plural = names.length > 1 || names[0].plural;
	return `${subject} ${plural ? 'are' : 'is'} ${word}`;
}

export function read(checks: Check[], view: SymbolView | undefined): Read {
	const symbol = view?.symbol ?? '';
	const bull = checks.filter((c) => c.verdict === 'BULLISH');
	const bear = checks.filter((c) => c.verdict === 'BEARISH');
	const flat = checks.filter((c) => c.verdict === 'NEUTRAL');
	const missing = checks.filter((c) => c.verdict === 'ABSENT');

	const answered = bull.length + bear.length + flat.length;
	const net = bull.length - bear.length;

	const counts = {
		bullishCount: bull.length,
		bearishCount: bear.length,
		neutralCount: flat.length,
		absentCount: missing.length,
		answeredCount: answered,
		meter: checks.map((c) => c.verdict),
		checks
	};

	// Nothing has answered yet — a symbol whose reads are still in flight, or one
	// so thinly covered that no check has an input. Asserting a stance here would
	// be inventing one, so the sentence says what is true instead.
	if (!answered) {
		return {
			stance: 'not yet readable',
			sentence: symbol
				? `${symbol} has nothing to read yet — no check has an input.`
				: 'Nothing selected.',
			...counts
		};
	}

	// Every check that answered declined to take a side. That is not a split —
	// there is nothing on either side to split — so it gets its own stance.
	const stance = bull.length || bear.length ? stanceFor(net) : 'are neutral';

	// The winning side leads; on a tie, bullish does, as it does in the tally.
	// A side that lists three names carries commas of its own, and a comma
	// between the sides would then read as one more name, so they take a
	// semicolon instead.
	const bulls = bull.length ? side(bull, 'bullish') : undefined;
	const bears = bear.length ? side(bear, 'bearish') : undefined;
	const joint = bull.length > 2 || bear.length > 2 ? '; ' : ', ';
	const clause =
		bulls && bears
			? (net < 0 ? [bears, bulls] : [bulls, bears]).join(joint)
			: bulls
				? `${bulls} and no check is bearish`
				: bears
					? `${bears} and no check is bullish`
					: 'no check takes a side';

	// Named only when some check had nothing to say. On a fully covered name the
	// qualifier is noise, and the design asks for a sentence rather than a
	// disclosure with a sentence attached.
	const basis = missing.length ? ` (on ${answered} of ${checks.length} checks)` : '';

	return {
		stance,
		sentence: `${symbol}'s signals ${stance} — ${clause}${basis}.`,
		...counts
	};
}
