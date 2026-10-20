import {
	activeFilters,
	blockingFilter,
	HYDRATED_SORTS,
	initialDirection,
	loadedCount,
	screen,
	sectorsOf,
	toRow,
	type Filters,
	type MoveFilter,
	type ScreenerName,
	type SignalFilter,
	type SizeFilter,
	type SortKey
} from '$lib/domain/screenerQuery';
import { prevailing } from '$lib/domain/session';
import { universe } from './universe.svelte';

const DEFAULTS: Filters = { sector: 'All', move: 'All', size: 'All', signal: 'All' };

/**
 * How many rows are hydrated with their per-symbol columns.
 *
 * P/E, yield, RSI, IV rank and consensus are five upstream reads *each*, so
 * they are fetched for the rows a user can actually see rather than for the
 * whole universe. This is the visible page plus enough headroom that scrolling
 * a little does not stall.
 */
const HYDRATE = 40;

class ScreenerState {
	sector = $state(DEFAULTS.sector);
	move = $state<MoveFilter>(DEFAULTS.move);
	size = $state<SizeFilter>(DEFAULTS.size);
	signal = $state<SignalFilter>(DEFAULTS.signal);

	sort = $state<SortKey>('cap');
	dir = $state<1 | -1>(-1);

	/**
	 * Everything below is $derived, not $effect. The rows are a *function* of
	 * the filters — there is no outside system to synchronise, so there is
	 * nothing to write back. Svelte recomputes these only when something they
	 * actually read changes, and only when something is reading them.
	 */
	filters: Filters = $derived({
		sector: this.sector,
		move: this.move,
		size: this.size,
		signal: this.signal
	});

	/**
	 * The universe as screener rows, joined to whatever detail has hydrated.
	 *
	 * A pure read of both stores — `universe.detail` never fetches. The request
	 * is made by `hydrate()` below, which the page calls from an `$effect`.
	 */
	all: ScreenerName[] = $derived(
		universe.rows.map((row) => toRow(row, universe.detail(row.symbol)))
	);

	sectors = $derived(sectorsOf(this.all));

	/** The session the rows' `px` and `pct` were measured in — see `domain/session.ts`. */
	session = $derived(prevailing(universe.rows.map((row) => row.session)));

	rows = $derived(screen(this.all, this.filters, this.sort, this.dir));
	count = $derived(this.rows.length);

	/**
	 * What the current sort actually ordered, when that is less than everything.
	 *
	 * Absent unless the active column is one of the per-row hydrated ones *and*
	 * some matching rows are still missing a value for it — so the disclosure
	 * appears exactly when it changes what the ordering means, and says nothing
	 * when sorting by market cap or when every row happens to have loaded.
	 */
	partialSort: { label: string; loaded: number } | undefined = $derived.by(() => {
		const label = HYDRATED_SORTS[this.sort];
		if (!label) return undefined;

		const loaded = loadedCount(this.rows, this.sort);
		return loaded < this.rows.length ? { label, loaded } : undefined;
	});
	active = $derived(activeFilters(this.all, this.filters));
	/** Set only when the result set is empty — see the no-matches state. */
	blocking = $derived(this.count === 0 ? blockingFilter(this.all, this.filters) : undefined);

	get loading(): boolean {
		return universe.pending;
	}

	get error(): string | null {
		return universe.error;
	}

	/**
	 * Loads the universe, then hydrates the top of the current result set.
	 *
	 * Called from an effect rather than a derived, because both halves put
	 * requests on the wire and reading state must not. Both are idempotent and
	 * TTL-gated, so re-running on every filter change is cheap.
	 *
	 * That last sentence was only half true until the universe grew a TTL of its
	 * own: `request()` had one, `universe.load()` did not, so every filter and
	 * sort change refetched all ~5,800 names.
	 *
	 * `force` comes from the screener's "Try again" and means "ignore both TTLs".
	 */
	load(force = false): void {
		universe.load(undefined, force);
		universe.request(this.rows.slice(0, HYDRATE).map((r) => r.sym));
	}

	/** Column headers toggle direction on repeat clicks. */
	sortBy(key: SortKey): void {
		if (this.sort === key) {
			this.dir = this.dir === 1 ? -1 : 1;
		} else {
			this.sort = key;
			this.dir = initialDirection(key);
		}
	}

	drop(group: keyof Filters): void {
		this[group] = DEFAULTS[group] as never;
	}

	reset(): void {
		this.sector = DEFAULTS.sector;
		this.move = DEFAULTS.move;
		this.size = DEFAULTS.size;
		this.signal = DEFAULTS.signal;
	}
}

export const screener = new ScreenerState();
