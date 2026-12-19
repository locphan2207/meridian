import { untrack as peek } from 'svelte';
import { isLocked, type ApiSignalRead } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import { emptyView, withCompany } from '$lib/data/view';
import type { Failure } from '$lib/domain/failure';
import { meterOf, readFor, type MeterRead, type ReadInputs } from '$lib/domain/signalRead';
import { partialRetryDelay } from '$lib/domain/partialBackoff';
import { droppedReads, nextTurn } from '$lib/domain/readQueue';
import type { Read } from '$lib/domain/theRead';
import { bars } from './bars.svelte';
import { company } from './company.svelte';
import { crowd } from './crowd.svelte';
import { earningsHistory } from './earningsHistory.svelte';
import { ownership } from './ownership.svelte';
import { notes } from './notes.svelte';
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
 * **One at a time, the open name first, and never over its band.** A cold
 * row is about fifteen Nasdaq reads behind one gate, paced at ten a second for
 * the whole deployment. If a twenty-name list asked at once it would put ~300
 * reads in that queue ahead of the next symbol the reader opens. Serialised,
 * and held while the open name's own reads are out, at most the remainder of
 * one row's reads are ahead of the band — and the open name's own row is
 * asked first, where it shares every read with the band's requests through the
 * server's single flight and costs nothing extra.
 *
 * Rows are asked in list order, which is the order the rail draws them, so the
 * visible rows answer first on any list the rail does not have to scroll — but
 * the open name is picked at the moment a turn starts (`domain/readQueue.ts`),
 * so it is first even when the rail asked before the selection landed.
 */

/**
 * Fifteen minutes, three times the crowd's five — deliberately slower than the
 * fastest input. The crowd is three Stocktwits pages per name, an upstream
 * with no published limit that nothing else here polls on a timer, and a rail
 * refreshing twenty names every five minutes would ask it 720 times an hour
 * for one reader. Fifteen is the crowd's own stale-while-revalidate window,
 * and the open name's row is the band's read whatever this says.
 */
const TTL_MS = 15 * 60_000;
/**
 * A read with a failed input is asked again sooner — an outage is not "no
 * data" — but each consecutive partial answer doubles the wait up to `TTL_MS`
 * (`domain/partialBackoff.ts`), so a lasting outage is not asked every minute.
 * Per symbol: the answer's time last counted, and how many partials in a row.
 * Plain bookkeeping, read only in `want`; nothing draws from it.
 */
const partials = new Map<string, { at: number; n: number }>();

