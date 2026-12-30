/**
 * The price store: every common-stock listing's price, held in this process
 * and swept from Nasdaq in two tiers, for every feature to read.
 *
 * ## Why
 *
 * Before it, each feature priced what it drew on its own: the terminal one
 * quote at a time, the map 500 names a minute while it was open, the screener
 * its 250, the rail its movers. The map — and with it the sector averages,
 * breadth and the rail's movers, which are reductions of its rows — now reads
 * `prices()` (`tape.ts`) and makes no price read of its own. Every reader adds load to one upstream reached from
 * one address, and two features can show one name at two prices. The store
 * replaces that with **one source and one shared read**: Nasdaq's batch quote,
 * swept on a schedule whether anyone is looking or not, so the load on Nasdaq
 * is flat and known in advance (~3.3 requests a second in the session) however
 * many people have the app open. Nothing else prices a name once phase 2 moves the readers.
 *
 * The tiers, the merge, the scheduling rules and what a price means in each
 * session are `domain/priceStore.ts`; this module is the I/O around them.
 *
 * ## The interface (phase 2 reads this)
 *
 * - `price(symbol)` → `StoredPrice | undefined`. The regular session's price
 *   and move (`basis: 'live'` in the session; `'close'` outside it, the last
 *   regular close and its move by the map's dated join, never the extended
 *   print — the Night Session's, 21:00–04:00 ET, included: it is read as a
 *   non-regular session, `night`, and a night row never replaces a held close
 *   (`domain/priceStore.ts` `merge`)), `at` (when Nasdaq answered for it),
 *   `tier`, `ageMs` and `stale`.
 *   `undefined` means never priced — absent, not zero. Accepts `BRK.B` or
 *   `BRK/B`.
 * - `prices(symbols)` → `Map` of the same, leaving out what is not held.
 * - `ticksFor(symbols)` → `ApiPriceTick[]` for symbols currently held, dot-spelled,
 *   with split-day close moves and effective hot cadence applied.
 * - `extendedTicksFor(symbols)` → `ApiExtended[]` for symbols with a validated
 *   in-session extended-hours (`pre`, `post`, `night`) print, dot-spelled, with
 *   current hot/tier cadence; stale out-of-session entries are dropped.
 * - `subscribe({ symbols, hot, onTick, onExtended })` → registers an in-memory
 *   listener and ref-counts `hot` symbols into the bounded 4-second hot lane
 *   (regular session and extended `pre`/`post`/`night` windows); returns an
 *   idempotent unsubscribe function.
 * - `ready()` → resolves once the fast tier's first sweep has finished,
 *   whatever it answered, so a read right after boot can wait for the store
 *   rather than meet an empty one. It never rejects.
 * - `status()` → how many are held, per tier (`fast`/`slow`) status, `hot` lane
 *   status (`pool`, `cadenceMs`, `sweeps`, `running`, `last`), the roster's and
 *   the join's times, and a gate refusal in force.
 * - `promote(symbol)` → called by `GET /api/bars/[symbol]`, see below.
 * - `start()` → idempotent; `hooks.server.ts` calls it once at boot.
 *
 * There is no switch and no second path: the store always runs, in dev and in
 * production (owner, 5 November 2026 — the site has one user and is in
 * development), and phase 2 deletes the per-feature price reads rather than
 * keeping them behind a flag.
 *
 * ## Configuration
 *
 * `PRICE_STORE_HOT_MS` (4 s, regular and extended `pre`/`post`/`night` windows
 * only while SSE hot symbols are subscribed; backs off to 5 min when Nasdaq
 * answers `closed` on holidays, 0 req/s when idle, during 20:00–21:00 ET, or on
 * weekends), `PRICE_STORE_FAST_MS` (25 s), `PRICE_STORE_SLOW_MS` (5 min),
 * `PRICE_STORE_OUTSIDE_MS` (0: outside the session, capture the close once and
 * rest — once the capture holds the last session's closes by Nasdaq's
 * calendar and gives most names a move; one that holds another session's, or
 * leaves most names without a move, is read again every `RESETTLE_MS`,
 * `domain/lastSession.ts` `captureSettled`) and `PRICE_STORE_GATE_SHARE` (0.5, the share of the Nasdaq gate the
 * sweeps may use). A value that does not parse is logged, naming the
 * variable, and its default is used: the store always runs.
 * One log line a fast/slow sweep — tier, duration, priced, failed, refused —
 * never one a symbol and never one per normal 4-second hot tick.
 *
 * ## Tests never sweep
 *
 * The process's store is built from the live sources on first use, except
 * under Vitest, where none is built: `price()` answers nothing, `promote()`
 * and `start()` do nothing, `ticksFor()` and `extendedTicksFor()` return `[]`,
 * `subscribe()` returns a no-op, and a suite that needs a store installs one
 * over fake sources with `setPriceStore()` — the seam `accounts/drivers.ts`
 * and `history/drivers.ts` use.
 *
 * ## Sharing the gate
 *
 * Every sweep request goes through Nasdaq's one gate (`http.ts`), and on top
 * of it through the store's own lane: `share` of the gate's pace and of its
 * slots (five starts a second, four in flight, at the default half), hot and
 * priming batches at priority 0, fast batches at priority 1, slow batches at
 * priority 2. The other half is the readers'; the design measured a full sweep
 * at half the gate clean. When the gate is cooling down after a `403`/`429`
 * the sweep's remaining batches fail at once without being sent, the sweep
 * counts them `refused`, every held price stays with its time, and no tier
 * sweeps again until the cool-down ends.
 *
 * ## Promotion: which symbol is open in a terminal
 *
 * The signal is `/api/bars/{symbol}` answering with bars: the terminal page
 * draws its chart through it for the symbol it has open, and the rail asks it
 * only for the four index funds, which are fast anyway. The watchlist rail's
 * meters go through `/api/read`, which never calls the route, so a watchlist
 * name is not promoted. A symbol is held in the fast tier for ten minutes
 * after it was last asked for — longer than any range's poll, so an open
 * terminal stays promoted — and at most `PROMOTED_MAX` at once. It is the same
 * signal `intraday.noteRequested` keeps: a symbol and a time, no identity, and
 * nothing here imports `server/accounts/`. A promoted symbol the store does not
 * hold yet is priced at once in a one-batch read rather than at the next sweep.
 */

