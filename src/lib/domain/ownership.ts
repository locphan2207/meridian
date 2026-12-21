/**
 * Who owns a name, and who has been trading it — the pure half.
 *
 * The panel answers two questions with one vocabulary, and both of them turn on
 * a distinction the upstream carries but does not draw:
 *
 * **A scheduled sale is not a decision.** Nasdaq's Form 4 feed reports
 * `Automatic Sell` for a disposal under a pre-arranged 10b5-1 plan and `Sell`
 * for one the insider chose to make. Those are different facts — the first was
 * set months before the price it printed at, the second was a judgement made
 * that week — and a panel that adds them into one "insider selling" figure has
 * destroyed the only part worth reading. `kindOf` is that split, and
 * `isDiscretionary` is what the sentence and the default filter are built on.
 *
 * **A 13F is filed per holder, not per market.** The register comes back with
 * a date on every row, and they are not the same date: NVDA's largest holder
 * filed to 31 December while the rest of the top ten filed to 30 June. A single
 * "change" column across those rows compares two different quarters, so the
 * date travels with the row and `staleAgainst` names the ones that are behind.
 *
 * Pure, like everything in this directory — the classification and the
 * sentences are testable without a browser, and the components below just
 * render what these return.
 */

import { shares as fmtShares } from './format';

/* ---- Insider transactions ------------------------------------------------ */

/**
 * What a Form 4 line actually represents.
 *
 * `other` exists because the upstream's vocabulary is open — it publishes
 * whatever the filing said — and inventing a category for an unrecognised word
 * would be worse than admitting we do not know what it is.
 */
export type TradeKind =
	| 'market-buy'
	| 'market-sell'
	| 'scheduled-sell'
	| 'grant'
	| 'disposal'
	| 'other';

/** One insider transaction, normalised. */
export interface InsiderTrade {
	insider: string;
	/** The insider's role, in the filing's words — `Director`, `Officer`. */
	relation: string;
	/** `YYYY-MM-DD`. */
	date: string;
	/** The upstream's own word for the transaction, kept for display. */
	type: string;
	kind: TradeKind;
	shares: number;
	/**
	 * Execution price, absent where there was not one.
	 *
	 * A grant has no market price and the feed reports `$0.00` for it. That is
	 * an absence wearing a number's clothes, and the source layer coerces it
	 * with `positive()` so it arrives here as `undefined` — never as a trade
	 * that happened at zero.
	 */
	price?: number;
	/** Shares held after the transaction, as reported. */
	heldAfter?: number;
	/** Direct holding, as opposed to through a trust or partnership. */
	direct: boolean;
}

/** The upstream's counters, which come from a different table to the rows. */
export interface InsiderSummary {
	buys3m?: number;
	sells3m?: number;
	sharesBought3m?: number;
	sharesSold3m?: number;
	trades12m?: number;
	sharesBought12m?: number;
	sharesSold12m?: number;
	sharesTraded12m?: number;
}

/**
 * Which kind of transaction a filing's wording describes.
 *
 * Matched on the upstream's phrasing rather than on an enum, because there is
 * no enum — Nasdaq publishes the filing's own words. The order matters: "Non
 * Open Market" has to be tested before the bare buy and sell verbs, or an
 * `Acquisition (Non Open Market)` classifies as a purchase and a grant of
 * restricted stock is reported as an insider buying his own company.
 */
export function kindOf(transactionType: string): TradeKind {
	const t = transactionType.trim().toLowerCase();
	if (!t) return 'other';

	if (t.includes('non open market')) {
		if (t.includes('acquisition')) return 'grant';
		if (t.includes('disposition')) return 'disposal';
		return 'other';
	}

	if (t.includes('automatic')) return t.includes('buy') ? 'market-buy' : 'scheduled-sell';
	if (t.includes('sell') || t.includes('sale') || t.includes('disposition')) return 'market-sell';
	if (t.includes('buy') || t.includes('purchase') || t.includes('acquisition')) return 'market-buy';

	return 'other';
}

/**
 * Whether this was a decision taken at the price it printed at.
 *
 * The whole panel hangs off this. A grant, a scheduled disposal and an
 * automatic exercise all happened on a timetable; an open-market buy or sell is
 * someone acting on what they know today.
 */
export function isDiscretionary(kind: TradeKind): boolean {
	return kind === 'market-buy' || kind === 'market-sell';
}

/**
 * Which way a transaction moved the insider's stake.
 *
 * `up` is a purchase and `down` is a sale; buys and sells are sentiment-related
 * positioning and render in the verdict pair (`--verdict-bull-*` /
 * `--verdict-bear-*`) rather than price `--up` / `--down` (design rule 3). A
 * scheduled-plan sale counts: it was decided months earlier, but shares still
 * went to market, and the fill of `tradeMark` is what says whether it was a
 * decision. A grant, a non-market transfer and an unrecognised word are none of
 * these, so they have no direction rather than a guessed one.
 */
