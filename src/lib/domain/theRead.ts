import type { SymbolView } from '$lib/data/view';
import { inWords, nameOf } from './checkNames';
import type { Check, CheckVerdict } from './checks';

/**
 * Signal Read — the product's signature.
 *
 * Eleven checks in, one English sentence out. The rule the design sets is that
 * the terminal states an opinion rather than listing numbers, so the sentence
 * always has a stance and always names what is driving it.
 *
 * ## Why this had to change
 *
 * The sentence was always confident, because it was always built on every
 * verdict — and it was always built on every one because the checks read a fixture
 * that had a value for everything. Real inputs are sparse: an ETF has no analyst
 * coverage, most listings have no options chain, a name nobody discusses has no
 * crowd reading, and a recent listing has too little history for a moving
 * average. So a check can now come back `ABSENT`, and this module's job is to
 * make sure absence is never mistaken for agreement.
 *
 * Two consequences, both deliberate:
 *
 * - **The stance is the net of the checks that answered.** Absence is not a
 *   neutral vote, so a name with three bullish checks and eight absent ones
 *   reads as strongly bullish, not as a balance that isn't there.
 * - **The sentence says how much it is standing on.** Three of eleven checks
 *   agreeing is a real reading and a differently-hedged one from eleven of
 *   eleven, and stating "on 3 of 11 checks" is the difference between an
 *   opinion and an overreach.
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
/**
 * The sentence in its parts, in order (#200), so the band can draw the stance
 * as the answer, each named check as a way to its bar, and the basis as a
 * qualifier — without parsing the string back apart. Joined, the parts are
 * exactly `sentence`; `theRead.test.ts` pins that for every case it reads.
 *
 * - `text`: the words between.
 * - `stance`: the verb phrase, "lean bullish"; `tone` is its side, `ink` for
 *   "are evenly split", "are neutral" and "not yet readable".
 * - `check`: one named check, its `spoken` name, and the check's full name,
 *   which is its row on the board and its bar on the meter. "and one more"
 *   names no check and stays `text`. `tail` is only ever set by `glueTails`:
 *   the punctuation that follows the name, which the band keeps on the
 *   name's line.
 * - `basis`: "(on 10 of 11 checks)", without the space before it.
 */
export type ReadPart =
	| { kind: 'text'; text: string }
	| { kind: 'stance'; text: string; tone: 'bull' | 'bear' | 'ink' }
	| { kind: 'check'; text: string; check: string; tail?: string }
	| { kind: 'basis'; text: string };

export interface Read {
	sentence: string;
	/** `sentence`, in its parts. */
	parts: ReadPart[];
	stance: string;
	/**
	 * Where the stance sits on the seven-step scale, −3 to 3 (`stepFor`).
	 * Absent where the stance is not on it: "are neutral" and "not yet
	 * readable" take no side and no step. "are evenly split" is step 0.
	 */
	step?: number;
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

/** By step, from `stepFor`. The verb is the stance's, so "are" is part of it. */
const STANCES: Record<number, string> = {
	3: 'are strongly bullish',
	2: 'lean bullish',
	1: 'tilt bullish',
	0: 'are evenly split',
	[-1]: 'tilt bearish',
	[-2]: 'lean bearish',
	[-3]: 'are strongly bearish'
};

/**
 * The scale the steps were tuned on: seven answered checks, where a net of one
 * tilts, two leans and three is strong.
 */
export const STANCE_BASIS = 7;

/**
 * Net, rescaled to the number of checks that answered, as a step from −3 to 3.
 *
 * The steps were tuned when there were seven checks, and on a fixed net of ±3
 * eleven would make "strongly" too cheap: three of eleven is 27% of the board,
 * where three of seven was 43%. So the net is read as a share of the checks
 * that answered and the thresholds keep the shares they had — strong at 3/7 of
 * the answered checks, lean at 2/7, and any non-zero net at least a tilt, so a
 * lone bullish check against ten neutrals never reads as evenly split.
 *
 * Only *above* seven. Below it the old rule stands unchanged: dividing by a
 * small count would make two checks out of two "strongly bullish", and the
 * sentence already hedges a thin read by saying what it stands on. So with
 * seven or fewer answered every net gives exactly the stance it always has —
 * `theRead.test.ts` pins that for every net — and with eleven, strong takes a
 * net of five, lean four, and tilt one to three.
 *
 * Integer arithmetic, so seven divides itself exactly and no threshold sits on
 * a floating-point edge.
 */
export function stepFor(net: number, answered: number): number {
	if (!net) return 0;
	const over = Math.max(STANCE_BASIS, answered);
	const step = Math.max(1, Math.floor((Math.abs(net) * STANCE_BASIS) / over));
	return Math.sign(net) * Math.min(3, step);
}

/** The scale's words, from its bearish end. */
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];

/**
 * The stance scale's accessible name: "Stance: lean bullish, the sixth of seven
 * steps from strongly bearish to strongly bullish". The scale is a picture of
 * one fact, so it reads as one sentence.
 */
