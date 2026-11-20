/**
 * Daily bars in today's shares.
 *
 * Every daily-bar read that prices, draws or judges a name goes through
 * `dailyBars` rather than `nasdaq.bars`: the chart and its means, the checks,
 * the headline's confirmed close and the extended print measured from it, the
 * company record's returns and volatility, and the screener's columns. For a
 * name with no split on Nasdaq's calendar — every name but a few dozen — it is
 * `nasdaq.bars` and one cached calendar read; nothing else goes on the wire.
 *
 * For a name with one that has taken effect, the series is adjusted only when
 * the read itself shows it was not (`domain/splits.ts` `splitAdjust`): the
 * evidence is Nasdaq's restated previous close from the `rs` chart read — the
 * same cached read `1D` makes — or the series' own bar on the split's day.
 * Nasdaq restates its history some time after the split, and from then on the
 * same evidence says "adjusted" and nothing here touches it. A split whose
 * state cannot be told is left as read and logged once an hour.
 *
 * Nothing on screen says a figure was adjusted (owner, 20 November 2026): once
 * a split is effective every price — the headline's close before the open,
 * the extended print's basis, the bars, the chart, its means, the stored
 * sessions — is in post-split shares, silently, with no label or note.
 *
 * The calendar failing is no split known: the bars as read, and an extended
 * print whose move a split would explain is shown without one
 * (`domain/splits.ts` `plausibleMove`). A ratio is never inferred.
 */

import { easternDate } from '$lib/domain/extendedBasis';
import { effectiveSplits, splitAdjust, type Split } from '$lib/domain/splits';
import * as nasdaq from './sources/nasdaq';

/** The splits in effect today for one name, oldest first; none when the calendar failed. */
export async function splitsOf(symbol: string, now = new Date()): Promise<Split[]> {
	try {
		return effectiveSplits(await nasdaq.splits(), symbol, easternDate(now));
	} catch {
		return [];
	}
}

const told = new Map<string, number>();

/** `nasdaq.bars`, with each effective split the read does not carry applied once. */
export async function dailyBars(symbol: string, days: number): Promise<nasdaq.Bar[]> {
	const sym = symbol.toUpperCase();
	const [bars, splits] = await Promise.all([nasdaq.bars(sym, days), splitsOf(sym)]);
	if (!splits.length || !bars.length) return bars;

	const restated = await nasdaq.restatedPrevClose(sym).catch(() => undefined);
	const out = splitAdjust(bars, splits, restated);
	for (const s of out.unresolved) {
		const key = `${sym}:${s.date}`;
		if (Date.now() - (told.get(key) ?? 0) < 60 * 60_000) continue;
		told.set(key, Date.now());
		console.warn(
			`[splits] ${sym} ${s.ratio} on ${s.date}: cannot tell whether the daily bars carry it; served as read`
		);
	}
	return out.bars;
}
