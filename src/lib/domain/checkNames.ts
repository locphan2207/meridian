import type { Check } from './checks';

/**
 * What each check is called when there is no room for its full name.
 *
 * Two consumers, one table. The conviction meter labels its eleven bars with
 * `label` (where they fit — see `ConvictionMeter.svelte`), and the read's sentence names the checks on each side with
 * `spoken`. Each `spoken` phrase contains its `label`, case aside, so a reader
 * who meets "retail sentiment is bearish" in the sentence finds a red bar
 * marked "Retail" beside it — the sentence and the meter are two renderings of
 * one `read()` and must be readable against each other, not just agree.
 *
 * `plural` is for the verb: "analysts are bullish", "trend is bullish". The
 * sentence used to get this wrong ("trend favour it") because it had nothing
 * to agree with.
 *
 * Keyed by the check's full name, which stays the hover text on the bar and the
 * row title on the signal board. `checkNames.test.ts` pins that every check
 * `checksFor` produces has a row here.
 */
export interface CheckName {
	/** Under the meter's bar. One word: eleven of them share the meter's width. */
	label: string;
	/** In the sentence, mid-clause: lower case except where the name is an acronym. */
	spoken: string;
	plural: boolean;
}

export const CHECK_NAMES: Record<string, CheckName> = {
	'Trend · MA20': { label: 'Trend', spoken: 'trend', plural: false },
	'Momentum · RSI 14': { label: 'RSI', spoken: 'RSI', plural: false },
	'MACD 12/26/9': { label: 'MACD', spoken: 'MACD', plural: false },
	'Relative strength': {
		label: 'vs S&P',
		spoken: 'the move vs S&P',
		plural: false
	},
	'Long trend · MA200': { label: '200-day', spoken: 'the 200-day trend', plural: false },
	'Analyst consensus': { label: 'Analysts', spoken: 'analysts', plural: true },
	Earnings: { label: 'Earnings', spoken: 'earnings', plural: true },
	'Options positioning': {
		label: 'Options',
		spoken: 'options positioning',
		plural: false
	},
	'Short interest': { label: 'Short', spoken: 'short interest', plural: false },
	'Insider activity': { label: 'Insiders', spoken: 'insiders', plural: true },
	'Retail sentiment': {
		label: 'Retail',
		spoken: 'retail sentiment',
		plural: false
	}
};

/** How many checks a name is read on: the table's rows, which a test pins to `checksFor`. */
export const CHECK_COUNT = Object.keys(CHECK_NAMES).length;

/** A check outside the table keeps its own name rather than losing its label. */
export function nameOf(check: Pick<Check, 'name'>): CheckName {
	return (
		CHECK_NAMES[check.name] ?? {
			label: check.name,
			spoken: check.name.toLowerCase(),
			plural: false
		}
	);
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** Small counts in words, as prose writes them: "two more". */
export function inWords(n: number): string {
	return WORDS[n] ?? String(n);
}