export function scaleLabel(stance: string, step: number): string {
	const phrase = stance.replace(/^are /, '');
	return `Stance: ${phrase}, the ${ORDINALS[step + 3]} of seven steps from strongly bearish to strongly bullish`;
}

/** The parts joined: what `sentence` is. */
export function joinParts(parts: readonly ReadPart[]): string {
	return parts.map((p) => (p.kind === 'check' ? p.text + (p.tail ?? '') : p.text)).join('');
}

/** Punctuation that must stay with the word before it (#418). */
const TAIL = /^[,;.:]+/;

/**
 * The parts, with the punctuation after each named check moved onto the
 * check as its `tail` (#418). A named check is a button, and a button lays
 * out as an inline-block whatever `display` it is given, so a browser may
 * break the line between it and the comma after it: "…two more are bearish;
 * RSI" over ", analysts and one more…". The band draws a check and its tail
 * in one `nowrap` span, which cannot be broken. Joined, the result is still
 * exactly `sentence`; `read().parts` itself is unchanged.
 */
export function glueTails(parts: readonly ReadPart[]): ReadPart[] {
	const out: ReadPart[] = [];
	for (const p of parts) {
		const last = out[out.length - 1];
		if (p.kind === 'text' && last?.kind === 'check' && !last.tail) {
			const tail = TAIL.exec(p.text)?.[0];
			if (tail) {
				out[out.length - 1] = { ...last, tail };
				if (p.text.length > tail.length) out.push(text(p.text.slice(tail.length)));
				continue;
			}
		}
		out.push(p);
	}
	return out;
}

const text = (t: string): ReadPart => ({ kind: 'text', text: t });

/**
 * One side, named: "trend is bullish", "MACD and retail sentiment are bearish",
 * "trend, RSI and two more are bullish".
 *
 * Two names at most, in check order, and the rest counted rather than dropped —
 * the meter shows which bars they are.
 */
function side(list: Check[], word: 'bullish' | 'bearish'): ReadPart[] {
	const named = (c: Check): ReadPart => ({
		kind: 'check',
		text: nameOf(c).spoken,
		check: c.name
	});
	const subject: ReadPart[] =
		list.length === 1
			? [named(list[0])]
			: list.length === 2
				? [named(list[0]), text(' and '), named(list[1])]
				: [
						named(list[0]),
						text(', '),
						named(list[1]),
						text(` and ${inWords(list.length - 2)} more`)
					];
	const plural = list.length > 1 || nameOf(list[0]).plural;
	return [...subject, text(` ${plural ? 'are' : 'is'} ${word}`)];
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
		const sentence = symbol
			? `${symbol} has nothing to read yet — no check has an input.`
			: 'Nothing selected.';
		return { stance: 'not yet readable', sentence, parts: [text(sentence)], ...counts };
	}

	// Every check that answered declined to take a side. That is not a split —
	// there is nothing on either side to split — so it gets its own stance.
	const sided = bull.length > 0 || bear.length > 0;
	const step = sided ? stepFor(net, answered) : undefined;
	const stance = step === undefined ? 'are neutral' : STANCES[step];
	const tone = step === undefined || step === 0 ? 'ink' : step > 0 ? 'bull' : 'bear';

	// The winning side leads; on a tie, bullish does, as it does in the tally.
	// A side that lists three names carries commas of its own, and a comma
	// between the sides would then read as one more name, so they take a
	// semicolon instead.
	const bulls = bull.length ? side(bull, 'bullish') : undefined;
	const bears = bear.length ? side(bear, 'bearish') : undefined;
	const joint = bull.length > 2 || bear.length > 2 ? '; ' : ', ';
	const clause: ReadPart[] =
		bulls && bears
			? net < 0
				? [...bears, text(joint), ...bulls]
				: [...bulls, text(joint), ...bears]
			: bulls
				? [...bulls, text(' and no check is bearish')]
				: bears
					? [...bears, text(' and no check is bullish')]
					: [text('no check takes a side')];

	// Named only when some check had nothing to say. On a fully covered name the
	// qualifier is noise, and the design asks for a sentence rather than a
	// disclosure with a sentence attached.
	const basis: ReadPart[] = missing.length
		? [text(' '), { kind: 'basis', text: `(on ${answered} of ${checks.length} checks)` }]
		: [];

	const parts: ReadPart[] = [
		text(`${symbol}'s signals `),
		{ kind: 'stance', text: stance, tone },
		text(' — '),
		...clause,
		...basis,
		text('.')
	];
	// Adjacent text parts merged, so the list is as short as what it marks.
	const merged = parts.reduce<ReadPart[]>((out, p) => {
		const last = out.at(-1);
		if (p.kind === 'text' && last?.kind === 'text') last.text += p.text;
		else out.push({ ...p });
		return out;
	}, []);

	return { stance, step, sentence: joinParts(merged), parts: merged, ...counts };
}
