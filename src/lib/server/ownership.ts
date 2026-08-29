/**
 * The ownership record — who holds a name, and who has been trading it.
 *
 * Two upstream reads settled independently, for the reason every composition
 * here settles rather than chains: a name can have a full 13F register and no
 * Form 4s on file, or the reverse, and neither is an error. An ETF has no
 * insiders at all. `partial` names the reads that *failed*, which is a
 * different thing from a read that came back empty, and the tab draws them
 * differently — a scoped error against a dead upstream, an em dash against a
 * name nobody has filed on.
 *
 * The classification happens here rather than in the source module, because
 * `domain/ownership.ts` is where the decision lives and it is unit-tested
 * there: whether a transaction was a decision or a timetable is the whole
 * reading this tab offers, and it is not a property of Nasdaq's JSON.
 */

import {
	insiderSentence,
	institutionalSentence,
	kindOf,
	modalFilingDate,
	netChange,
	type Holder,
	type InsiderSummary,
	type InsiderTrade,
	type OwnershipSummary
} from '$lib/domain/ownership';
import { insiderTrades, institutionalHoldings } from './sources/nasdaq';

export interface OwnershipRecord {
	symbol: string;

	/** One sentence over the Form 4s. Always present — it has a shape for "none". */
	insiderSentence: string;
	insiderSummary: InsiderSummary;
	trades: InsiderTrade[];

	/** One sentence over the 13Fs. */
	institutionalSentence: string;
	institutional: OwnershipSummary;
	holders: Holder[];
	/**
	 * The quarter most of the register filed to.
	 *
	 * On the wire rather than derived on the client so the panel's staleness
	 * marks and its sentence cannot disagree about which round is current.
	 */
	modalFiling?: string;
	/** Shares added less shares trimmed across the register. */
	net?: number;

	/** Upstreams that failed. Empty is the normal case, including for a name with no filings. */
	partial: string[];
	at: number;
}

function settled<T>(result: PromiseSettledResult<T>): T | undefined {
	return result.status === 'fulfilled' ? result.value : undefined;
}

export async function ownership(symbol: string): Promise<OwnershipRecord> {
	const [insiderRes, holdingsRes] = await Promise.allSettled([
		insiderTrades(symbol),
		institutionalHoldings(symbol)
	]);

	const partial: string[] = [];
	if (insiderRes.status === 'rejected') partial.push('nasdaq/insider');
	if (holdingsRes.status === 'rejected') partial.push('nasdaq/holdings');

	const insider = settled(insiderRes) ?? undefined;
	const holdings = settled(holdingsRes) ?? undefined;

	const trades: InsiderTrade[] = (insider?.trades ?? []).map((t) => ({
		...t,
		kind: kindOf(t.type)
	}));

	const holders: Holder[] = holdings?.holders ?? [];
	const institutional: OwnershipSummary = {
		institutionalPct: holdings?.summary.institutionalPct,
		holders: holdings?.summary.holders,
		sharesHeld: holdings?.summary.sharesHeld,
		value: holdings?.summary.value,
		increasedHolders: holdings?.summary.increasedHolders,
		increasedShares: holdings?.summary.increasedShares,
		decreasedHolders: holdings?.summary.decreasedHolders,
		decreasedShares: holdings?.summary.decreasedShares,
		newHolders: holdings?.summary.newHolders,
		newShares: holdings?.summary.newShares,
		soldOutHolders: holdings?.summary.soldOutHolders,
		soldOutShares: holdings?.summary.soldOutShares
	};

	return {
		symbol,
		insiderSentence: insiderSentence(symbol, trades),
		insiderSummary: insider?.summary ?? {},
		trades,
		institutionalSentence: institutionalSentence(symbol, institutional, holders),
		institutional,
		holders,
		modalFiling: modalFilingDate(holders),
		net: netChange(institutional),
		partial,
		at: Date.now()
	};
}
