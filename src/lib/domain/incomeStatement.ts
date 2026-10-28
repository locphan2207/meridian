/**
 * One quarter's income statement, read out of SEC EDGAR's `companyfacts`.
 *
 * `companyfacts` is every figure a filer has ever tagged in XBRL, keyed by
 * concept: `us-gaap/Revenues` holds one entry per period per filing that
 * reported it. It is the filing itself rather than a vendor's restatement of
 * it, which is why it is authoritative for statement lines (`CLAUDE.md`, "one
 * upstream is authoritative per fact") — and it is raw, which is why this file
 * exists. Four things have to be decided before a figure is a line:
 *
 * **Which concept.** Filers tag the same line differently. META's revenue is
 * `RevenueFromContractWithCustomerExcludingAssessedTax`, NVDA's is `Revenues`,
 * JPM's is `RevenuesNetOfInterestExpense`; AMZN's sales and marketing is
 * `MarketingExpense`. `CONCEPTS` is an ordered fallback list per line, and the
 * first concept with a value for the period wins. A concept that is a *part* of
 * a line — `OtherNonoperatingIncomeExpense` is one piece of non-operating
 * income, not the total — is deliberately not on the list: a line read from a
 * part would be a wrong figure that looks exactly like a right one.
 *
 * **Which form.** 10-Q and 10-K only. MSFT's net income also appears under a
 * DEF 14A (the proxy's pay-versus-performance table), filed later than any
 * 10-K; reading the latest filing of any form would anchor on a proxy.
 *
 * **Which period.** The latest quarter any 10-Q or 10-K reports, and the same
 * quarter a year earlier (within a fortnight either way, because a 52/53-week
 * year moves its quarter ends — NVDA's are 26 July 2026 and 27 July 2025).
 * Where a period was reported more than once, the latest filing's figure is
 * the one read: the current 10-Q's comparative column is the year-ago quarter
 * as the company now states it, restatements included.
 *
 * **Fiscal Q4.** A 10-K reports the year, not its last quarter. Q4 is the year
 * less the first nine months (from the Q3 10-Q, which starts on the same day),
 * and every line computed that way is named in `derived` — the figure is
 * arithmetic on two filed numbers, not a filed number, and the panel marks it.
 *
 * Absent means absent: a line no concept answers for is left off, never zero.
 * Nothing here balances, fills or estimates a line; `incomeFlow.ts` decides
 * what the lines that exist can be drawn as, and refuses when they disagree.
 *
 * Pure. The server hands this the parsed JSON and caches what comes back.
 */

import type {
	ApiIncome,
	ApiIncomeAbsence,
	ApiIncomeLine,
	ApiIncomeLines,
	ApiIncomeQuarter,
	ApiIncomeStatement
} from '$lib/data/api';

/** One entry under `facts['us-gaap'][concept].units.USD`. */
export interface RawFact {
	/** Absent on an instant (a balance-sheet date), which no line here reads. */
	start?: string;
	end: string;
	val: number;
	accn: string;
	/** The *filing's* fiscal year and period, not necessarily this fact's. */
	fy?: number | null;
	fp?: string | null;
	form: string;
	filed: string;
}

/** The parts of a `companyfacts` document this module reads. */
export interface CompanyFacts {
	cik?: number;
	entityName?: string;
	facts?: Record<string, Record<string, { units?: Record<string, RawFact[]> } | undefined> | undefined>;
}

/**
 * The fallback list for each line, most specific to the filer's intent first.
 *
 * Revenue puts `RevenuesNetOfInterestExpense` first because a filer that tags
 * it is a bank or a broker, and for those it *is* the top line: their
 * `Revenues`, where filed, is gross of the interest they pay. Cost of revenue
 * puts the totals (`CostOfRevenue`, `CostOfGoodsAndServicesSold`) before the
 * narrower goods-only and ex-depreciation concepts, which a filer uses when it
 * has nothing broader.
 *
 * Sales and marketing reads `MarketingExpense` because that is AMZN's
 * statement line; it does not read `AdvertisingExpense` or
 * `MarketingAndAdvertisingExpense`, which most filers tag in a note as a part
 * of SG&A, so reading them as a line would split SG&A by a footnote.
 */