import type { ApiExtended, ApiPriceTick } from '$lib/data/api';
import { extendedSessionDate, inExtendedSession } from '$lib/domain/extendedPrint';
import { easternOf } from '$lib/domain/intraday';
import { captureSettled, lastSessionDate, screenerBasis } from '$lib/domain/lastSession';
import {
	EXTENDED_CLOSED_PROBE_MS,
	HOT_MAX,
	effectiveHotCadenceMs,
	extendedChanged,
	extractExtendedTick,
	hotWindow,
	planHotTick,
	tickChanged
} from '$lib/domain/priceStream';
import {
	FAST_TOP,
	RESETTLE_MS,
	batches,
	headline,
	isLive,
	isStale,
	merge,
	nextDue,
	planTiers,
	previousClosesConfirmed,
	promotedAt,
	type BatchResult,
	type Clock,
	type Entry,
	type Headline,
	type Quoted,
	type SessionJoin,
	type Tier,
	type TierPlan
} from '$lib/domain/priceStore';
import { prevailing, type TapeSession } from '$lib/domain/session';
import { GateClosed } from './gate';
import { gateFor, UpstreamError } from './http';
import { FUNDS } from './intraday';
import * as nasdaq from './sources/nasdaq';
import { knownSplits } from './splits';
import { closeMoveOnSplitDay, type Split } from '$lib/domain/splits';
import * as ssga from './sources/ssga';

/* ---- Configuration ------------------------------------------------------ */

export interface StoreConfig {
	/** Hot-lane cadence for actively viewed/tape SSE symbols (regular and extended windows), ms. */
	hotMs: number;
	fastMs: number;
	slowMs: number;
	/** 0: outside the session, capture the close once and rest. */
	outsideMs: number;
	/** Share of the Nasdaq gate's pace and slots the sweeps may use. */
	share: number;
}

export const DEFAULTS: StoreConfig = {
	hotMs: 4_000,
	fastMs: 25_000,
	slowMs: 5 * 60_000,
	outsideMs: 0,
	share: 0.5
};

/** The Nasdaq gate's pace and slots (`http.ts`), which `share` is a share of. */
const GATE_RATE = 10;
const GATE_SLOTS = 8;
/** How long a terminal's request keeps its symbol promoted. */
const PROMOTE_WINDOW_MS = 10 * 60_000;
/** The roster and the index membership are re-read this often; both are cached upstream. */
const PLAN_MS = 10 * 60_000;
/** The dated join outside the session, likewise. */
const JOIN_MS = 10 * 60_000;
/** The scheduler looks at the clock this often; a sweep starts within it of being due. */
const TICK_MS = 1_000;

/**
 * Reads the cadences from the environment. A value it does not understand is
 * reported through `warn`, naming the variable, and its default is used: the
 * store has to run, since nothing else prices the app.
 */
export function storeConfig(
	env: Record<string, string | undefined>,
	warn: (message: string) => void = () => {}
): StoreConfig {
	const ms = (name: string, fallback: number, ok: (n: number) => boolean, rule: string): number => {
		const v = env[name]?.trim();
		if (!v) return fallback;
		const n = Number(v);
		if (Number.isInteger(n) && ok(n)) return n;
		warn(`${name} must be ${rule}, not "${v}"; using ${fallback}`);
		return fallback;
	};
	const shareRaw = env.PRICE_STORE_GATE_SHARE?.trim();
	let share = DEFAULTS.share;
	if (shareRaw) {
		const n = Number(shareRaw);
		if (n > 0 && n <= 1) share = n;
		else
			warn(
				`PRICE_STORE_GATE_SHARE must be above 0 and at most 1, not "${shareRaw}"; using ${DEFAULTS.share}`
			);
	}
	return {
		hotMs: ms('PRICE_STORE_HOT_MS', DEFAULTS.hotMs, (n) => n >= 2_000, 'a whole number of ms ≥ 2000'),
		fastMs: ms('PRICE_STORE_FAST_MS', DEFAULTS.fastMs, (n) => n >= 5_000, 'a whole number of ms ≥ 5000'),
		slowMs: ms('PRICE_STORE_SLOW_MS', DEFAULTS.slowMs, (n) => n >= 5_000, 'a whole number of ms ≥ 5000'),
		outsideMs: ms(
			'PRICE_STORE_OUTSIDE_MS',
			DEFAULTS.outsideMs,
			(n) => n === 0 || n >= 5_000,
			'0 or a whole number of ms ≥ 5000'
		),
		share
	};
}

/* ---- The lane: the store's share of the gate ---------------------------- */

interface Job {
	priority: number;
	run: () => Promise<void>;
}

/**
 * The sweeps' own queue in front of the gate: at most `slots` out and `rate`
 * starts a second, lower `priority` first. Below the gate rather than instead
 * of it, so a reader's request never waits behind more than the store's share.
 */
export class Lane {
	#queue: Job[] = [];
	#active = 0;
	#nextStart = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;
	readonly #interval: number;

	constructor(
		readonly rate: number,
		readonly slots: number,
		private readonly now: () => number = Date.now
	) {
		this.#interval = 1000 / rate;
	}

	get queued(): number {
		return this.#queue.length;
	}

	push<T>(priority: number, work: () => Promise<T>): Promise<T> {
		return new Promise<T>((resolve, reject) => {
			const job: Job = { priority, run: () => work().then(resolve, reject) };
			// Stable by priority: after every job of the same or a more urgent one.
			let i = this.#queue.length;
			while (i > 0 && this.#queue[i - 1].priority > priority) i--;
			this.#queue.splice(i, 0, job);
			this.#pump();
		});
	}

	#pump(): void {
		if (this.#timer) return;
		while (this.#queue.length && this.#active < this.slots) {
			const now = this.now();
			if (now < this.#nextStart) {
				this.#timer = setTimeout(() => {
					this.#timer = undefined;
					this.#pump();
				}, this.#nextStart - now);
				this.#timer.unref?.();
				return;
			}
			this.#nextStart = Math.max(now, this.#nextStart) + this.#interval;
			const job = this.#queue.shift()!;
			this.#active++;
			void job.run().finally(() => {
				this.#active--;
				this.#pump();
			});
		}
	}
}

/* ---- The store ---------------------------------------------------------- */

export interface StoredPrice extends Headline {
	/** As the store keys it, Nasdaq's spelling: `BRK/B`. */
	symbol: string;
	/** When Nasdaq answered for this name, epoch ms. */
	at: number;
	ageMs: number;
	tier: Tier;
	/**
	 * The effective sweep interval, ms — `effectiveHotCadenceMs` while hot in
	 * the regular session, else `PRICE_STORE_FAST_MS` or `_SLOW_MS` as this
	 * process parsed them — so the terminal's "refreshes every" line is the
	 * store's own cadence and cannot drift from it.
	 */
	cadenceMs: number;
	/** Its tier's last sweep did not reprice it, or the sweeps have stopped. */
	stale: boolean;
	/** The session's volume, where the batch quote carried it: in the session only. */
	volume?: number;
}

