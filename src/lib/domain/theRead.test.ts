import { describe, expect, it } from 'vitest';

import type { SymbolView } from '$lib/data/view';
import type { Check, CheckVerdict } from './checks';
import { glueTails, joinParts, read as readRaw, scaleLabel, stepFor, type Read } from './theRead';

/**
 * Every read in this file goes through here, so every sentence case below also
 * pins the parts (#200): joined, they are exactly the sentence, and each named
 * check is a check in the read.
 */
let partsChecked = 0;
const read = (...args: Parameters<typeof readRaw>): Read => {
	const r = readRaw(...args);
	expect(joinParts(r.parts)).toBe(r.sentence);
	for (const part of r.parts) {
		if (part.kind === 'check') expect(r.checks.map((c) => c.name)).toContain(part.check);
	}
	partsChecked++;
	return r;
};

/**
 * Signal Read is the product's signature: it states an opinion in a full sentence.
 * That makes its failure mode unusually expensive — a confident sentence about
 * a name nothing is known about reads exactly like a confident sentence about a
 * name everything is known about.
 *
 * These tests pin the places where it must decline to assert.
 */

const check = (name: string, verdict: CheckVerdict): Check => ({
	name,
	verdict,
	detail: '',
	value: ''
});

const view = { symbol: 'AAPL', pending: false, stale: false } as SymbolView;

/**
 * The seven checks the read was built on until October 2026, in their order
 * then. Most of the cases below are written against them because the stance
 * rule promises that a fully answered seven reads exactly as it did — see
 * "the stance scales with the checks that answered" — and the sentence's
 * wording does not depend on how many checks there are.
 */
const NAMES = [
	'Trend · MA20',
	'Momentum · RSI 14',
	'MACD 12/26/9',
	'Analyst consensus',
	'Options positioning',
	'Retail sentiment',
	'Relative strength'
];

const seven = (...verdicts: CheckVerdict[]): Check[] => verdicts.map((v, i) => check(NAMES[i], v));

/** The eleven, in `checksFor` order — `checkNames.test.ts` pins that this is it. */
const ELEVEN = [
	'Trend · MA20',
	'Momentum · RSI 14',
	'MACD 12/26/9',
	'Relative strength',
	'Long trend · MA200',
	'Analyst consensus',
	'Earnings',
	'Options positioning',
	'Short interest',
	'Insider activity',
	'Retail sentiment'
];

const eleven = (...verdicts: CheckVerdict[]): Check[] =>
	verdicts.map((v, i) => check(ELEVEN[i], v));

/** `bull` bullish, `bear` bearish, the rest of `n` neutral, then `absent` ABSENT. */
const board = (bull: number, bear: number, n: number, absent = 0): CheckVerdict[] => [
	...Array<CheckVerdict>(bull).fill('BULLISH'),
	...Array<CheckVerdict>(bear).fill('BEARISH'),
	...Array<CheckVerdict>(n - bull - bear).fill('NEUTRAL'),
	...Array<CheckVerdict>(absent).fill('ABSENT')
];

describe('when nothing has answered', () => {
	const result = read(seven(...Array<CheckVerdict>(7).fill('ABSENT')), view);

	/*
	 * A thinly covered name, or one whose reads are still in flight. Asserting a
	 * stance here would be inventing one — and this is precisely the case the
	 * simulated dataset never produced, because every symbol had a value for
	 * every field.
	 */
	it('says so instead of taking a stance', () => {
		expect(result.stance).toBe('not yet readable');
		expect(result.sentence).toBe('AAPL has nothing to read yet — no check has an input.');
	});

	it('counts every check as absent and none as answered', () => {
		expect(result.answeredCount).toBe(0);
		expect(result.absentCount).toBe(7);
		expect(result.neutralCount).toBe(0);
	});

	it('has no symbol to name when nothing is selected', () => {
		expect(read(seven(...Array<CheckVerdict>(7).fill('ABSENT')), undefined).sentence).toBe(
			'Nothing selected.'
		);
	});
});

