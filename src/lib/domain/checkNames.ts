import type { Check } from './checks';

/**
 * What each check is called when there is no room for its full name.
 *
 * Two consumers, one table. The conviction meter names its eleven bars with
 * `label` (the crest of its hover wave — see `ConvictionMeter.svelte`), and
 * the read's sentence names the checks on each side with `spoken`. Each `spoken` phrase contains its `label`, case aside, so a reader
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
	/**
	 * Beside the check's cell on the Signals share card (#294): the meter's
	 * short form with the window it reads where one word would not say it —
	 * "Trend (20-day)", "vs S&P (5 days)". Each contains its `label`, so a
	 * row on the card is found on the meter beside it by its word.
	 */
	card: string;
	plural: boolean;
}

export const CHECK_NAMES: Record<string, CheckName> = {
	'Trend · MA20': { label: 'Trend', spoken: 'trend', card: 'Trend (20-day)', plural: false },
	'Momentum · RSI 14': { label: 'RSI', spoken: 'RSI', card: 'RSI', plural: false },
	'MACD 12/26/9': { label: 'MACD', spoken: 'MACD', card: 'MACD', plural: false },
	'Relative strength': {
		label: 'vs S&P',
		spoken: 'the move vs S&P',
		card: 'vs S&P (5 days)',
		plural: false
	},
	'Long trend · MA200': { label: '200-day', spoken: 'the 200-day trend', card: '200-day trend', plural: false },
	'Analyst consensus': { label: 'Analysts', spoken: 'analysts', card: 'Analysts', plural: true },
	Earnings: { label: 'Earnings', spoken: 'earnings', card: 'Earnings', plural: true },
	'Options positioning': {
		label: 'Options',
		spoken: 'options positioning',
		card: 'Options',
		plural: false
	},
	'Short interest': { label: 'Short', spoken: 'short interest', card: 'Short interest', plural: false },
	'Insider activity': { label: 'Insiders', spoken: 'insiders', card: 'Insiders', plural: true },
	'Retail sentiment': {
		label: 'Retail',
		spoken: 'retail sentiment',
		card: 'Retail',
		plural: false
	}
};

/**
 * The four groups the meter spaces its bars into, in meter order (#199, owner,
 * 14 November 2026): the price series, then the street, then positioning and
 * flows, then the crowd.
 *
 * The order was always this structure; nothing on screen showed it. The band
 * now leaves a wider gap between groups (`group` in `domain/meterCell.ts`) and
 * names each group under its bars, where they fit — four words, not the eleven
 * check names, which stay on hover. The Signal Board (#201) reads the same
 * table, so the two renderings of one `read()` group the checks one way.
 *
 * Keyed by full check name, like `CHECK_NAMES`. `checkNames.test.ts` pins that
 * every check `checksFor` produces is in exactly one group, and that reading
 * the groups in order gives the checks in order — so the groups are runs of
 * adjacent bars, and a gap can fall between two of them.
 */
export interface CheckGroup {
	id: 'price' | 'street' | 'positioning' | 'crowd';
	/** Under the group's bars, set in small caps by the stylesheet. */
	label: string;
	/** What the group's checks read, beside its header on the Signal Board (#201). */
	reads: string;
	/** Full check names, in meter order. */
	checks: readonly string[];
}

export const CHECK_GROUPS: readonly CheckGroup[] = [
	{
		id: 'price',
		label: 'Price',
		reads: 'the daily closes',
		checks: [
			'Trend · MA20',
			'Momentum · RSI 14',
			'MACD 12/26/9',
			'Relative strength',
			'Long trend · MA200'
		]
	},
	{
		id: 'street',
		label: 'Street',
		reads: 'analysts and the last print',
		checks: ['Analyst consensus', 'Earnings']
	},
	{
		id: 'positioning',
		label: 'Positioning',
		reads: 'options, short interest, insiders',
		checks: ['Options positioning', 'Short interest', 'Insider activity']
	},
	{ id: 'crowd', label: 'Crowd', reads: 'Stocktwits', checks: ['Retail sentiment'] }
];

/** The group a check belongs to, by its full name; none for a check outside the table. */
export function groupOf(check: Pick<Check, 'name'>): CheckGroup | undefined {
	return CHECK_GROUPS.find((g) => g.checks.includes(check.name));
}

/**
 * The runs of adjacent checks that share a group, as their sizes, in order:
 * `[5, 2, 3, 1]` for the eleven. Read from the checks themselves rather than
 * the table, so a check outside every group is a run of its own and the
 * meter's gaps still fall where its groups change.
 */
export function groupRuns(checks: readonly Pick<Check, 'name'>[]): number[] {
	const runs: number[] = [];
	let last: CheckGroup | undefined;
	for (const check of checks) {
		const group = groupOf(check);
		if (runs.length && group !== undefined && group === last) runs[runs.length - 1]++;
		else runs.push(1);
		last = group;
	}
	return runs;
}

/** How many checks a name is read on: the table's rows, which a test pins to `checksFor`. */
export const CHECK_COUNT = Object.keys(CHECK_NAMES).length;

/** A check outside the table keeps its own name rather than losing its label. */
export function nameOf(check: Pick<Check, 'name'>): CheckName {
	return (
		CHECK_NAMES[check.name] ?? {
			label: check.name,
			spoken: check.name.toLowerCase(),
			card: check.name,
			plural: false
		}
	);
}

/**
 * A check's row on the Signal Board as an element id: "signal-trend-ma20".
 * The sentence's named checks open the board at this row (#200), so the id is
 * derived from the full name, the one thing both ends hold.
 */
export function checkAnchor(name: string): string {
	return `signal-${name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '')}`;
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** Small counts in words, as prose writes them: "two more". */
export function inWords(n: number): string {
	return WORDS[n] ?? String(n);
}