export interface SweepReport {
	tier: Tier;
	startedAt: number;
	ms: number;
	batches: number;
	/** Names this sweep priced. */
	priced: number;
	/** Names in batches that answered without them. */
	unanswered: number;
	/** Names in batches that failed for any reason other than a refusal. */
	failed: number;
	/** Names in batches the gate refused or did not send during a cool-down. */
	refused: number;
	/** The session most of its answers were read in. */
	session?: TapeSession;
	/** The first failed batch's words and its first symbol, for the log line. */
	firstFailure?: string;
	/** Names answered with an older close than the one held, which was kept. */
	behind?: number;
	/** Names answered in the Night Session over a close already held, which was kept (`merge`). */
	kept?: number;
	/** Outside the session: whether the capture holds the last session's closes. */
	settled?: boolean;
}

export interface HotSweepReport {
	startedAt: number;
	ms: number;
	batches: number;
	priced: number;
	unanswered: number;
	failed: number;
	refused: number;
	session?: TapeSession;
	firstFailure?: string;
}

export interface HotStatus {
	pool: number;
	cadenceMs: number;
	sweeps: number;
	running: boolean;
	last?: HotSweepReport;
}

export interface PriceSubscription {
	symbols: readonly string[];
	hot?: readonly string[];
	onTick: (ticks: ApiPriceTick[]) => void;
	onExtended?: (ticks: ApiExtended[]) => void;
}

interface Subscriber {
	onTick: (ticks: ApiPriceTick[]) => void;
	onExtended?: (ticks: ApiExtended[]) => void;
}

export interface TierStatus {
	size: number;
	cadenceMs: number;
	sweeps: number;
	running: boolean;
	next?: number;
	last?: SweepReport;
}

export interface StoreStatus {
	started: boolean;
	held: number;
	live: boolean;
	tiers: Record<Tier, TierStatus>;
	hot: HotStatus;
	promoted: string[];
	roster?: { at: number; size: number; members: number; error?: string };
	join?: { at: number; basis?: string; date?: string; last?: string; error?: string };
	refusal?: { status: number; message: string; until: number };
}

/** What the store reads, injected so the tests run it against fakes. */
export interface StoreDeps {
	/** Common-stock listings, largest first, Nasdaq spelling. */
	roster: () => Promise<string[]>;
	/** S&P 500 members, Nasdaq spelling. */
	members: () => Promise<string[]>;
	funds: readonly string[];
	quoteBatch: (
		asked: { symbol: string; klass: nasdaq.AssetClass }[]
	) => Promise<(Quoted & { symbol: string })[]>;
	assetClass: (symbol: string) => Promise<nasdaq.AssetClass | null>;
	join: () => Promise<SessionJoin>;
	/** The Nasdaq gate's cool-down, if one is in force. */
	refusal: () => { status: number; message: string; until: number } | undefined;
	refuses: (status: number) => boolean;
	now: () => number;
	clock: (now: number) => Clock;
	log: (line: string) => void;
}

const spell = (symbol: string) => symbol.trim().toUpperCase().replace('.', '/');
const round4 = (n: number) => Math.round(n * 10_000) / 10_000 + 0;

function tickOf(p: StoredPrice): ApiPriceTick {
	const rawPrev = p.change === undefined ? undefined : round4(p.px - p.change);
	const prevClose = rawPrev !== undefined && Number.isFinite(rawPrev) && rawPrev > 0 ? rawPrev : undefined;
	const tick: ApiPriceTick = {
		symbol: p.symbol.replace('/', '.'),
		px: p.px,
		basis: p.basis,
		at: p.at
	};
	if (p.pct !== undefined) tick.pct = p.pct;
	if (prevClose !== undefined) tick.prevClose = prevClose;
	if (p.volume !== undefined) tick.volume = p.volume;
	if (p.basis === 'close' && p.closeDate !== undefined) tick.closeDate = p.closeDate;
	if (p.basis === 'live') tick.refreshMs = p.cadenceMs;
	return tick;
}

