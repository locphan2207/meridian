import {
	initialDirection,
	screen,
	blockingFilter,
	activeFilters,
	type Filters,
	type MoveFilter,
	type SignalFilter,
	type SizeFilter,
	type SortKey
} from '$lib/domain/screenerQuery';

const DEFAULTS: Filters = { sector: 'All', move: 'All', size: 'All', signal: 'All' };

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

	rows = $derived(screen(this.filters, this.sort, this.dir));
	count = $derived(this.rows.length);
	active = $derived(activeFilters(this.filters));
	/** Set only when the result set is empty — see the no-matches state. */
	blocking = $derived(this.count === 0 ? blockingFilter(this.filters) : undefined);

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
