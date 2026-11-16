import type { ApiScreen, ApiScreenFilter, ScreenColumn } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import {
	DEFAULT_SORT,
	describe,
	initialDir,
	parseQuery,
	serializeQuery,
	type ScreenQuery
} from '$lib/domain/marketScreen';
import { toRow } from '$lib/domain/screenerQuery';

/**
 * The screener: one page of a search the server runs over every listing.
 *
 * **The URL is the state.** `/screener?f=cap:gt:10000000000&sort=pct&dir=desc&page=2`
 * is what a reader shares and what a reload reruns, at the current price. The
 * route syncs its URL into `query` (`fromUrl`); every change a reader makes
 * is a new URL, built here with `href()` and navigated to by the component —
 * which keeps `$app/navigation` out of the state layer, as the terminal's
 * selection does. Nothing is filtered or sorted in the browser: the page
 * calls `load()` from an effect, and `load` asks `/api/screen` for the page.
 *
 * `load` is idempotent and TTL-gated per query, so the effect can rerun
 * freely; a newer query aborts an older one in flight, so a quick run of
 * clicks cannot land an old page last.
 */

/** A page stands this long before `load()` asks again: the store's fast tier. */
const PAGE_TTL_MS = 20_000;

const EMPTY: ScreenQuery = { filters: [], ...DEFAULT_SORT, page: 1 };

class ScreenerState {
	query = $state<ScreenQuery>({ ...EMPTY, filters: [] });
	/** A link whose query does not parse: its words, and nothing is fetched. */
	invalid = $state<string | null>(null);

	result = $state<ApiScreen | null>(null);
	#loadedKey: string | null = $state(null);
	#loadedAt = 0;
	#inFlight: { key: string; controller: AbortController } | null = null;
	pending = $state(false);
	error = $state<string | null>(null);

	rows = $derived(this.result?.rows.map(toRow) ?? []);
	total = $derived(this.result?.total ?? 0);
	/** The query bar's tokens: each filter, its words, and how many names it could not check. */
	pills = $derived(
		(this.result && this.#key(this.query) === this.#loadedKey
			? this.result.filters
			: this.query.filters.map((f) => ({ ...f, unchecked: 0 }))
		).map((f) => ({ ...f, label: describe(f) }))
	);
	sectors = $derived(this.result?.sectors ?? []);

	#key(q: ScreenQuery): string {
		return serializeQuery(q);
	}

	/** The URL's query into state. Called by the route on every navigation. */
	fromUrl(params: URLSearchParams): void {
		const parsed = parseQuery(params);
		if (parsed.ok) {
			this.invalid = null;
			if (this.#key(parsed.value) !== this.#key(this.query)) this.query = parsed.value;
		} else {
			this.invalid = parsed.error;
		}
	}

	/** Fetches the page for the current query unless it is held and fresh. */
	load(force = false): void {
		if (this.invalid || !provider.screen) return;
		const key = this.#key(this.query);
		if (this.#inFlight?.key === key && !force) return;
		if (!force && key === this.#loadedKey && Date.now() - this.#loadedAt < PAGE_TTL_MS) return;

		this.#inFlight?.controller.abort();
		const controller = new AbortController();
		this.#inFlight = { key, controller };
		this.pending = true;

		void provider
			.screen(key, controller.signal)
			.then((result) => {
				this.result = result;
				this.error = null;
				this.#loadedKey = key;
				this.#loadedAt = Date.now();
			})
			.catch((e: unknown) => {
				if (controller.signal.aborted) return;
				this.error = e instanceof Error ? e.message : String(e);
				this.#loadedAt = Date.now();
			})
			.finally(() => {
				if (this.#inFlight?.controller !== controller) return;
				this.#inFlight = null;
				this.pending = false;
			});
	}

	/* ---- The next URL for each thing a reader can do ------------------- */

	href(next: ScreenQuery): string {
		const qs = serializeQuery(next);
		return `/screener${qs ? `?${qs}` : ''}`;
	}

	/** A header click: that column, or the other direction on a repeat click. */
	sortHref(column: ScreenColumn): string {
		const q = this.query;
		const dir = q.sort === column ? (q.dir === 'asc' ? 'desc' : 'asc') : initialDir(column);
		return this.href({ ...q, sort: column, dir, page: 1 });
	}

	pageHref(page: number): string {
		return this.href({ ...this.query, page });
	}

	/** Adds a filter, or replaces one already on the same column and operator. */
	withFilter(f: ApiScreenFilter): string {
		const rest = this.query.filters.filter((x) => !(x.column === f.column && x.op === f.op));
		return this.href({ ...this.query, filters: [...rest, f], page: 1 });
	}

	/** Several filters on, or off if they are all already on: a preset. */
	toggleFilters(fs: ApiScreenFilter[]): string {
		const same = (a: ApiScreenFilter, b: ApiScreenFilter) =>
			a.column === b.column && a.op === b.op && a.value === b.value;
		const on = fs.every((f) => this.query.filters.some((x) => same(x, f)));
		const rest = this.query.filters.filter(
			(x) => !fs.some((f) => f.column === x.column && (on ? same(f, x) : f.op === x.op))
		);
		return this.href({ ...this.query, filters: on ? rest : [...rest, ...fs], page: 1 });
	}

	has(fs: ApiScreenFilter[]): boolean {
		return fs.every((f) =>
			this.query.filters.some((x) => x.column === f.column && x.op === f.op && x.value === f.value)
		);
	}

	withoutFilter(index: number): string {
		return this.href({ ...this.query, filters: this.query.filters.filter((_, i) => i !== index), page: 1 });
	}

	resetHref(): string {
		return this.href(EMPTY);
	}
}

export const screener = new ScreenerState();