export class PriceStore {
	readonly #held = new Map<string, Entry>();
	readonly #lane: Lane;
	#plan: TierPlan = { fast: [], slow: [] };
	#planAt = 0;
	#rosterInfo: StoreStatus['roster'];
	#join: SessionJoin | undefined;
	#joinInfo: StoreStatus['join'];
	#joinAt = 0;
	readonly #klass = new Map<string, nasdaq.AssetClass>();
	readonly #noted = new Map<string, number>();
	readonly #priming = new Set<string>();
	readonly #listeners = new Map<string, Set<Subscriber>>();
	readonly #hotCounts = new Map<string, number>();
	readonly #hotCheckedAt = new Map<string, number>();
	readonly #lastTick = new Map<string, ApiPriceTick>();
	readonly #extended = new Map<string, ApiExtended>();
	readonly #lastExtended = new Map<string, ApiExtended>();
	#hotRunning: Promise<HotSweepReport> | undefined;
	readonly #hotState: {
		lastStart?: number;
		sweeps: number;
		last?: HotSweepReport;
	} = { sweeps: 0 };
	readonly #running: Partial<Record<Tier, Promise<SweepReport>>> = {};
	readonly #state: Record<
		Tier,
		{
			lastStart?: number;
			lastSession?: TapeSession;
			lastCompleteStart?: number;
			settled?: boolean;
			sweeps: number;
			last?: SweepReport;
		}
	> = {
		fast: { sweeps: 0 },
		slow: { sweeps: 0 }
	};
	#timer: ReturnType<typeof setInterval> | undefined;
	#filled!: () => void;
	readonly #ready = new Promise<void>((resolve) => (this.#filled = resolve));

	constructor(
		readonly config: StoreConfig,
		private readonly deps: StoreDeps,
		/** How many of the largest listings are fast; the tests shrink it. */
		private readonly top = FAST_TOP
	) {
		this.#lane = new Lane(
			GATE_RATE * config.share,
			Math.max(1, Math.round(GATE_SLOTS * config.share)),
			deps.now
		);
		for (const f of deps.funds) this.#klass.set(f, 'etf');
	}

	/* -- Reading -- */

	price(symbol: string): StoredPrice | undefined {
		const key = spell(symbol);
		const entry = this.#held.get(key);
		if (!entry) return undefined;
		const h = headline(entry, this.#join, key, this.#confirmed());
		if (!h) return undefined;
		const now = this.deps.now();
		const tier = this.#tierOf(key);
		const s = this.#state[tier];
		const live = this.#live(now);
		const tierCadenceMs = this.#cadence(tier);
		const cadenceMs =
			h.basis === 'live' && live && this.#hotCounts.has(key)
				? effectiveHotCadenceMs(this.#hotCounts.size, this.config.hotMs, HOT_MAX)
				: tierCadenceMs;
		return {
			...h,
			symbol: key,
			at: entry.at,
			ageMs: now - entry.at,
			tier,
			cadenceMs,
			...(h.basis === 'live' && entry.volume !== undefined ? { volume: entry.volume } : {}),
			stale: isStale(
				entry.at,
				{
					lastSweepStart: s.lastCompleteStart,
					cadenceMs: tierCadenceMs,
					live
				},
				now
			)
		};
	}

	prices(symbols: readonly string[]): Map<string, StoredPrice> {
		const out = new Map<string, StoredPrice>();
		for (const s of symbols) {
			const p = this.price(s);
			if (p) out.set(s, p);
		}
		return out;
	}

	/** Current ticks for symbols already held, dot-spelled, with split-day moves applied. */
	ticksFor(symbols: readonly string[]): ApiPriceTick[] {
		const out: ApiPriceTick[] = [];
		const seen = new Set<string>();
		for (const s of symbols) {
			const key = spell(s);
			if (!key || seen.has(key)) continue;
			seen.add(key);
			const tick = this.#buildTick(key);
			if (tick) out.push(tick);
		}
		return out;
	}

	/**
	 * Current validated extended-hours prints for `symbols`, dot-spelled, with
	 * `refreshMs` reflecting the current hot-pool or tier cadence. Expired
	 * out-of-session entries are dropped rather than seeded.
	 */
	extendedTicksFor(symbols: readonly string[]): ApiExtended[] {
		const out: ApiExtended[] = [];
		const seen = new Set<string>();
		const now = new Date(this.deps.now());
		for (const s of symbols) {
			const key = spell(s);
			if (!key || seen.has(key)) continue;
			seen.add(key);
			const ext = this.#extendedFor(key, now);
			if (ext) out.push(ext);
		}
		return out;
	}

	/**
	 * Subscribes to changed ticks and extended prints for `symbols` and
	 * ref-counts `hot` symbols into the bounded 4-second hot pool (regular
	 * session and extended `pre`/`post`/`night` windows). Returns an idempotent
	 * unsubscribe function.
	 */
	subscribe(opts: PriceSubscription): () => void {
		const symSet = new Set<string>();
		for (const s of opts.symbols) {
			const key = spell(s);
			if (key) symSet.add(key);
		}
		const hotSet = new Set<string>();
		for (const s of opts.hot ?? []) {
			const key = spell(s);
			if (key) hotSet.add(key);
		}

		const sub: Subscriber = { onTick: opts.onTick, onExtended: opts.onExtended };

		// Register hot ref-counts first so initial #lastTick / #lastExtended seeds reflect hot cadenceMs.
		for (const key of hotSet) {
			this.#hotCounts.set(key, (this.#hotCounts.get(key) ?? 0) + 1);
			if (!this.#held.has(key) && !this.#priming.has(key)) void this.#prime(key);
		}

		const now = new Date(this.deps.now());
		for (const key of symSet) {
			let set = this.#listeners.get(key);
			if (!set) {
				set = new Set<Subscriber>();
				this.#listeners.set(key, set);
			}
			set.add(sub);
			if (!this.#lastTick.has(key)) {
				const current = this.#buildTick(key);
				if (current) this.#lastTick.set(key, current);
			}
			if (!this.#lastExtended.has(key)) {
				const currentExt = this.#extendedFor(key, now);
				if (currentExt) this.#lastExtended.set(key, currentExt);
			}
		}

		let active = true;
		return () => {
			if (!active) return;
			active = false;
			for (const key of symSet) {
				const set = this.#listeners.get(key);
				if (!set) continue;
				set.delete(sub);
				if (set.size === 0) {
					this.#listeners.delete(key);
					this.#lastTick.delete(key);
					this.#lastExtended.delete(key);
				}
			}
			for (const key of hotSet) {
				const next = (this.#hotCounts.get(key) ?? 0) - 1;
				if (next <= 0) {
					this.#hotCounts.delete(key);
					this.#hotCheckedAt.delete(key);
				} else {
					this.#hotCounts.set(key, next);
				}
			}
		};
	}

	#buildTick(key: string): ApiPriceTick | undefined {
		const p = onSplitDay(this.price(key));
		return p ? tickOf(p) : undefined;
	}

	#closeOf(key: string): { date: string; px: number } | undefined {
		const stored = onSplitDay(this.price(key));
		if (stored?.basis === 'close' && stored.closeDate) {
			return { date: stored.closeDate, px: stored.px };
		}
		if (!stored) {
			const entry = this.#held.get(key);
			if (entry?.lastClose !== undefined && entry.closeDate) {
				return { date: entry.closeDate, px: entry.lastClose };
			}
		}
		return undefined;
	}

	#extendedFor(key: string, now: Date): ApiExtended | undefined {
		const ext = this.#extended.get(key);
		if (!ext) return undefined;
		if (ext.session === 'closed' || ext.tradedAt === undefined) {
			this.#extended.delete(key);
			return undefined;
		}
		const close = this.#closeOf(key);
		const sessionDate = extendedSessionDate(ext.session, close?.date, now);
		if (!inExtendedSession(ext.session, ext.tradedAt, sessionDate, undefined, now)) {
			this.#extended.delete(key);
			return undefined;
		}
		const refreshMs = this.#hotCounts.has(key)
			? effectiveHotCadenceMs(this.#hotCounts.size, this.config.hotMs, HOT_MAX)
			: this.#cadence(this.#tierOf(key));
		return ext.refreshMs === refreshMs ? ext : { ...ext, refreshMs };
	}

	#updateExtended(
		result: Extract<BatchResult, { quotes: ReadonlyMap<string, Quoted> }>,
		now: number
	): void {
		const bySub = new Map<Subscriber, ApiExtended[]>();
		const queue = (subs: Set<Subscriber>, tick: ApiExtended) => {
			for (const sub of subs) {
				if (!sub.onExtended) continue;
				let batch = bySub.get(sub);
				if (!batch) {
					batch = [];
					bySub.set(sub, batch);
				}
				batch.push(tick);
			}
		};

		const nowDate = new Date(now);
		for (const [key, q] of result.quotes) {
			if (q.session === 'regular') {
				const hadExtended = this.#extended.delete(key);
				const subs = this.#listeners.get(key);
				if (subs && subs.size > 0) {
					const prev = this.#lastExtended.get(key);
					if (hadExtended || (prev && prev.session !== 'closed')) {
						const closedTick: ApiExtended = {
							symbol: key.replace('/', '.'),
							session: 'closed',
							at: now
						};
						if (extendedChanged(prev, closedTick)) {
							this.#lastExtended.set(key, closedTick);
							queue(subs, closedTick);
						}
					}
				}
				continue;
			}

			if (q.session !== 'pre' && q.session !== 'post' && q.session !== 'night') continue;

			const close = this.#closeOf(key);
			const refreshMs = this.#hotCounts.has(key)
				? effectiveHotCadenceMs(this.#hotCounts.size, this.config.hotMs, HOT_MAX)
				: this.#cadence(this.#tierOf(key));
			const ext = extractExtendedTick({
				symbol: key,
				quote: q,
				close,
				now: nowDate,
				refreshMs
			});
			if (!ext) continue;

			this.#extended.set(key, ext);
			const subs = this.#listeners.get(key);
			if (subs && subs.size > 0) {
				const prev = this.#lastExtended.get(key);
				if (extendedChanged(prev, ext)) {
					this.#lastExtended.set(key, ext);
					queue(subs, ext);
				}
			}
		}

		for (const [sub, ticks] of bySub) {
			try {
				sub.onExtended?.(ticks);
			} catch {
				// One broken listener must never sink others or abort a sweep.
			}
		}
	}

	#emitFor(symbols: readonly string[]): void {
		if (this.#listeners.size === 0) return;
		const bySub = new Map<Subscriber, ApiPriceTick[]>();
		for (const key of symbols) {
			const subs = this.#listeners.get(key);
			if (!subs || subs.size === 0) continue;
			const next = this.#buildTick(key);
			if (!next) continue;
			const prev = this.#lastTick.get(key);
			if (!tickChanged(prev, next)) continue;
			this.#lastTick.set(key, next);
			for (const sub of subs) {
				let batch = bySub.get(sub);
				if (!batch) {
					batch = [];
					bySub.set(sub, batch);
				}
				batch.push(next);
			}
		}
		for (const [sub, ticks] of bySub) {
			try {
				sub.onTick(ticks);
			} catch {
				// One broken listener must never sink others or abort a sweep.
			}
		}
	}

	status(): StoreStatus {
		const now = this.deps.now();
		const tier = (t: Tier): TierStatus => ({
			size: this.#plan[t].length,
			cadenceMs: this.#cadence(t),
			sweeps: this.#state[t].sweeps,
			running: this.#running[t] !== undefined,
			next: this.#due(t, now),
			last: this.#state[t].last
		});
		return {
			started: this.#timer !== undefined,
			held: this.#held.size,
			live: this.#live(now),
			tiers: { fast: tier('fast'), slow: tier('slow') },
			hot: {
				pool: this.#hotCounts.size,
				cadenceMs: effectiveHotCadenceMs(this.#hotCounts.size, this.config.hotMs, HOT_MAX),
				sweeps: this.#hotState.sweeps,
				running: this.#hotRunning !== undefined,
				last: this.#hotState.last
			},
			promoted: this.#promoted(now),
			roster: this.#rosterInfo,
			join: this.#joinInfo,
			refusal: this.deps.refusal()
		};
	}

	/**
	 * The session whose batch-quote previous closes the anchor's quote page
	 * confirms right now, or `undefined`. Read against the anchor's held row
	 * on every call, so a sweep that replaces that row re-decides it.
	 */
	#confirmed(): string | undefined {
		const anchor = this.#join?.anchor;
		return anchor && previousClosesConfirmed(anchor, this.#held.get(spell(anchor.symbol)));
	}

	/** The last completed session's date by the calendar, as the join last read it. */
	lastSession(): string | undefined {
		return this.#join?.last;
	}

	/** Resolves once the fast tier's first sweep has finished, whatever it answered. */
	ready(): Promise<void> {
		return this.#ready;
	}

	/* -- Promotion -- */

	promote(symbol: string): void {
		const key = spell(symbol);
		if (this.deps.funds.includes(key)) return;
		this.#noted.set(key, this.deps.now());
		// Old notes are dropped here rather than on a timer.
		if (this.#noted.size > 200) {
			for (const [s, at] of this.#noted) if (this.deps.now() - at > PROMOTE_WINDOW_MS) this.#noted.delete(s);
		}
		if (!this.#held.has(key) && !this.#priming.has(key)) void this.#prime(key);
	}

	/** One read for a promoted or hot name the store does not hold yet. */
	async #prime(symbol: string): Promise<void> {
		this.#priming.add(symbol);
		try {
			const klass = await this.#classOf(symbol);
			if (!klass) return;
			const result = await this.#read([{ symbol, klass }], 0);
			const now = this.deps.now();
			merge(this.#held, [result], now);
			if (!('error' in result)) {
				this.#updateExtended(result, now);
				this.#emitFor(result.symbols);
			}
		} catch {
			// The next fast sweep will try again.
		} finally {
			this.#priming.delete(symbol);
		}
	}

	async #classOf(symbol: string): Promise<nasdaq.AssetClass | undefined> {
		const known = this.#klass.get(symbol);
		if (known) return known;
		if (this.#inRoster.has(symbol)) return 'stocks';
		const k = await this.deps.assetClass(symbol);
		if (k) this.#klass.set(symbol, k);
		return k ?? undefined;
	}

	#promoted(now: number): string[] {
		return promotedAt(this.#noted, now, PROMOTE_WINDOW_MS);
	}

	/* -- Scheduling -- */

	start(): void {
		if (this.#timer) return;
		this.#timer = setInterval(() => this.tick(), TICK_MS);
		this.#timer.unref?.();
		this.deps.log(
			`[prices] hot every ${this.config.hotMs / 1000}s, fast every ${this.config.fastMs / 1000}s, slow every ${this.config.slowMs / 1000}s, ` +
				`outside the session ${this.config.outsideMs ? `every ${this.config.outsideMs / 1000}s` : 'once'}, ` +
				`${GATE_RATE * this.config.share}/s and ${this.#lane.slots} in flight of the Nasdaq gate`
		);
		this.tick();
	}

	stop(): void {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = undefined;
	}

	/** One look at the clock: starts whichever lane or tier is due. Exposed for tests. */
	tick(): void {
		const now = this.deps.now();
		if (this.#hotDue(now)) void this.sweepHot().catch(() => {});
		for (const t of ['fast', 'slow'] as const) {
			if (this.#running[t]) continue;
			const due = this.#due(t, now);
			if (due !== undefined && due <= now) void this.sweep(t).catch(() => {});
		}
	}

	#hotDue(now: number): boolean {
		if (this.#hotRunning !== undefined) return false;
		if (this.#hotCounts.size === 0) return false;
		const window = hotWindow(this.deps.clock(now), this.#state.fast.lastSession);
		if (!window) return false;
		const holdUntil = this.deps.refusal()?.until;
		if (holdUntil !== undefined && holdUntil > now) return false;
		const cadence =
			window === 'extended' && this.#hotState.last?.session === 'closed'
				? Math.max(this.config.hotMs, EXTENDED_CLOSED_PROBE_MS)
				: this.config.hotMs;
		return this.#hotState.lastStart === undefined || now - this.#hotState.lastStart >= cadence;
	}

	#cadence(t: Tier): number {
		return t === 'fast' ? this.config.fastMs : this.config.slowMs;
	}

	#live(now: number): boolean {
		return isLive(this.deps.clock(now), this.#state.fast.lastSession);
	}

	#due(t: Tier, now: number): number | undefined {
		const s = this.#state[t];
		return nextDue(
			t,
			{
				lastStart: s.lastStart,
				lastSession: s.lastSession,
				holdUntil: this.deps.refusal()?.until,
				settled: s.settled
			},
			{ cadenceMs: this.#cadence(t), outsideMs: this.config.outsideMs },
			this.deps.clock(now),
			this.#state.fast.lastSession
		);
	}

	/* -- Sweeping -- */

	#inRoster = new Set<string>();

	async #refreshPlan(now: number): Promise<void> {
		if (this.#planAt && now - this.#planAt < PLAN_MS) {
			// The roster is current; only promotion moves.
		} else {
			const [roster, members] = await Promise.allSettled([this.deps.roster(), this.deps.members()]);
			const errors = [roster, members]
				.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
				.map((r) => (r.reason instanceof Error ? r.reason.message : String(r.reason)));
			// A failed read keeps the last good one, never an empty roster.
			if (roster.status === 'fulfilled') {
				this.#inRoster = new Set(roster.value);
				this.#rosterList = roster.value;
			}
			if (members.status === 'fulfilled') {
				this.#members = members.value;
				this.#memberSet = new Set(members.value);
			}
			this.#planAt = roster.status === 'fulfilled' && members.status === 'fulfilled' ? now : this.#planAt;
			this.#rosterInfo = {
				at: now,
				size: this.#rosterList.length,
				members: this.#members.length,
				error: errors.length ? errors.join('; ') : undefined
			};
		}
		this.#plan = planTiers(
			{
				roster: this.#rosterList,
				members: this.#members,
				funds: this.deps.funds,
				promoted: this.#promoted(now)
			},
			this.top
		);
	}

	#rosterList: string[] = [];
	#members: string[] = [];
	#memberSet = new Set<string>();

	async #refreshJoin(now: number): Promise<void> {
		if (this.#joinAt && now - this.#joinAt < JOIN_MS) return;
		this.#joinAt = now;
		try {
			this.#join = await this.deps.join();
			this.#joinInfo = {
				at: now,
				basis: this.#join.basis,
				date: this.#join.date,
				last: this.#join.last
			};
		} catch (e) {
			// The last join stands; a name without one keeps its close and has no move.
			this.#joinInfo = {
				...(this.#joinInfo ?? { at: now }),
				error: e instanceof Error ? e.message : String(e)
			};
		}
	}

	#tierOf(symbol: string): Tier {
		return this.#fastSet.has(symbol) ? 'fast' : 'slow';
	}

	get #fastSet(): Set<string> {
		if (this.#fastCache?.plan !== this.#plan)
			this.#fastCache = { plan: this.#plan, set: new Set(this.#plan.fast) };
		return this.#fastCache.set;
	}
	#fastCache: { plan: TierPlan; set: Set<string> } | undefined;

	/** One batch through the lane; a failure is returned, never thrown. */
	async #read(asked: { symbol: string; klass: nasdaq.AssetClass }[], priority: number): Promise<BatchResult> {
		const symbols = asked.map((a) => a.symbol);
		try {
			const quotes = await this.#lane.push(priority, () => this.deps.quoteBatch(asked));
			const map = new Map<string, Quoted>();
			for (const q of quotes) map.set(q.symbol, q);
			return { symbols, quotes: map };
		} catch (error) {
			return { symbols, error };
		}
	}

	/**
	 * One batch, and if it failed for any reason but a refusal, its two halves
	 * once each — so one name Nasdaq's vendor chokes on costs its own half
	 * rather than all twenty. Measured: one fast batch failed in 5 of 63
	 * sweeps with "Something went wrong", and answered when asked again. A
	 * refusal is not retried: the gate is cooling down and would not send it.
	 */
	async #readSplitting(
		asked: { symbol: string; klass: nasdaq.AssetClass }[],
		priority: number
	): Promise<BatchResult[]> {
		const result = await this.#read(asked, priority);
		if (!('error' in result) || asked.length < 2 || this.#refused(result.error)) return [result];
		const mid = Math.ceil(asked.length / 2);
		return Promise.all([this.#read(asked.slice(0, mid), priority), this.#read(asked.slice(mid), priority)]);
	}

	#refused(error: unknown): boolean {
		if (error instanceof GateClosed) return true;
		return error instanceof UpstreamError && this.deps.refuses(error.status);
	}

	/**
	 * One hot-lane tick, single-flight: sweeps up to `HOT_MAX` (40) active hot
	 * symbols oldest-checked first in at most two mixed-class batches at
	 * priority 0. Never splits/retries on failure and obeys `GateClosed`.
	 */
	sweepHot(): Promise<HotSweepReport> {
		if (this.#hotRunning) return this.#hotRunning;
		const p = this.#sweepHot().finally(() => {
			this.#hotRunning = undefined;
		});
		this.#hotRunning = p;
		return p;
	}

	async #sweepHot(): Promise<HotSweepReport> {
		const startedAt = this.deps.now();
		const plan = planHotTick([...this.#hotCounts.keys()], this.#hotCheckedAt, this.config.hotMs, HOT_MAX);
		if (plan.batch.length === 0) {
			return {
				startedAt,
				ms: 0,
				batches: 0,
				priced: 0,
				unanswered: 0,
				failed: 0,
				refused: 0
			};
		}

		this.#hotState.lastStart = startedAt;
		const askedItems: { symbol: string; klass: nasdaq.AssetClass }[] = [];
		for (const s of plan.batch) {
			const k =
				this.#klass.get(s) ?? (this.#inRoster.has(s) || this.#memberSet.has(s) ? 'stocks' : undefined);
			if (!k) {
				void this.#classOf(s).catch(() => {});
				continue;
			}
			this.#hotCheckedAt.set(s, startedAt);
			askedItems.push({ symbol: s, klass: k });
		}

		// Pack mixed asset classes together (`spy|etf` alongside `nvda|stocks`)
		// so <= 20 hot symbols take 1 request and 21–40 take 2.
		const groups = batches(askedItems);
		const report: HotSweepReport = {
			startedAt,
			ms: 0,
			batches: groups.length,
			priced: 0,
			unanswered: 0,
			failed: 0,
			refused: 0
		};
		const sessions: (TapeSession | undefined)[] = [];

		await Promise.all(
			groups.map(async (asked) => {
				const result = await this.#read(asked, 0);
				const now = this.deps.now();
				const count = merge(this.#held, [result], now);
				report.priced += count.priced;
				report.unanswered += count.unanswered;
				if ('error' in result) {
					if (this.#refused(result.error)) report.refused += result.symbols.length;
					else report.failed += result.symbols.length;
					report.firstFailure ??= `${result.symbols[0]}…: ${
						result.error instanceof Error ? result.error.message : String(result.error)
					}`;
				} else {
					for (const q of result.quotes.values()) sessions.push(q.session);
					this.#updateExtended(result, now);
					this.#emitFor(result.symbols);
				}
			})
		);

		report.ms = this.deps.now() - startedAt;
		report.session = prevailing(sessions);
		this.#hotState.sweeps++;
		this.#hotState.last = report;

		if (report.failed > 0 || report.refused > 0) {
			const refusal = this.deps.refusal();
			this.deps.log(
				`[prices] hot sweep: ${(report.ms / 1000).toFixed(1)}s, ${report.batches} batches, ` +
					`priced ${report.priced}, unanswered ${report.unanswered}, failed ${report.failed}, refused ${report.refused}` +
					(report.firstFailure ? `, first failure ${report.firstFailure}` : '') +
					(refusal
						? `, gate cooling down until ${new Date(refusal.until).toISOString()} (${refusal.status})`
						: '')
			);
		}
		return report;
	}

	/**
	 * One sweep of a tier, single-flight: a second call while one runs gets
	 * the running one. Each batch is merged as it lands, stamped with its own
	 * time, so a slow tier's forty-second sweep does not date its first names
	 * by its last.
	 */
	sweep(t: Tier): Promise<SweepReport> {
		const running = this.#running[t];
		if (running) return running;
		const p = this.#sweep(t).finally(() => {
			delete this.#running[t];
			if (t === 'fast') this.#filled();
		});
		this.#running[t] = p;
		return p;
	}

	async #sweep(t: Tier): Promise<SweepReport> {
		const startedAt = this.deps.now();
		const state = this.#state[t];
		state.lastStart = startedAt;

		await this.#refreshPlan(startedAt);
		if (!this.#live(startedAt)) await this.#refreshJoin(startedAt);

		const symbols = this.#plan[t];
		const byClass = new Map<nasdaq.AssetClass, string[]>();
		for (const s of symbols) {
			const k =
				this.#klass.get(s) ?? (this.#inRoster.has(s) || this.#memberSet.has(s) ? 'stocks' : undefined);
			// A promoted name outside the roster is read once its class is known:
			// the batch answers `spy|stocks` with "Symbol not exists".
			if (!k) {
				void this.#classOf(s).catch(() => {});
				continue;
			}
			const list = byClass.get(k);
			if (list) list.push(s);
			else byClass.set(k, [s]);
		}
		const groups = [...byClass].flatMap(([klass, list]) =>
			batches(list).map((b) => b.map((symbol) => ({ symbol, klass })))
		);

		const report: SweepReport = {
			tier: t,
			startedAt,
			ms: 0,
			batches: groups.length,
			priced: 0,
			unanswered: 0,
			failed: 0,
			refused: 0
		};
		const sessions: (TapeSession | undefined)[] = [];
		const priority = t === 'fast' ? 1 : 2;

		await Promise.all(
			groups.map(async (asked) => {
				for (const result of await this.#readSplitting(asked, priority)) {
					const now = this.deps.now();
					const count = merge(this.#held, [result], now);
					report.priced += count.priced;
					report.unanswered += count.unanswered;
					if (count.behind) report.behind = (report.behind ?? 0) + count.behind;
					if (count.kept) report.kept = (report.kept ?? 0) + count.kept;
					if ('error' in result) {
						if (this.#refused(result.error)) report.refused += result.symbols.length;
						else report.failed += result.symbols.length;
						report.firstFailure ??= `${result.symbols[0]}…: ${
							result.error instanceof Error ? result.error.message : String(result.error)
						}`;
					} else {
						for (const q of result.quotes.values()) sessions.push(q.session);
						this.#updateExtended(result, now);
						this.#emitFor(result.symbols);
					}
				}
			})
		);

		report.ms = this.deps.now() - startedAt;
		report.session = prevailing(sessions);
		state.sweeps++;
		state.last = report;
		// Only a sweep that heard from Nasdaq says which session it is; one that
		// was refused or failed outright leaves the last answer standing.
		// A night sweep that kept every held close heard from Nasdaq too.
		if (report.priced + (report.kept ?? 0) > 0) {
			state.lastSession = report.session;
			state.lastCompleteStart = startedAt;
			// Outside the session, whether this capture can be rested on: the
			// closes the tier now holds, dated, against the calendar's last session.
			report.settled =
				report.session === 'regular'
					? undefined
					: captureSettled(
							symbols.map((s) => this.#held.get(s)?.closeDate),
							this.#join?.last,
							this.#join?.date,
							symbols.flatMap((s) => (this.#held.has(s) ? [this.price(s)?.pct !== undefined] : []))
						);
			state.settled = report.settled;
		}

		const refusal = this.deps.refusal();
		this.deps.log(
			`[prices] ${t} sweep: ${(report.ms / 1000).toFixed(1)}s, ${report.batches} batches, ` +
				`priced ${report.priced}, unanswered ${report.unanswered}, failed ${report.failed}, refused ${report.refused}` +
				`, session ${report.session ?? 'unknown'}, held ${this.#held.size}` +
				(report.behind ? `, behind ${report.behind}` : '') +
				(report.kept ? `, kept ${report.kept} closes over night rows` : '') +
				(report.settled === false ? `, not settled: re-read in ${RESETTLE_MS / 60_000} min` : '') +
				(report.firstFailure ? `, first failure ${report.firstFailure}` : '') +
				(refusal
					? `, gate cooling down until ${new Date(refusal.until).toISOString()} (${refusal.status})`
					: '')
		);
		return report;
	}
}

/* ---- The dated join ----------------------------------------------------- */

/**
 * Dates the screener snapshot against the last completed session — the half
 * of the outside-session join that needs reading; `domain/lastSession.ts`
 * decides from it, and `headline` applies it. The store is the only caller:
 * the map, the movers and every other reader take the move it produced.
 *
 * Two small reads: the screener's dated one-row page, and the quote page of
 * the name on that row, whose "Closed at" block is Nasdaq's own statement of
 * the last session. During the session there is no such block, nothing is
 * dated, and nothing needs to be — the batch quote's move is the day's.
 */
export async function dating(
	screener: nasdaq.ScreenerRow[]
): Promise<Pick<SessionJoin, 'basis' | 'date' | 'anchor'>> {
	const dated = await nasdaq.screenerSession();
	if (!dated) return {};
	const quote = await nasdaq.quote(dated.symbol);
	const close = quote?.lastClose;
	if (!close) return {};

	const anchor = { date: close.date, symbol: dated.symbol, close: close.px, change: close.change };
	const downloaded = screener.find((r) => r.symbol === dated.symbol)?.close;
	return {
		basis: screenerBasis(anchor, { ...dated, downloaded }),
		date: close.date,
		anchor
	};
}

/**
 * The last session as each name's own quote page states it, for the names
 * the screener feed does not carry — the index and sector funds, which are
 * ETFs: the screener lists common stock only, so the dated join has no row
 * for them, and the batch quote's previous close cannot stand in for one on
 * an evening it is a session stale (18 November 2026, every name).
 *
 * One quote page a fund, fifteen, read only with the join — outside the
 * session, at most once in `JOIN_MS` — and cached by `nasdaq.quote` (five
 * minutes once closed). Against the gate's ten a second that is a second and
 * a half of its pace a join. Each read is settled apart: a fund whose page
 * failed has no move, and the rest keep theirs.
 */
async function statedCloses(symbols: readonly string[]): Promise<Map<string, nasdaq.SessionClose>> {
	const out = new Map<string, nasdaq.SessionClose>();
	const read = await Promise.allSettled(symbols.map((s) => nasdaq.quote(s.replace('/', '.'))));
	read.forEach((r, i) => {
		const close = r.status === 'fulfilled' ? r.value?.lastClose : undefined;
		if (close) out.set(symbols[i], close);
	});
	return out;
}

/* ---- The process's store ------------------------------------------------ */

const nasdaqGate = () => gateFor('https://api.nasdaq.com/');

/** The production readers, through the existing cached sources. */
export const liveDeps = (): StoreDeps => ({
	roster: async () => (await nasdaq.universe()).map((r) => r.symbol),
	members: async () => (await ssga.sp500()).members.map((m) => spell(m.symbol)),
	funds: FUNDS,
	quoteBatch: (asked) => nasdaq.quoteBatch(asked),
	assetClass: (s) => nasdaq.assetClass(s.replace('/', '.')),
	join: async () => {
		// The calendar is settled apart: without it the join is what it was.
		const calendar = nasdaq.marketCalendar().catch(() => null);
		const screener = await nasdaq.screenerRows();
		const { basis, date, anchor } = await dating(screener);
		const bySymbol = new Map(screener.map((r) => [r.symbol, { close: r.close, pct: r.pct }]));
		const stated = await statedCloses(FUNDS.filter((f) => !bySymbol.has(f)));
		const last = lastSessionDate((await calendar) ?? undefined, easternOf(Date.now()));
		return { basis, date, anchor, last, screened: (s) => bySymbol.get(s), stated: (s) => stated.get(s) };
	},
	refusal: () => nasdaqGate().refusal(),
	refuses: (status) => nasdaqGate().refuses(status),
	now: Date.now,
	clock: (now) => {
		const e = easternOf(now);
		const [y, m, d] = e.date.split('-').map(Number);
		return {
			weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay(),
			minutes: e.minutes
		};
	},
	log: (line) => console.log(line)
});

let store: PriceStore | undefined;

/**
 * The process's store, built from the live sources on first use — except under
 * Vitest, where nothing is built and only `setPriceStore` installs one, so no
 * test can put a sweep or a priming read on a real upstream.
 */
function instance(): PriceStore | undefined {
	if (!store && !process.env.VITEST) {
		const config = storeConfig(process.env, (m) => console.warn(`[prices] ${m}`));
		store = new PriceStore(config, liveDeps());
	}
	return store;
}

/** Test seam: installs a store over fake sources, or clears it. */
export function setPriceStore(next: PriceStore | undefined): void {
	store?.stop();
	store = next;
}

/** Starts the sweeps. Idempotent. */
export function start(): void {
	instance()?.start();
	const refresh = () =>
		knownSplits()
			.then((k) => (splits = k))
			.catch(() => {});
	void refresh();
	setInterval(refresh, SPLITS_REFRESH_MS).unref?.();
}

/**
 * The kept splits (`server/splits.ts`), read hourly from `start` so the two
 * accessors below stay synchronous. Empty under Vitest and before the first
 * read, which is no split known.
 */
let splits: Split[] = [];
const SPLITS_REFRESH_MS = 60 * 60_000;

/** Test seam. */
export function setSplits(next: Split[]): void {
	splits = next;
}

/**
 * A close dated on a split's own day, measured from the session before in the
 * same shares (`domain/splits.ts` `closeMoveOnSplitDay`): SNDK's split evening
 * read −89.51% from the old-share close, on the map, the movers, the screener
 * and the headline. Every other price is returned as held.
 */
function onSplitDay(p: StoredPrice | undefined): StoredPrice | undefined {
	if (!p || p.basis !== 'close' || !splits.length) return p;
	const app = p.symbol.replace('/', '.');
	const mine = splits.filter((s) => s.symbol === app);
	if (!mine.length) return p;
	const m = closeMoveOnSplitDay(p, mine);
	if (!m) return p;
	const { change: _c, pct: _p, ...rest } = p;
	return { ...rest, ...m };
}

/** Resolves once the first fast sweep has finished. */
export function ready(): Promise<void> {
	return instance()?.ready() ?? Promise.resolve();
}

export function price(symbol: string): StoredPrice | undefined {
	return onSplitDay(instance()?.price(symbol));
}

export function prices(symbols: readonly string[]): Map<string, StoredPrice> {
	const held = instance()?.prices(symbols) ?? new Map<string, StoredPrice>();
	if (!splits.length) return held;
	for (const [sym, p] of held) held.set(sym, onSplitDay(p)!);
	return held;
}

/** The last completed session's date, by Nasdaq's calendar, where the store has read it. */
export function lastSession(): string | undefined {
	return instance()?.lastSession();
}

export function status(): StoreStatus | undefined {
	return instance()?.status();
}

/** A terminal asked `/api/bars` for `symbol`: hold it in the fast tier for ten minutes. */
export function promote(symbol: string): void {
	instance()?.promote(symbol);
}

/** Current held ticks for `symbols` (dot-spelled, split-day adjusted, effective hot cadence). */
export function ticksFor(symbols: readonly string[]): ApiPriceTick[] {
	return instance()?.ticksFor(symbols) ?? [];
}

/** Current validated extended-hours prints for `symbols` (dot-spelled, current hot/tier cadence). */
export function extendedTicksFor(symbols: readonly string[]): ApiExtended[] {
	return instance()?.extendedTicksFor(symbols) ?? [];
}

/** Subscribes to tick and extended-print changes and ref-counts `hot` symbols; no-op when no store is installed. */
export function subscribe(opts: PriceSubscription): () => void {
	return instance()?.subscribe(opts) ?? (() => {});
}