describe('the stance', () => {
	/*
	 * The net of the checks that *answered*. Counting absent checks as neutral
	 * votes would drag every thinly covered name toward a false middle.
	 */
	it.each([
		[
			['BULLISH', 'BULLISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'],
			'are strongly bullish'
		],
		[['BULLISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'], 'lean bullish'],
		[['BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'], 'tilt bullish'],
		[
			['BULLISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'],
			'are evenly split'
		],
		[['BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'], 'tilt bearish'],
		[['BEARISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'], 'lean bearish'],
		[
			['BEARISH', 'BEARISH', 'BEARISH', 'BEARISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL'],
			'are strongly bearish'
		]
	] as [CheckVerdict[], string][])('%j reads "%s"', (verdicts, stance) => {
		expect(read(seven(...verdicts), view).stance).toBe(stance);
	});

	it('ignores absent checks rather than counting them as neutral', () => {
		const result = read(
			seven('BULLISH', 'BULLISH', 'BULLISH', 'ABSENT', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result.answeredCount).toBe(3);
		expect(result.stance).toBe('are strongly bullish');
	});

	/*
	 * "AAPL is slipping" on a day AAPL was up: the stance used to read as a
	 * claim about the price. It is a claim about the checks, and says so.
	 */
	it('is about the signals, never the price', () => {
		const { sentence } = read(
			seven('BULLISH', 'NEUTRAL', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'BEARISH', 'NEUTRAL'),
			view
		);
		expect(sentence.startsWith("AAPL's signals ")).toBe(true);
		expect(sentence).not.toMatch(/slipping|under pressure|bid|footing/);
	});
});

describe('the sentence', () => {
	it('leads with the winning side when the checks are contested', () => {
		expect(
			read(seven('BULLISH', 'NEUTRAL', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'BEARISH', 'NEUTRAL'), view)
				.sentence
		).toBe(
			"AAPL's signals tilt bearish — MACD and retail sentiment are bearish, trend is bullish."
		);

		expect(
			read(seven('BULLISH', 'NEUTRAL', 'BULLISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'), view)
				.sentence
		).toBe("AAPL's signals tilt bullish — trend and MACD are bullish, analysts are bearish.");
	});

	it('leads with bullish on a tie, as the tally does', () => {
		expect(
			read(seven('NEUTRAL', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'BULLISH', 'NEUTRAL', 'NEUTRAL'), view)
				.sentence
		).toBe("AAPL's signals are evenly split — options positioning is bullish, RSI is bearish.");
	});

	it('says the other side is empty when one side is unopposed', () => {
		expect(
			read(seven('BULLISH', 'NEUTRAL', 'NEUTRAL', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'), view)
				.sentence
		).toBe("AAPL's signals lean bullish — trend and analysts are bullish and no check is bearish.");

		expect(
			read(seven('NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'BEARISH'), view)
				.sentence
		).toBe("AAPL's signals tilt bearish — the move vs S&P is bearish and no check is bullish.");
	});

	it('agrees the verb with the check, not with a fixed plural', () => {
		const one = read(
			seven('NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'),
			view
		);
		expect(one.sentence).toContain('analysts are bullish');
		const other = read(
			seven('BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'),
			view
		);
		expect(other.sentence).toContain('trend is bullish');
		expect(other.sentence).not.toContain('favour');
	});

	it('counts the checks past the second on a side rather than dropping them', () => {
		expect(
			read(seven('BULLISH', 'BULLISH', 'BULLISH', 'BULLISH', 'NEUTRAL', 'BEARISH', 'NEUTRAL'), view)
				.sentence
		).toBe(
			"AAPL's signals are strongly bullish — trend, RSI and two more are bullish; retail sentiment is bearish."
		);

		expect(
			read(seven('NEUTRAL', 'BEARISH', 'BEARISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'), view)
				.sentence
		).toBe(
			"AAPL's signals are strongly bearish — RSI, MACD and one more are bearish and no check is bullish."
		);
	});

	it('keeps the sides apart when both carry a list', () => {
		expect(
			read(seven('BEARISH', 'BULLISH', 'BEARISH', 'BULLISH', 'BEARISH', 'BULLISH', 'BULLISH'), view)
				.sentence
		).toBe(
			"AAPL's signals tilt bullish — RSI, analysts and two more are bullish; trend, MACD and one more are bearish."
		);
	});

	it('does not call it a split when every answering check is neutral', () => {
		const result = read(
			seven('NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result.stance).toBe('are neutral');
		expect(result.sentence).toBe(
			"AAPL's signals are neutral — no check takes a side (on 4 of 7 checks)."
		);
	});

	it('names how many checks answered only when some did not', () => {
		const partial = read(
			seven('BULLISH', 'ABSENT', 'ABSENT', 'ABSENT', 'BEARISH', 'BEARISH', 'ABSENT'),
			view
		);
		expect(partial.sentence).toBe(
			"AAPL's signals tilt bearish — options positioning and retail sentiment are bearish, trend is bullish (on 3 of 7 checks)."
		);

		const complete = read(
			seven('BULLISH', 'BULLISH', 'BULLISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'),
			view
		);
		// On a fully covered name the qualifier is noise.
		expect(complete.sentence).not.toContain('of 7 checks');
	});
});

describe('the tally', () => {
	it('counts each verdict, absent apart from neutral', () => {
		const result = read(
			seven('BULLISH', 'NEUTRAL', 'NEUTRAL', 'BEARISH', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result).toMatchObject({
			bullishCount: 1,
			bearishCount: 1,
			neutralCount: 2,
			absentCount: 3,
			answeredCount: 4
		});
	});
});

describe('the meter', () => {
	it('keeps one cell per check, in check order', () => {
		const verdicts: CheckVerdict[] = [
			'BULLISH',
			'BEARISH',
			'NEUTRAL',
			'ABSENT',
			'BULLISH',
			'NEUTRAL',
			'BEARISH'
		];
		expect(read(seven(...verdicts), view).meter).toEqual(verdicts);
	});
});

describe('the stance scales with the checks that answered', () => {
	/** The rule as it stood for seven checks: the net, clamped at ±3. */
	const BEFORE: Record<number, string> = {
		3: 'are strongly bullish',
		2: 'lean bullish',
		1: 'tilt bullish',
		0: 'are evenly split',
		[-1]: 'tilt bearish',
		[-2]: 'lean bearish',
		[-3]: 'are strongly bearish'
	};
	const before = (net: number) => BEFORE[Math.max(-3, Math.min(3, net))];

	/*
	 * The promise the rescaling was made under: every split a fully answered
	 * seven can produce reads exactly as it did. Every one, not a sample.
	 */
	it('reads a fully answered seven exactly as before, for every net', () => {
		for (let bull = 0; bull <= 7; bull++) {
			for (let bear = 0; bull + bear <= 7; bear++) {
				if (!bull && !bear) continue; // all neutral is its own stance
				const result = read(seven(...board(bull, bear, 7)), view);
				expect(result.stance, `${bull} bullish, ${bear} bearish`).toBe(before(bull - bear));
			}
		}
	});

	// Below seven the old rule stands too: two of two is not "strongly".
	it('keeps the old rule when fewer than seven answered', () => {
		for (let answered = 1; answered <= 7; answered++) {
			for (let net = -answered; net <= answered; net++) {
				expect(stepFor(net, answered)).toBe(Math.max(-3, Math.min(3, net)));
			}
		}
		expect(read(eleven(...board(2, 0, 2, 9)), view).stance).toBe('lean bullish');
	});

	it.each([
		// bull, bear, answered, before, after
		[3, 0, 11, 'are strongly bullish', 'tilt bullish'],
		[4, 0, 11, 'are strongly bullish', 'lean bullish'],
		[5, 0, 11, 'are strongly bullish', 'are strongly bullish'],
		[6, 2, 11, 'are strongly bullish', 'lean bullish'],
		[7, 2, 11, 'are strongly bullish', 'are strongly bullish'],
		[2, 0, 11, 'lean bullish', 'tilt bullish'],
		[1, 0, 11, 'tilt bullish', 'tilt bullish'],
		[0, 5, 11, 'are strongly bearish', 'are strongly bearish'],
		[1, 5, 11, 'are strongly bearish', 'lean bearish'],
		[4, 4, 11, 'are evenly split', 'are evenly split'],
		[3, 0, 9, 'are strongly bullish', 'lean bullish'],
		[4, 0, 9, 'are strongly bullish', 'are strongly bullish'],
		[3, 0, 8, 'are strongly bullish', 'lean bullish']
	] as [number, number, number, string, string][])(
		'%i bullish, %i bearish of %i answered: %s before, %s now',
		(bull, bear, answered, was, now) => {
			expect(before(bull - bear)).toBe(was);
			const result = read(eleven(...board(bull, bear, answered, 11 - answered)), view);
			expect(result.stance).toBe(now);
		}
	);

	// One bullish check against ten neutrals is a tilt, never a split.
	it('never rounds a non-zero net down to evenly split', () => {
		for (let answered = 1; answered <= 11; answered++) {
			expect(stepFor(1, answered)).toBe(1);
			expect(stepFor(-1, answered)).toBe(-1);
		}
	});

	it('names the new checks in the sentence with the verb they take', () => {
		const sentence = read(
			eleven(
				'NEUTRAL',
				'NEUTRAL',
				'NEUTRAL',
				'NEUTRAL',
				'BULLISH',
				'NEUTRAL',
				'BULLISH',
				'NEUTRAL',
				'BEARISH',
				'BEARISH',
				'NEUTRAL'
			),
			view
		).sentence;
		expect(sentence).toBe(
			"AAPL's signals are evenly split — the 200-day trend and earnings are bullish, short interest and insiders are bearish."
		);
	});
});

describe('the sentence in parts (#200)', () => {
	const seven = (verdicts: CheckVerdict[]) =>
		['Trend · MA20', 'MACD 12/26/9', 'Analyst consensus', 'Retail sentiment', 'Earnings'].map(
			(n, i) => check(n, verdicts[i] ?? 'ABSENT')
		);

	it('marks the stance with its side', () => {
		const up = read(seven(['BULLISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL']), view);
		expect(up.parts.find((p) => p.kind === 'stance')).toEqual({
			kind: 'stance',
			text: up.stance,
			tone: 'bull'
		});
		const down = read(seven(['BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL']), view);
		expect(down.parts.find((p) => p.kind === 'stance')).toMatchObject({ tone: 'bear' });
	});

	it('leaves split, neutral and unreadable in ink, the last two with no step', () => {
		const split = read(seven(['BULLISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL']), view);
		expect(split.stance).toBe('are evenly split');
		expect(split.step).toBe(0);
		expect(split.parts.find((p) => p.kind === 'stance')).toMatchObject({ tone: 'ink' });
		const flat = read(seven(['NEUTRAL', 'NEUTRAL']), view);
		expect(flat.step).toBeUndefined();
		expect(flat.parts.find((p) => p.kind === 'stance')).toMatchObject({ tone: 'ink' });
		const none = read(seven([]), view);
		expect(none.step).toBeUndefined();
		expect(none.parts).toEqual([{ kind: 'text', text: none.sentence }]);
	});

	it('names at most two checks a side and leaves "and one more" as text', () => {
		const r = read(seven(['BULLISH', 'BULLISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL']), view);
		expect(r.parts.filter((p) => p.kind === 'check').map((p) => p.text)).toEqual([
			'trend',
			'MACD'
		]);
		expect(r.parts.some((p) => p.kind === 'text' && p.text.includes('and one more'))).toBe(true);
	});

	it('carries the basis as its own part, without the space before it', () => {
		const r = read(seven(['BULLISH', 'NEUTRAL']), view);
		expect(r.parts.filter((p) => p.kind === 'basis')).toEqual([
			{ kind: 'basis', text: '(on 2 of 5 checks)' }
		]);
	});

	it('names the step on the scale for a reader who cannot see it', () => {
		expect(scaleLabel('lean bullish', 2)).toBe(
			'Stance: lean bullish, the sixth of seven steps from strongly bearish to strongly bullish'
		);
		expect(scaleLabel('are strongly bearish', -3)).toMatch(/^Stance: strongly bearish, the first/);
		expect(scaleLabel('are evenly split', 0)).toMatch(/the fourth of seven/);
	});

	it('was checked against every sentence in this file', () => {
		expect(partsChecked).toBeGreaterThan(20);
	});
});

describe('glueTails (#418)', () => {
	const r = read(seven('BEARISH', 'BULLISH', 'BEARISH', 'BULLISH', 'BEARISH', 'BULLISH', 'BULLISH'), view);

	it('moves the punctuation after a named check onto the check', () => {
		const glued = glueTails(r.parts);
		const tails = glued.flatMap((p) => (p.kind === 'check' && p.tail ? [p.text + p.tail] : []));
		expect(tails.length).toBeGreaterThan(0);
		for (const t of tails) expect(t).toMatch(/^[^,;.:]+[,;.:]+$/);
	});

	it('leaves no text part opening with punctuation after a check', () => {
		const glued = glueTails(r.parts);
		glued.forEach((p, i) => {
			if (p.kind === 'text' && glued[i - 1]?.kind === 'check') expect(p.text).not.toMatch(/^[,;.:]/);
		});
	});

	it('still joins to the sentence, and read().parts is untouched', () => {
		expect(joinParts(glueTails(r.parts))).toBe(r.sentence);
		expect(r.parts.some((p) => p.kind === 'check' && p.tail !== undefined)).toBe(false);
	});

	it('does not touch a check followed by a word, or a read with none named', () => {
		const parts = [
			{ kind: 'check', text: 'RSI', check: 'RSI' },
			{ kind: 'text', text: ' and two more' }
		] as const;
		expect(glueTails(parts)).toEqual(parts);
		expect(glueTails([{ kind: 'text', text: 'not yet readable.' }])).toEqual([
			{ kind: 'text', text: 'not yet readable.' }
		]);
	});

	it('splits a text part into its punctuation and the rest', () => {
		expect(
			glueTails([
				{ kind: 'check', text: 'RSI', check: 'RSI' },
				{ kind: 'text', text: '; trend is bearish.' }
			])
		).toEqual([
			{ kind: 'check', text: 'RSI', check: 'RSI', tail: ';' },
			{ kind: 'text', text: ' trend is bearish.' }
		]);
	});
});
