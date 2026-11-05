/**
 * What a component reads for one symbol.
 *
 * `api.ts` is the wire; this is what the browser assembles out of it. The two
 * are separate because they answer different questions: a response describes
 * one upstream read at one moment, while a view describes a symbol as the
 * screen currently knows it — a price that arrived a second ago joined to a
 * company record fetched twenty minutes ago joined to a crowd reading that may
 * never arrive at all.
 *
 * ## This replaced a god object, on purpose
 *
 * The shape here was once `Quote` in `types.ts`: forty required fields, every
 * one of them present for exactly thirteen hand-written symbols. That worked
 * only because the data was invented. Real upstreams do not agree on what they
 * carry — a fund has no P/E, a name with no listed options has no implied
 * volatility, a listing three weeks old has no beta — so a type demanding all
 * forty could only ever be satisfied by filling the gaps with something. The
 * old code filled them with a hash of the ticker.
 *
 * So the required fields are gone and the sub-records are kept whole and
 * nullable instead of being flattened. `view.company?.peTTM` is a value that is
 * either real or absent, and there is no third state where it is a number that
 * came from nowhere. Components read through the optional chain and render an
 * em dash when the answer is nothing — which is the honest thing to draw, and
 * the thing the previous version could never draw because it always had a
 * number to show.
 *
 * ## Freshness is a property of the view, not the fields
 *
 * Each part carries its own timestamp because each has its own cadence: the
 * snapshot refreshes on a timer, the company record stands for an hour, the
 * crowd for a few minutes. `stale` is about the *price*, since that is the only
 * part whose age changes what a reader should believe.
 */

import type {
	ApiCompany,
	ApiCrowd,
	ApiExtended,
	ApiSnapshot,
	PriceTier,
	SnapshotSource
} from './api';

/**
 * One symbol, as the screen knows it right now.
 *
 * Only `symbol` is guaranteed. Everything else is a question that may not have
 * been answered yet, or may have no answer — and those two cases are told apart
 * by `pending`, not by the fields themselves.
 */
export interface SymbolView {
	/** Always upper-case. The one thing that is never absent. */
	symbol: string;

	/* ---- Identity ---- */

	/**
	 * The company's name. From the company record, so it lands a beat after the
	 * price does; until then the symbol is its own best label.
	 */
	name?: string;
	sector?: string;
	industry?: string;

	/* ---- Price, from the snapshot ---- */

	px?: number;
	/** Day move in percent. */
	pct?: number;
	/** Day move in currency. Derived, since every upstream quotes one or other. */
	change?: number;
	open?: number;
	high?: number;
	low?: number;
	prevClose?: number;
	volume?: number;
	/** 30-day implied vol as a fraction. Options names only — Cboe carries it. */
	iv30?: number;
	/** Which upstream priced it: Nasdaq, through the server's price store. */
	source?: SnapshotSource;
	/** When Nasdaq answered for the price, epoch ms. */
	pricedAt?: number;
	/** The price store's tier: `slow` names are repriced every five minutes. */
	tier?: PriceTier;
	/** The tier's sweep interval, ms, as the server runs it. */
	refreshMs?: number;
	/** `live` in the session; `close` is the last regular close. */
	basis?: 'live' | 'close';
	/** For `close`, the session date it belongs to. */
	closeDate?: string;

	/* ---- The rest, kept whole ---- */

	/**
	 * Fundamentals, coverage, short interest, volatility, positioning, returns
	 * and the earnings date — exactly as the record arrived. Not flattened into
	 * this object, so that a caller can always tell which upstream a figure came
	 * from and whether the record is `partial`.
	 */
	company?: ApiCompany;

	/** Retail positioning. See `ApiCrowd` for what this is and is not. */
	crowd?: ApiCrowd;

	/** The pre- or post-market print, when the session has one. */
	extended?: ApiExtended;

	/* ---- How much to trust it ---- */

	/**
	 * True while the first read for this symbol is still out.
	 *
	 * The difference that matters: `pending` means "ask again in a moment",
	 * an absent field on a settled view means "there is none". Rendering both
	 * as an em dash would be the same mistake as rendering both as a number.
	 */
	pending: boolean;

	/**
	 * True when the price is older than the refresh interval should allow —
	 * a failed poll rather than a closed market. What raises the stale banner.
	 */
	stale: boolean;
}

/** A view with nothing in it yet. What a symbol looks like before it answers. */
export function emptyView(symbol: string): SymbolView {
	return { symbol: symbol.toUpperCase(), pending: true, stale: false };
}

/**
 * Fold a snapshot into a view.
 *
 * `change` is derived here rather than at each call site because the two
 * upstreams disagree about which of the pair they publish, and every consumer
 * wants both.
 */
export function withSnapshot(view: SymbolView, snap: ApiSnapshot): SymbolView {
	return {
		...view,
		px: snap.px,
		pct: snap.pct,
		change: snap.prevClose ? snap.px - snap.prevClose : undefined,
		open: snap.open,
		high: snap.high,
		low: snap.low,
		prevClose: snap.prevClose,
		volume: snap.volume,
		iv30: snap.iv30,
		source: snap.source,
		pricedAt: snap.at,
		tier: snap.tier,
		refreshMs: snap.refreshMs,
		basis: snap.basis,
		closeDate: snap.closeDate,
		pending: false,
		stale: false
	};
}

/**
 * Fold a company record into a view.
 *
 * Identity is promoted out of the record because it is the one part the shell
 * reads constantly — a watchlist row wants a name, not a record — while every
 * figure stays behind `company` so its provenance survives.
 */
export function withCompany(view: SymbolView, company: ApiCompany): SymbolView {
	return {
		...view,
		name: company.name || view.name,
		sector: company.sector ?? view.sector,
		industry: company.industry ?? view.industry,
		company,
		pending: false
	};
}

/**
 * Where the last price sits inside the 52-week range, 0–1.
 *
 * `undefined` when the range is unknown or degenerate. Both happen: a listing
 * younger than a year has no 52-week low, and a halted name can quote a range
 * of zero width, which would divide by nothing.
 */
export function rangePosition(view: SymbolView): number | undefined {
	const lo = view.company?.week52Low;
	const hi = view.company?.week52High;
	if (view.px === undefined || lo === undefined || hi === undefined) return undefined;
	if (hi <= lo) return undefined;
	return Math.min(1, Math.max(0, (view.px - lo) / (hi - lo)));
}

/**
 * The PEG ratio, or nothing.
 *
 * Trailing P/E over forward earnings growth. Absent unless both halves are
 * present *and* growth is positive — PEG against shrinking earnings is a
 * negative number that reads as "cheap", which is the opposite of what it
 * means. The version this replaced computed `pe / (forwardPe * 0.4)`, which
 * has no growth term in it at all and so was not a PEG ratio.
 */
export function peg(view: SymbolView): number | undefined {
	const pe = view.company?.peTTM;
	const growth = view.company?.earningsGrowthForward;
	if (pe === undefined || growth === undefined || growth <= 0) return undefined;
	return pe / growth;
}
