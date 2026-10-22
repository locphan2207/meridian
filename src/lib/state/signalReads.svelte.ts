import { untrack as peek } from 'svelte';
import type { ApiSignalRead } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import { emptyView, withCompany } from '$lib/data/view';
import type { Failure } from '$lib/domain/failure';
import { meterOf, readFor, type MeterRead, type ReadInputs } from '$lib/domain/signalRead';
import type { Read } from '$lib/domain/theRead';
import { bars } from './bars.svelte';
import { company } from './company.svelte';
import { crowd } from './crowd.svelte';
import { earningsHistory } from './earningsHistory.svelte';
import { ownership } from './ownership.svelte';
import { Resource } from './resource.svelte';

/**
 * Reads across the watchlist, and the one read the band draws.
 *
 * ## The band's inputs, in one place
 *
 * `bandInputs` is what the terminal page hands `readFor`: the daily bars, the
 * crowd, and the Ownership and Earnings tabs' own records, each failure
 * travelling with its record so a feed that is down is never read as a name
 * with no filings or no prints. `bandPending` is the condition the meter and
 * the signal board both wait on. They live here rather than on the page so the
 * rail can draw the open name's row from exactly what the band draws — not an
 * equal answer fetched a minute apart, the same one.
 *
 * ## Every other row, one request each
 *
 * A name that is not open has none of those five stores loaded, and loading
 * them for every row would be five requests per row and a year of bars and
 * fifty Form 4s per name in the browser. `/api/read` composes the same five
 * reads on the server with the same `readFor` and answers the meter alone.
 *
 * **One at a time, the open name first.** A cold row is about a dozen Nasdaq
 * reads behind one gate, paced at ten a second for the whole deployment. If a
 * twenty-name list asked at once it would put ~240 reads in that queue ahead of
 * the next symbol the reader opens. Serialised, at most one row's reads are in
 * the queue when the reader clicks, about a second at the pace — and the open
 * name's own row is asked first, where it shares every read with the band's
 * requests through the server's single flight and costs nothing extra.
 *
 * Rows are asked in list order, which is the order the rail draws them, so the
 * visible rows answer first on any list the rail does not have to scroll.
 */

/** The crowd's cadence, the shortest of the five inputs. */
const TTL_MS = 5 * 60_000;
/** A read with a failed input is asked again sooner — an outage is not "no data". */
const PARTIAL_TTL_MS = 60_000;

/** One composition at a time — see above. */
let running = false;
const waiting: (() => void)[] = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
	if (running) await new Promise<void>((go) => waiting.push(go));
	running = true;
	try {
		return await work();
	} finally {
		const next = waiting.shift();
		if (next) next();
		else running = false;
	}
}

const reads = new Resource<ApiSignalRead>(
	(symbol, signal) =>
		inTurn(() => (provider.signalRead ? provider.signalRead(symbol, signal) : Promise.resolve(null))),
	{ ttl: TTL_MS }
);

/** What the band's read is built from, for one symbol. Pure reads. */
export function bandInputs(symbol: string): ReadInputs {
	return {
		daily: bars.daily(symbol),
		crowd: crowd.get(symbol),
		ownership: ownership.get(symbol),
		ownershipFailure: ownership.failure(symbol),
		earnings: earningsHistory.get(symbol),
		earningsFailure: earningsHistory.failure(symbol)
	};
}

/**
 * Whether any of the band's five reads is still out.
 *
 * It matters because `checksFor` returns `ABSENT` for a missing input, which
 * is a real verdict for a thinly-covered name and indistinguishable from one
 * that simply has not loaded. Pure — `pending`/`settled` never start a
 * request, so this is safe in a `$derived`.
 */
export function bandPending(symbol: string): boolean {
	return (
		bars.dailyPending(symbol) ||
		!company.get(symbol).settled ||
		!crowd.settled(symbol) ||
		!ownership.settled(symbol) ||
		!earningsHistory.settled(symbol)
	);
}

/** Every one of the band's reads has come back for this symbol, whatever it said. */
function bandSettled(symbol: string): boolean {
	return (
		bars.settled(symbol, '1Y') &&
		company.get(symbol).settled &&
		crowd.settled(symbol) &&
		ownership.settled(symbol) &&
		earningsHistory.settled(symbol)
	);
}

class SignalReadsState {
	/**
	 * Asks for every listed symbol's read that is missing or stale, `open` first.
	 *
	 * Idempotent and TTL-gated like every loader here, so the rail calls it from
	 * an effect and a timer freely.
	 */
	want(symbols: string[], open?: string): void {
		const order = open && symbols.includes(open) ? [open, ...symbols.filter((s) => s !== open)] : symbols;
		for (const symbol of order) {
			const key = symbol.toUpperCase();
			const held = peek(() => reads.get(key));
			const retry = held !== undefined && held.partial.length > 0 && Date.now() - held.at > PARTIAL_TTL_MS;
			reads.load(key, retry);
		}
	}

	/**
	 * The row's meter.
	 *
	 * For the symbol the terminal has open, once its own reads are in, this is
	 * the band's read itself — `readFor` over the band's stores — so the open
	 * row and the band are one computation drawn twice. Every other row is the
	 * server's `readFor` over the same compositions.
	 */
	get(symbol: string, open: string): MeterRead | undefined {
		const key = symbol.toUpperCase();
		if (key === open && bandSettled(key)) return meterOf(this.band(key));
		return reads.get(key);
	}

	pending(symbol: string): boolean {
		return reads.pending(symbol.toUpperCase());
	}

	failure(symbol: string): Failure | undefined {
		return reads.failure(symbol.toUpperCase());
	}

	/**
	 * The band's read for a symbol, from its stores.
	 *
	 * The view is the company record alone: the checks read nothing else of it
	 * (`domain/signalRead.ts`), and leaving the live price out keeps a twenty-
	 * second tick from recomputing a year of indicators.
	 */
	band(symbol: string): Read {
		const record = company.get(symbol).company;
		const view = record ? withCompany(emptyView(symbol), record) : emptyView(symbol);
		return readFor(view, bandInputs(symbol));
	}
}

export const signalReads = new SignalReadsState();
