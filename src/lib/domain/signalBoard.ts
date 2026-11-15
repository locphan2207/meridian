import type { Check, CheckVerdict } from './checks';
import { groupOf, type CheckGroup } from './checkNames';

/**
 * The Signal Board's shape: the read's checks under the meter's four groups
 * (#201).
 *
 * The board and the meter are two renderings of one `read()`, and they group
 * it one way: `CHECK_GROUPS` (#199), in meter order. Each section is a header
 * — the group's word, what it reads, and a tally of its rows — over its
 * checks in the order the read gave them. Every check appears once: a run of
 * adjacent checks that share a group is one section, and a check outside the
 * table is a section of its own under its own name, so a twelfth check added
 * to `checksFor` before its group is shows up rather than vanishing.
 *
 * The verdict is a word (`verdictWord`): sentence case, and a read that
 * failed is worded as one. "No data" is a claim about the name — we asked and
 * there is none — and a failed read makes no claim at all (rule 1, and
 * `domain/failure.ts`).
 */

export interface BoardSection {
	/** The group's id, or `check:` and the check's name for one outside the table. */
	id: string;
	label: string;
	/** What the group reads; empty for a check outside the table. */
	reads: string;
	checks: Check[];
	/** "3 bullish · 2 neutral" — see `tally`. */
	tally: string;
}

/** The checks under their groups, in the read's order. */
export function boardSections(checks: readonly Check[]): BoardSection[] {
	const sections: BoardSection[] = [];
	let last: CheckGroup | undefined;
	for (const check of checks) {
		const group = groupOf(check);
		const open = sections[sections.length - 1];
		if (open && group !== undefined && group === last) open.checks.push(check);
		else
			sections.push({
				id: group ? group.id : `check:${check.name}`,
				label: group ? group.label : check.name,
				reads: group ? group.reads : '',
				checks: [check],
				tally: ''
			});
		last = group;
	}
	for (const section of sections) section.tally = tally(section.checks);
	return sections;
}

/** A row's verdict as the board and the screener word it. */
export type VerdictWord = 'Bullish' | 'Bearish' | 'Neutral' | 'No data' | 'Unavailable';

const WORDS: Record<CheckVerdict, VerdictWord> = {
	BULLISH: 'Bullish',
	BEARISH: 'Bearish',
	NEUTRAL: 'Neutral',
	ABSENT: 'No data'
};

/** Sentence case; a failed read is "Unavailable", never "No data". */
export function verdictWord(verdict: CheckVerdict, failed = false): VerdictWord {
	return verdict === 'ABSENT' && failed ? 'Unavailable' : WORDS[verdict];
}

/** The order a tally names its counts in: the two sides, then the rest. */
const TALLY_ORDER: VerdictWord[] = ['Bullish', 'Bearish', 'Neutral', 'No data', 'Unavailable'];

/**
 * A group's rows counted by verdict, in lower case, a middle dot between:
 * "3 bullish · 2 neutral". Only the counts that are there — a group with no
 * bearish row does not say "0 bearish" — and a failed read is counted as
 * unavailable, apart from no data.
 */
export function tally(checks: readonly Pick<Check, 'verdict' | 'failed'>[]): string {
	const counts = new Map<VerdictWord, number>();
	for (const c of checks) {
		const word = verdictWord(c.verdict, c.failed === true);
		counts.set(word, (counts.get(word) ?? 0) + 1);
	}
	return TALLY_ORDER.filter((w) => counts.has(w))
		.map((w) => `${counts.get(w)} ${w.toLowerCase()}`)
		.join(' · ');
}

/**
 * A stable id for a check's row, from its full name: `signal-trend-ma20`. The
 * sentence's check names open the board at their row by it (#200).
 */
export function rowId(name: string): string {
	return `signal-${name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '')}`;
}