export const CONCEPTS: Record<ApiIncomeLine, readonly string[]> = {
	revenue: [
		'RevenuesNetOfInterestExpense',
		'Revenues',
		'RevenueFromContractWithCustomerExcludingAssessedTax',
		'RevenueFromContractWithCustomerIncludingAssessedTax',
		'SalesRevenueNet',
		'SalesRevenueGoodsNet'
	],
	costOfRevenue: [
		'CostOfRevenue',
		'CostOfGoodsAndServicesSold',
		'CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization',
		'CostOfGoodsSold',
		'CostOfGoodsSoldExcludingDepreciationDepletionAndAmortization'
	],
	grossProfit: ['GrossProfit'],
	researchAndDevelopment: [
		'ResearchAndDevelopmentExpense',
		'ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost'
	],
	sellingAndMarketing: ['SellingAndMarketingExpense', 'MarketingExpense'],
	generalAndAdministrative: ['GeneralAndAdministrativeExpense'],
	sellingGeneralAndAdministrative: ['SellingGeneralAndAdministrativeExpense'],
	operatingExpenses: ['OperatingExpenses'],
	operatingIncome: ['OperatingIncomeLoss'],
	nonOperating: ['NonoperatingIncomeExpense'],
	pretaxIncome: [
		'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest',
		'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'
	],
	incomeTax: ['IncomeTaxExpenseBenefit'],
	netIncome: ['NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'],
	netInterestIncome: ['InterestIncomeExpenseNet'],
	noninterestIncome: ['NoninterestIncome'],
	noninterestExpense: ['NoninterestExpense'],
	creditProvision: [
		'ProvisionForLoanLeaseAndOtherLosses',
		'ProvisionForLoanAndLeaseLosses',
		'FinancingReceivableCreditLossExpenseReversal'
	]
};

export const LINES = Object.keys(CONCEPTS) as ApiIncomeLine[];

/** The lines that decide which quarter is the latest. Every filer tags one of them. */
const ANCHORS: readonly ApiIncomeLine[] = ['netIncome', 'revenue'];

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const plusDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);

/** Duration bands, in days. A 13-week quarter is 91; a 52/53-week year 364 or 371. */
const isQuarter = (f: RawFact) => !!f.start && inBand(days(f.start, f.end), 80, 100);
const isYear = (f: RawFact) => !!f.start && inBand(days(f.start, f.end), 350, 380);
const isNineMonths = (f: RawFact) => !!f.start && inBand(days(f.start, f.end), 260, 285);
const inBand = (n: number, lo: number, hi: number) => n >= lo && n <= hi;

/** 10-Q, 10-K and their amendments. Not 20-F, 40-F, 8-K or a proxy. */
const isPeriodic = (f: RawFact) => /^10-[QK](\/A)?$/.test(f.form);

/** A quarter that ended more than this long ago is not "the latest" of anything. */
const STALE_DAYS = 400;

/** One line's figure for one quarter, and whether it was computed. */
interface Read {
	value: number;
	concept: string;
	derived: boolean;
	/** The fact the value came from: the quarter's own, or the year's for a derived Q4. */
	fact: RawFact;
	/** The quarter's first day — filed, or the day after the nine months for a derived Q4. */
	start: string;
}

/** Every periodic duration fact for a concept, in US dollars. */
function factsFor(doc: CompanyFacts, concept: string): RawFact[] {
	const units = doc.facts?.['us-gaap']?.[concept]?.units?.USD ?? [];
	return units.filter((f) => isPeriodic(f) && !!f.start && Number.isFinite(f.val));
}

/** The latest-filed of several reports of one figure: the company's current statement of it. */
function latestFiled(facts: RawFact[]): RawFact | undefined {
	let best: RawFact | undefined;
	for (const f of facts) if (!best || f.filed > best.filed) best = f;
	return best;
}

/**
 * One concept's value for the quarter ending on `end` (within `slack` days).
 *
 * Filed directly when a three-month fact ends there; otherwise the year less
 * its first nine months, which is how a fiscal Q4 is read out of a 10-K, and
 * marked derived. Both halves of that subtraction must be filed — a year with
 * no nine-month figure beside it gives nothing rather than a guess.
 */
function quarterOf(facts: RawFact[], end: string, slack: number): Read | undefined {
	const near = (f: RawFact) => Math.abs(days(f.end, end)) <= slack;

	const direct = latestFiled(facts.filter((f) => isQuarter(f) && near(f)));
	if (direct) return { value: direct.val, concept: '', derived: false, fact: direct, start: direct.start! };

	const year = latestFiled(facts.filter((f) => isYear(f) && near(f)));
	if (!year?.start) return undefined;
	const nine = latestFiled(
		facts.filter((f) => isNineMonths(f) && Math.abs(days(f.start!, year.start!)) <= 5)
	);
	if (!nine) return undefined;
	return {
		value: year.val - nine.val,
		concept: '',
		derived: true,
		fact: year,
		start: plusDays(nine.end, 1)
	};
}

/** The first concept on a line's list that answers for this quarter. */
function lineOf(
	doc: CompanyFacts,
	line: ApiIncomeLine,
	end: string,
	slack: number,
	prefer?: string
): Read | undefined {
	const order = prefer ? [prefer, ...CONCEPTS[line].filter((c) => c !== prefer)] : CONCEPTS[line];
	for (const concept of order) {
		const read = quarterOf(factsFor(doc, concept), end, slack);
		if (read) return { ...read, concept };
	}
	return undefined;
}

/**
 * The end of the latest quarter any 10-Q or 10-K reports.
 *
 * A quarter's own three-month fact, or a fiscal year whose end is later than
 * any quarter's — that year's last quarter is then the latest, read as Q4.
 */