/** One composition at a time — see above. */
let running = false;
/** Rows waiting their turn; which goes next is decided in `pump`, not here. */
const waiting: { key: string; go: () => void }[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
/** The name the terminal has open, as the rail last said. */
let open = '';
/**
 * The one row whose composition is on the wire, as distinct from the rows
 * queued behind it — `reading()`. Written only by `pump`, never by an effect.
 */
let current = $state<string | null>(null);

/**
 * The open name's band is still loading. While it is, the queue starts
 * nothing: a row already out finishes, and the next waits, so the band's reads
 * are never queued behind more than the remainder of one row's. In-flight
 * rather than unsettled, so a name that is selected but not loading — on the
 * map, say — never holds the rail up.
 */
function bandLoading(): boolean {
	return (
		!!open &&
		(bars.dailyPending(open) ||
			crowd.pending(open) ||
			ownership.pending(open) ||
			earningsHistory.pending(open))
	);
}

const BAND_WAIT_MS = 250;

/**
 * Starts the next turn, if none is out. Always a tick later, never inline: on
 * a cold load the rail asks before the terminal route has synced the URL into
 * the selection, and the pick has to see where it landed. The hold and the
 * pick both happen here, at the moment a row would start, so a selection that
 * changes while rows wait still jumps ahead of them.
 */
function pump(delay = 0): void {
	if (running || timer !== undefined || waiting.length === 0) return;
	timer = setTimeout(() => {
		timer = undefined;
		// Rows withdrawn since the timer was armed can leave nothing waiting
		// (`nextTurn`). The open name's own row is exempt from the hold: it
		// shares every read with the band through the server's single flight,
		// so it adds nothing to the band's queue.
		const next = nextTurn(waiting.map((w) => w.key), open, bandLoading());
		if (next.kind === 'none') return;
		if (next.kind === 'hold') return pump(BAND_WAIT_MS);
		const [turn] = waiting.splice(next.at, 1);
		running = true;
		current = turn.key;
		turn.go();
	}, delay);
}

/**
 * Waits for the row's turn, then does the work. A row withdrawn while it
 * waits — its read cancelled because the list no longer shows it (`want`) —
 * leaves the queue and rejects as an abort, which `Resource` takes as a
 * question withdrawn: nothing settles, so the row is asked afresh if it is
 * listed again. A row whose turn has started is not withdrawn here.
 */
async function inTurn<T>(key: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
	await new Promise<void>((go, stop) => {
		const turn = {
			key,
			go: () => {
				signal.removeEventListener('abort', withdraw);
				go();
			}
		};
		const withdraw = () => {
			const at = waiting.indexOf(turn);
			if (at !== -1) waiting.splice(at, 1);
			stop(new DOMException('Withdrawn from the read queue', 'AbortError'));
		};
		if (signal.aborted) return withdraw();
		signal.addEventListener('abort', withdraw, { once: true });
		waiting.push(turn);
		pump();
	});
	try {
		return await work();
	} finally {
		if (current === key) current = null;
		running = false;
		pump();
	}
}

const reads = new Resource<ApiSignalRead>(
	(symbol, signal) =>
		inTurn(symbol, signal, () => (provider.signalRead ? provider.signalRead(symbol, signal) : Promise.resolve(null))),
	{ ttl: TTL_MS }
);

/** What the band's read is built from, for one symbol. Pure reads. */
export function bandInputs(symbol: string): ReadInputs {
	// A locked ownership answer withholds the Form 4 rows the insider check
	// counts, and carries that check's finding instead, judged on the server
	// over the whole record; the locked earnings answer keeps each print's
	// period, date and EPS, all the Earnings check reads. So the sentence does
	// not change by plan.
	const owned = ownership.answer(symbol);
	return {
		daily: bars.daily(symbol),
		crowd: crowd.get(symbol),
		ownership: owned && !isLocked(owned) ? owned : undefined,
		...(owned && isLocked(owned) ? { insider: owned.insider } : {}),
		ownershipFailure: ownership.failure(symbol),
		earnings: earningsHistory.answer(symbol),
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
	 * Asks for every listed symbol's read that is missing or stale, the
	 * selected one first, and remembers the selection for the queue's hold.
	 *
	 * Idempotent and TTL-gated like every loader here, so the rail calls it from
	 * an effect and a timer freely.
	 */
	want(symbols: string[], selected?: string): void {
		// The rail's rows draw a Note icon from the notes index; this is the
		// rail's load starter, so the index is asked for here (TTL-gated, and a
		// no-op signed out).
		notes.loadIndex();
		open = selected?.toUpperCase() ?? '';
		// Rows still waiting from a list the rail no longer draws — the
		// browser's before the account's answers, or the list switched away
		// from — are withdrawn before they cost a composition nobody sees.
		for (const key of droppedReads(waiting.map((w) => w.key), symbols)) reads.cancel(key);
		const order =
			selected && symbols.includes(selected)
				? [selected, ...symbols.filter((s) => s !== selected)]
				: symbols;
		for (const symbol of order) {
			const key = symbol.toUpperCase();
			const held = peek(() => reads.get(key));
			let retry = false;
			if (held === undefined || held.partial.length === 0) partials.delete(key);
			else {
				let seen = partials.get(key);
				if (seen === undefined || seen.at !== held.at) {
					seen = { at: held.at, n: (seen?.n ?? 0) + 1 };
					partials.set(key, seen);
				}
				retry = Date.now() - held.at > partialRetryDelay(seen.n, TTL_MS);
			}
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
	get(symbol: string, selected: string): MeterRead | undefined {
		const key = symbol.toUpperCase();
		if (key === selected.toUpperCase() && bandSettled(key)) return meterOf(this.band(key));
		return reads.get(key);
	}

	pending(symbol: string): boolean {
		return reads.pending(symbol.toUpperCase());
	}

	/**
	 * This row's read is the one on the wire now, not one waiting its turn.
	 *
	 * `pending` is true for every queued row, since each has asked; the queue
	 * answers them one at a time, so this is true for at most one. The rail
	 * scans that row's meter and holds the rest still (`RowMeter.svelte`). A
	 * row held behind the open name's band is waiting too, and reads false.
	 * Pure, like `pending`.
	 */
	reading(symbol: string): boolean {
		return current === symbol.toUpperCase();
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
