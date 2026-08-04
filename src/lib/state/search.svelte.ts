import { DEFAULT_RECENTS, RECENTS_KEPT, searchModel } from '$lib/domain/search';

/**
 * The search overlay: whether it's open, what's typed, and where the keyboard
 * cursor sits. The results themselves are `$derived` from the query — there is
 * no outside system to synchronise, so nothing here needs an effect.
 */
class SearchState {
	open = $state(false);
	q = $state('');
	/** Flat index across every group. */
	index = $state(0);
	/** Symbols opened from search, most recent first. */
	recents = $state<string[]>([...DEFAULT_RECENTS]);

	model = $derived(searchModel(this.q, this.recents));
	count = $derived(this.model.count);

	/**
	 * Clamped on read rather than on write: the result set reshapes on every
	 * keystroke, so an index that was valid a moment ago may not be now.
	 */
	cursor = $derived(Math.min(this.index, Math.max(0, this.model.count - 1)));
	active = $derived<ReturnType<typeof searchModel>['flat'][number] | undefined>(
		this.model.flat[this.cursor]
	);

	show(): void {
		this.open = true;
		this.index = 0;
	}

	close(): void {
		this.open = false;
		this.q = '';
		this.index = 0;
	}

	toggle(): void {
		if (this.open) this.close();
		else this.show();
	}

	clear(): void {
		this.q = '';
		this.index = 0;
	}

	setQuery(q: string): void {
		this.q = q;
		this.index = 0;
	}

	/** ↑↓ wrap through all groups as one list. */
	move(delta: number): void {
		const n = this.model.count;
		if (n > 0) this.index = (this.cursor + delta + n) % n;
	}

	/** Only symbol results are remembered. */
	pushRecent(symbol: string): void {
		this.recents = [symbol, ...this.recents.filter((s) => s !== symbol)].slice(0, RECENTS_KEPT);
	}
}

export const search = new SearchState();
