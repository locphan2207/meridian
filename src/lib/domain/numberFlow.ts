import { NONE } from './format';

/**
 * Pure digit-reel tokenization for `NumberFlow` (#500).
 *
 * Splits a formatted numeric string (such as `"345.67"`, `"1,234.56"`,
 * `"0.42"`, `"−12.34%"`) into a sequence of digit and static-symbol tokens
 * whose keys are anchored to place value from the decimal point outward:
 *
 *   - Integer digits count right-to-left: `int-0` (10^0), `int-1` (10^1), ...
 *   - Grouping commas anchor to the place boundary beside them: `sep-3`, `sep-6`, ...
 *   - The decimal point is `dec`.
 *   - Fractional digits count left-to-right: `frac-1` (10^-1), `frac-2` (10^-2), ...
 *   - Leading prefixes (`$`, `−`, `+`) and trailing suffixes (`%`, `B`, ...) keep
 *     `pre-*` and `suf-*` keys.
 *
 * Anchoring by place value prevents column identity shifts when a number crosses
 * a power-of-ten boundary (e.g. `99.95` → `100.05` or `999.99` → `1,000.00`):
 * shared places roll cleanly in place while newly introduced higher places
 * mount at their target digit without rolling up from zero.
 *
 * Absent inputs (`undefined`, empty string, or `NONE`) return `absent: true`
 * with an empty token list so callers render an honest em dash rather than
 * spinning reels from zero.
 */

export type NumberToken =
	| { kind: 'digit'; key: string; digit: number; char: string }
	| { kind: 'symbol'; key: string; char: string };

export interface NumberFlowParts {
	/** True when the input is absent (`undefined`, empty, `NONE`) or contains no digits. */
	absent: boolean;
	/** Clean single-string representation for screen readers and absent fallback. */
	text: string;
	/** Place-value-keyed tokens in left-to-right display order; empty when `absent`. */
	tokens: NumberToken[];
}

const isDigit = (ch: string): boolean => ch >= '0' && ch <= '9';

/**
 * Tokenize a formatted numeric string into stable right-aligned place-value columns.
 */
export function tokenizeNumber(value: string | undefined): NumberFlowParts {
	if (value === undefined) {
		return { absent: true, text: NONE, tokens: [] };
	}

	const trimmed = value.trim();
	if (!trimmed || trimmed === NONE) {
		return { absent: true, text: NONE, tokens: [] };
	}

	let firstDigit = -1;
	let lastDigit = -1;
	for (let i = 0; i < trimmed.length; i += 1) {
		if (isDigit(trimmed[i])) {
			if (firstDigit === -1) firstDigit = i;
			lastDigit = i;
		}
	}

	if (firstDigit === -1) {
		return { absent: true, text: trimmed, tokens: [] };
	}

	// Leading decimal like ".42" belongs to the numeric core rather than a prefix.
	const coreStart = firstDigit > 0 && trimmed[firstDigit - 1] === '.' ? firstDigit - 1 : firstDigit;
	const prefix = trimmed.slice(0, coreStart);
	const core = trimmed.slice(coreStart, lastDigit + 1);
	const suffix = trimmed.slice(lastDigit + 1);

	const dotIdx = core.indexOf('.');
	const intPart = dotIdx === -1 ? core : core.slice(0, dotIdx);
	const fracPart = dotIdx === -1 ? '' : core.slice(dotIdx + 1);

	const tokens: NumberToken[] = [];

	for (let i = 0; i < prefix.length; i += 1) {
		tokens.push({ kind: 'symbol', key: `pre-${i}`, char: prefix[i] });
	}

	// Key integer digits and thousands separators right-to-left from the decimal point.
	const intTokens: NumberToken[] = [];
	let intPlace = 0;
	const sepCounts = new Map<number, number>();
	for (let i = intPart.length - 1; i >= 0; i -= 1) {
		const ch = intPart[i];
		if (isDigit(ch)) {
			intTokens.push({ kind: 'digit', key: `int-${intPlace}`, digit: Number(ch), char: ch });
			intPlace += 1;
		} else {
			const seen = sepCounts.get(intPlace) ?? 0;
			sepCounts.set(intPlace, seen + 1);
			const key = seen === 0 ? `sep-${intPlace}` : `sep-${intPlace}-${seen}`;
			intTokens.push({ kind: 'symbol', key, char: ch });
		}
	}
	intTokens.reverse();
	tokens.push(...intTokens);

	if (dotIdx !== -1) {
		tokens.push({ kind: 'symbol', key: 'dec', char: '.' });
		let fracPlace = 1;
		let fracSym = 0;
		for (let i = 0; i < fracPart.length; i += 1) {
			const ch = fracPart[i];
			if (isDigit(ch)) {
				tokens.push({ kind: 'digit', key: `frac-${fracPlace}`, digit: Number(ch), char: ch });
				fracPlace += 1;
			} else {
				tokens.push({ kind: 'symbol', key: `frac-sym-${fracSym}`, char: ch });
				fracSym += 1;
			}
		}
	}

	for (let i = 0; i < suffix.length; i += 1) {
		tokens.push({ kind: 'symbol', key: `suf-${i}`, char: suffix[i] });
	}

	return { absent: false, text: trimmed, tokens };
}
