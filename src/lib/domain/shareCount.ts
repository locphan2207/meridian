/**
 * The share count a short-interest figure is measured against: the filer's
 * own, from the cover page of its newest 10-Q or 10-K.
 *
 * ## Why the cover page, and not market cap over price
 *
 * Nasdaq publishes a market cap but no share count, and this figure used to be
 * recovered by dividing the one by the price. That is a number nobody
 * published: the cap was cached for hours and struck at another price than the
 * one it was divided by, and for a filer with several classes it is not clear
 * which classes the cap counts. A share count is a fact the company publishes —
 * every 10-Q and 10-K states it on the cover, as of a date a few weeks after
 * the quarter, as `dei:EntityCommonStockSharesOutstanding` — so it is read from
 * the publisher, as every other fact here is.
 *
 * ## Which classes
 *
 * FINRA's short interest is reported per listed symbol, so it is measured
 * against the class that symbol trades. A filer with one class states one
 * figure with no breakdown. A filer with several states one per class, on the
 * `StatementClassOfStockAxis` (`companyfacts` omits every broken-down fact,
 * which is why the filing's own instance is read): Alphabet's Class A, B and
 * C, Rivian's Class A and B. The cover also names, per listed class, its
 * `dei:TradingSymbol`, which is how GOOGL is tied to Class A and GOOG to
 * Class C — and Class B, which trades nowhere, belongs to neither.
 *
 * A filer with one listed class among several (Rivian) writes its symbol with
 * no breakdown and says which class it is only in the security's title,
 * "Class A common stock", so the class letter in the title is matched to the
 * class member's (`CommonClassAMember`). Exactly one match or nothing: a
 * guess between classes is a denominator nobody published.
 *
 * Summing every class instead would understate a listed class's short — the
 * short shares are all of the one class — and would count shares that cannot
 * be borrowed on the exchange at all.
 *
 * ## Absent means absent
 *
 * No figure on the cover (a fund, a foreign filer's 20-F, which this does not
 * read), or a figure that cannot be tied to the listed class, is no share count
 * — never the old guess.
 */

/** The cover-page facts this reads, as `server/xbrl.ts` `coverFacts` returns them. */
export type CoverConcept = 'EntityCommonStockSharesOutstanding' | 'TradingSymbol' | 'Security12bTitle';

export interface CoverFact {
	concept: CoverConcept;
	/** As written; a share count is parsed here. */
	value: string;
	/** The instant (or a duration's end) the fact is stated for, `YYYY-MM-DD`. */
	date: string;
	/** The `StatementClassOfStockAxis` member, `us-gaap:CommonClassAMember`; absent when unbroken. */
	class?: string;
}

export interface ShareCount {
	shares: number;
	/** The cover's date: when the filer counted them. */
	asOf: string;
	/** The class counted, when the filer breaks its count down by class. */
	class?: string;
}

export type ShareCountRead =
	| { count: ShareCount; absent?: undefined }
	/** `no-figure`: the cover states none. `no-class`: it states some, none tied to this symbol. */
	| { count?: undefined; absent: 'no-figure' | 'no-class' };

/** `BRK.B`, `BRK-B`, `brk/b` → `BRKB`. */
const symbolKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** `CommonClassAMember`, `CapitalClassCMember` → `A`, `C`. */
const memberLetter = (member: string) => member.match(/Class([A-Z])Member$/)?.[1];

/** "Class A common stock" → `A`. Undefined when the title names no single class. */
function titleLetter(title: string): string | undefined {
	const letters = [...title.matchAll(/\bclass\s+([A-Z])\b/gi)].map((m) => m[1].toUpperCase());
	return new Set(letters).size === 1 ? letters[0] : undefined;
}

/** The share count measured against `symbol`'s short interest, or why there is none. */
export function shareCountFor(symbol: string, facts: readonly CoverFact[]): ShareCountRead {
	const counts = facts
		.filter((f) => f.concept === 'EntityCommonStockSharesOutstanding')
		.map((f) => ({ ...f, shares: Number(f.value.trim()) }))
		.filter((f) => f.value.trim() !== '' && Number.isFinite(f.shares) && f.shares > 0);
	if (!counts.length) return { absent: 'no-figure' };

	// The cover's own date; an older count in the same document is a comparison.
	const asOf = counts.reduce((d, f) => (f.date > d ? f.date : d), counts[0].date);
	const current = counts.filter((f) => f.date === asOf);
	const of = (f: (typeof current)[number]): ShareCountRead => ({
		count: { shares: f.shares, asOf, ...(f.class ? { class: f.class } : {}) }
	});

	const key = symbolKey(symbol);
	const symbols = facts.filter((f) => f.concept === 'TradingSymbol' && symbolKey(f.value) === key);

	// The cover names this symbol's class outright.
	for (const s of symbols) {
		if (!s.class) continue;
		const hit = current.find((f) => f.class === s.class);
		if (hit) return of(hit);
	}

	// One figure, unbroken: the filer's whole count, which it states as one.
	const whole = current.filter((f) => !f.class);
	if (whole.length === 1) return of(whole[0]);

	// Several classes, one listed: tie the symbol to its class by the title's letter.
	if (symbols.some((s) => !s.class)) {
		const titles = facts.filter((f) => f.concept === 'Security12bTitle' && !f.class);
		const letter = titles.length === 1 ? titleLetter(titles[0].value) : undefined;
		if (letter) {
			const hits = current.filter((f) => f.class && memberLetter(f.class) === letter);
			if (hits.length === 1) return of(hits[0]);
		}
		// One class on the cover at all, broken down by habit: it is the listed one.
		if (current.length === 1) return of(current[0]);
	}

	return { absent: 'no-class' };
}

/** One row of a submissions record's `filings.recent`, as parallel arrays become rows. */
export interface RecentFiling {
	accession: string;
	form: string;
	filed: string;
}

/** The forms whose cover states the share count this reads. */
const PERIODIC = new Set(['10-Q', '10-K']);

/**
 * The newest 10-Q or 10-K: the cover with the latest share count. Amendments
 * are passed over — a 10-K/A often restates only Part III and carries no
 * instance worth reading — and so are a foreign filer's 20-F and 40-F, whose
 * cover counts are as of the fiscal year's end, months stale.
 */
export function latestPeriodic(recent: readonly RecentFiling[]): RecentFiling | undefined {
	let best: RecentFiling | undefined;
	for (const f of recent) if (PERIODIC.has(f.form) && f.accession && (!best || f.filed > best.filed)) best = f;
	return best;
}