function latestQuarterEnd(doc: CompanyFacts): string | undefined {
	let latest: string | undefined;
	for (const line of ANCHORS)
		for (const concept of CONCEPTS[line])
			for (const f of factsFor(doc, concept))
				if ((isQuarter(f) || isYear(f)) && (!latest || f.end > latest)) latest = f.end;
	return latest;
}

/** `Q1`…`Q4` from the anchor filing's own fiscal period; a 10-K's `FY` is its Q4. */
function fiscalQuarterOf(fp: string | null | undefined): 1 | 2 | 3 | 4 | undefined {
	if (fp === 'FY') return 4;
	const m = fp?.match(/^Q([1-4])$/);
	return m ? (Number(m[1]) as 1 | 2 | 3 | 4) : undefined;
}

function quarterAt(
	doc: CompanyFacts,
	end: string,
	prefer: Partial<Record<ApiIncomeLine, string>> = {}
): { quarter: ApiIncomeQuarter; anchor: Read; reads: Partial<Record<ApiIncomeLine, Read>> } | undefined {
	const lines: ApiIncomeLines = {};
	const derived: ApiIncomeLine[] = [];
	const reads: Partial<Record<ApiIncomeLine, Read>> = {};
	for (const line of LINES) {
		const read = lineOf(doc, line, end, 0, prefer[line]);
		if (!read) continue;
		reads[line] = read;
		lines[line] = read.value;
		if (read.derived) derived.push(line);
	}

	const anchor = ANCHORS.map((l) => reads[l]).find((r) => r !== undefined);
	if (!anchor) return undefined;
	return { quarter: { start: anchor.start, period: anchor.fact.end, lines, derived }, anchor, reads };
}

/**
 * The latest filed quarter and the same quarter a year earlier, or the reason
 * there is none.
 *
 * `now` is injected so a fixture keeps its meaning after the date moves on.
 */
export function incomeStatementOf(
	symbol: string,
	doc: CompanyFacts | null,
	now: number = Date.now()
): ApiIncome {
	const base = { symbol, at: now };
	const absent = (absent: ApiIncomeAbsence): ApiIncome => ({
		...base,
		...(doc?.entityName ? { filer: doc.entityName } : {}),
		absent
	});

	if (!doc) return absent('no-facts');
	const end = latestQuarterEnd(doc);
	if (!end) return absent('no-quarters');
	if (days(end, new Date(now).toISOString().slice(0, 10)) > STALE_DAYS) return absent('stale');

	const current = quarterAt(doc, end);
	if (!current) return absent('no-quarters');
	const { anchor } = current;

	// The year-ago quarter is found once, off the anchor line, and every other
	// line is then read at the date that found — so no line can pair this
	// quarter with a different year-ago quarter than its neighbours. Each line
	// tries the concept it was read under first, so a filer that renamed a
	// concept between the two years still compares like with like where it can.
	const prefer: Partial<Record<ApiIncomeLine, string>> = {};
	for (const line of LINES) if (current.reads[line]) prefer[line] = current.reads[line]!.concept;
	const yearAgo = ANCHORS.map((l) => lineOf(doc, l, plusDays(end, -364), 14, prefer[l])).find(
		(r) => r !== undefined
	);
	const prev = yearAgo ? quarterAt(doc, yearAgo.fact.end, prefer) : undefined;

	const fiscalQuarter = fiscalQuarterOf(anchor.fact.fp);
	return {
		...base,
		...(doc.entityName ? { filer: doc.entityName } : {}),
		statement: {
			...current.quarter,
			...(anchor.fact.fy ? { fiscalYear: anchor.fact.fy } : {}),
			...(fiscalQuarter ? { fiscalQuarter } : {}),
			form: anchor.fact.form,
			filed: anchor.fact.filed,
			accession: anchor.fact.accn,
			...(prev ? { prev: prev.quarter } : {})
		}
	};
}

/**
 * The filings a statement's figures were read from, latest first: the
 * statement's own, and — for a fiscal Q4, which is the year less nine months —
 * the third quarter's 10-Q that filed those nine months.
 *
 * What the segment read needs: a 10-K reports its segments for the year, so
 * its fourth quarter's segments are that filing's year less the 10-Q's nine
 * months, exactly as its lines are. Found off the anchor line, as the
 * statement was.
 */
export function filingsOf(doc: CompanyFacts, statement: ApiIncomeStatement): string[] {
	if (!statement.derived.length) return [statement.accession];
	const nineEnd = plusDays(statement.start, -1);
	for (const line of ANCHORS)
		for (const concept of CONCEPTS[line]) {
			const nine = latestFiled(
				factsFor(doc, concept).filter((f) => isNineMonths(f) && Math.abs(days(f.end, nineEnd)) <= 3)
			);
			if (nine && nine.accn !== statement.accession) return [statement.accession, nine.accn];
		}
	return [statement.accession];
}