export function tradeDirection(kind: TradeKind): 'up' | 'down' | undefined {
	if (kind === 'market-buy') return 'up';
	if (kind === 'market-sell' || kind === 'scheduled-sell') return 'down';
	return undefined;
}

/**
 * The mark drawn before a transaction's words (#243).
 *
 * The insider sentence turns on a scheduled sale against a discretionary one,
 * so the register draws that difference as a shape rather than leaving it to
 * one word in a column: a scheduled-plan sale is a hollow ring and any other
 * sale a filled dot, both in `--verdict-bear-strong` (`tone: 'loss'`); a buy is
 * a filled dot in `--verdict-bull-strong` (`tone: 'gain'`); a grant, a transfer
 * or an unrecognised word is a short neutral dash (`--verdict-neutral`). Filled
 * is the decision taken at market, hollow the timetable, and the colour is
 * `tradeDirection`'s, so a dash is exactly the kinds with no direction. The
 * words stay beside it, so the mark is never the only cue.
 */
export interface TradeMark {
	shape: 'ring' | 'dot' | 'dash';
	tone: 'gain' | 'loss' | 'neutral';
}

export function tradeMark(kind: TradeKind): TradeMark {
	switch (kind) {
		case 'scheduled-sell':
			return { shape: 'ring', tone: 'loss' };
		case 'market-sell':
			return { shape: 'dot', tone: 'loss' };
		case 'market-buy':
			return { shape: 'dot', tone: 'gain' };
		default:
			return { shape: 'dash', tone: 'neutral' };
	}
}

interface Actor {
	insider: string;
	shares: number;
	prints: number;
	low?: number;
	high?: number;
}

/** The insider who moved the most stock on one side, and how they did it. */
function largestActor(trades: InsiderTrade[], kind: TradeKind): Actor | undefined {
	const byInsider = new Map<string, Actor>();

	for (const t of trades) {
		if (t.kind !== kind || t.shares <= 0) continue;
		const found = byInsider.get(t.insider) ?? {
			insider: t.insider,
			shares: 0,
			prints: 0,
		};
		found.shares += t.shares;
		found.prints += 1;
		if (t.price !== undefined) {
			found.low =
				found.low === undefined ? t.price : Math.min(found.low, t.price);
			found.high =
				found.high === undefined ? t.price : Math.max(found.high, t.price);
		}
		byInsider.set(t.insider, found);
	}

	return [...byInsider.values()].sort((a, b) => b.shares - a.shares)[0];
}

/** `COXE TENCH` -> `Coxe, Tench`. The feed shouts; the panel does not. */
export function titleCase(name: string): string {
	return name
		.trim()
		.toLowerCase()
		.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function priceClause(actor: Actor): string {
	if (actor.low === undefined || actor.high === undefined) return '';
	if (actor.low === actor.high) return `, at ${actor.low.toFixed(2)}`;
	return `, between ${actor.low.toFixed(2)} and ${actor.high.toFixed(2)}`;
}

function printsClause(actor: Actor): string {
	return actor.prints === 1
		? 'in one open-market print'
		: `across ${actor.prints} open-market prints`;
}

/**
 * One sentence over the insider register.
 *
 * Four shapes, and which one is used is itself the reading: whether anything on
 * file was a decision, and if so, whose and which way. The sentence never
 * asserts a direction from the counters alone — those come from a different
 * upstream table than the rows and do not reconcile with them, so what it
 * describes is always the transactions actually on screen.
 */
export function insiderSentence(symbol: string, trades: InsiderTrade[]): string {
	if (!trades.length) return `No insider transactions are on file for ${symbol}.`;

	const buyer = largestActor(trades, 'market-buy');
	const seller = largestActor(trades, 'market-sell');

	if (!buyer && !seller) {
		const scheduled = trades.filter((t) => t.kind === 'scheduled-sell').length;
		return scheduled
			? `Nothing here was a decision — every transaction on file is a grant or a scheduled-plan sale.`
			: `Every transaction on file for ${symbol} is a grant or a non-market transfer.`;
	}

	if (buyer && seller) {
		return `Open-market trades run both ways — ${titleCase(buyer.insider)} bought ${fmtShares(buyer.shares)} shares, ${titleCase(seller.insider)} sold ${fmtShares(seller.shares)}.`;
	}

	if (buyer) {
		return `Someone is buying at market — ${titleCase(buyer.insider)} took ${fmtShares(buyer.shares)} shares ${printsClause(buyer)}${priceClause(buyer)}.`;
	}

	const s = seller as Actor;
	return `The selling is discretionary, not just scheduled — ${titleCase(s.insider)} sold ${fmtShares(s.shares)} shares ${printsClause(s)}${priceClause(s)}.`;
}

/* ---- Institutional holdings ---------------------------------------------- */

/** One holder's line on the register. */
export interface Holder {
	name: string;
	/** The quarter this holder filed to, `YYYY-MM-DD`. */
	filed: string;
	sharesHeld: number;
	/** Change since the holder's previous filing. Negative for a trim. */
	sharesChange?: number;
	changePct?: number;
	/** Position value in whole currency units. */
	value?: number;
}

/** The aggregate counters, as the upstream reports them. */
export interface OwnershipSummary {
	/** Percent of shares outstanding held by institutions. */
	institutionalPct?: number;
	holders?: number;
	sharesHeld?: number;
	/** Total value of all reported holdings, in whole currency units. */
	value?: number;
	increasedHolders?: number;
	increasedShares?: number;
	decreasedHolders?: number;
	decreasedShares?: number;
	newHolders?: number;
	newShares?: number;
	soldOutHolders?: number;
	soldOutShares?: number;
}

/**
 * The date most of the register filed to.
 *
 * The modal date rather than the newest, because the newest is one early filer
 * and would mark the whole rest of the table stale. What this is for is the
 * opposite case — spotting the holder who has *not* filed for the quarter
 * everyone else has.
 */
export function modalFilingDate(holders: Holder[]): string | undefined {
	const counts = new Map<string, number>();
	for (const h of holders) {
		if (h.filed) counts.set(h.filed, (counts.get(h.filed) ?? 0) + 1);
	}

	let best: string | undefined;
	let bestCount = 0;
	for (const [date, count] of counts) {
		// Ties go to the later date: two filing rounds equally represented means
		// the round is turning over, and the newer one is the current quarter.
		if (
			count > bestCount ||
			(count === bestCount && best !== undefined && date > best)
		) {
			best = date;
			bestCount = count;
		}
	}
	return best;
}

/**
 * Whether this holder's filing is behind the round the rest of the table is on.
 *
 * Strictly earlier, not "older than n days": what makes a row incomparable is
 * that it reports a different quarter, and a filing three days early is the
 * same quarter as one three days late.
 */
export function staleAgainst(holder: Holder, modal: string | undefined): boolean {
	if (!modal || !holder.filed) return false;
	return holder.filed < modal;
}

/** Shares added less shares trimmed, or undefined when neither side reported. */
export function netChange(summary: OwnershipSummary): number | undefined {
	const up = summary.increasedShares;
	const down = summary.decreasedShares;
	if (up === undefined && down === undefined) return undefined;
	return (up ?? 0) - (down ?? 0);
}

/**
 * Which way a holding changed, by sign.
 *
 * Zero is flat and absent is unknown, and neither is a direction — a holder
 * who reported no change is not drawn as having added.
 */
export function changeDirection(change: number | undefined): 'up' | 'down' | undefined {
	if (change === undefined || change === 0 || Number.isNaN(change)) return undefined;
	return change > 0 ? 'up' : 'down';
}

/**
 * One sentence over the institutional register.
 *
 * It reports the net and then, when there is one, the caveat that makes the net
 * softer than it looks — a top holder still reporting an older quarter. That
 * clause is the whole reason this panel draws a per-row date, so the sentence
 * says it rather than leaving it to be noticed.
 */
export function institutionalSentence(
	symbol: string,
	summary: OwnershipSummary,
	holders: Holder[]
): string {
	const pct = summary.institutionalPct;
	const net = netChange(summary);

	if (pct === undefined && net === undefined) {
		return `No institutional holdings are on file for ${symbol}.`;
	}

	const held =
		pct === undefined
			? `Institutions have filed on ${symbol}`
			: `Institutions hold ${pct.toFixed(1)}% of ${symbol}`;

	const direction =
		net === undefined
			? ''
			: net > 0
				? ` and added ${fmtShares(net)} shares on net`
				: net < 0
					? ` and trimmed ${fmtShares(-net)} shares on net`
					: ' and finished the round flat';

	const modal = modalFilingDate(holders);
	const behind = holders.filter((h) => staleAgainst(h, modal));

	if (!behind.length) return `${held}${direction}.`;

	// Named only when it is the largest holder, because that is when the caveat
	// changes the reading rather than decorating it.
	const largest = [...holders].sort((a, b) => b.sharesHeld - a.sharesHeld)[0];
	const leadIsBehind = largest && staleAgainst(largest, modal);

	return leadIsBehind
		? `${held}${direction} — though the largest holder on the register has not filed for the current quarter.`
		: `${held}${direction} — though ${behind.length} of these holders are still reporting an earlier quarter.`;
}
