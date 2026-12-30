/**
 * In-process background job runner for Meridian's six self-calling jobs.
 *
 * Replaces the six Cloud Scheduler HTTP jobs that previously called this same
 * single-VM Node process over the public internet (`warm-overview`,
 * `warm-universe`, `collect-social`, `collect-news`, `collect-intraday`,
 * `collect-politicians`), following the pattern of `server/scrape.ts` and
 * `server/metrics/digest.ts`.
 *
 * ## What runs and when
 *
 * - **Market warmers** (`warm-overview` -> `tape.overview()`, `warm-universe`
 *   -> `screener.largest(250)`, matching `GET /api/overview` and
 *   `GET /api/universe`): every 60s during weekdays `09:00–16:59 ET`. Quiet on
 *   success; logs a concise `[jobs]` error line only when a warmer fails.
 * - **Social chatter** (`collect-social` -> `social.ingest()`): top of every
 *   UTC hour, up to 3 retries (`30s`, `60s`, `120s`), plus startup catch-up
 *   when the current UTC hour snapshot is not yet in the store.
 * - **GDELT news** (`collect-news` -> `news.ingest()`): `:05/:20/:35/:50` UTC,
 *   1 retry after `60s` (next tick automatically reads up to 8 missed slots).
 * - **Intraday 5D archive** (`collect-intraday` -> `intraday.ingest()`):
 *   `16:20` and `20:20 ET` Mon–Fri, 1 retry after `60s`, plus startup catch-up
 *   when booting on a weekday at or after `16:20 ET` (idempotent: 1 Nasdaq
 *   probe when the session is already stored).
 * - **House PTR politicians** (`collect-politicians` ->
 *   `congressIngest.ingest()`): `08:20` and `20:20 ET` daily, 1 retry after
 *   `60s`.
 *
 * ## Safety invariants
 *
 * - Controlled by `IN_PROCESS_JOBS=on|off` (unset = `on` in `production` only;
 *   never under Vitest unless `allowInTest: true` is passed).
 * - Independent single-flight lock per job: a slow run or active retry backoff
 *   never overlaps itself and never blocks any other job.
 * - Every timer calls `.unref?.()` so shutdown is never held open.
 * - Every error is caught and logged with `[jobs]`; no rejection escapes.
 * - Existing `/api/ingest/*` HTTP routes stay untouched for manual `--now` /
 *   `--backfill` runs and Cloud Scheduler rollback (`IN_PROCESS_JOBS=off`).
 */

import {
	isMarketWarmWindow,
	needsSocialCatchup,
	nextIntradayRunAt,
	nextNewsRunAt,
	nextPoliticiansRunAt,
	nextSocialRunAt,
	shouldCatchupIntraday,
	WARM_INTERVAL_MS
} from '$lib/domain/jobSchedule';
import { ingest as ingestPoliticians, type CongressIngestReport } from './congressIngest';
import { socialHistory } from './history/drivers';
import { ingest as ingestIntraday, type IngestReport as IntradayIngestReport } from './intraday';
import { ingest as ingestNews, type NewsIngestResult } from './news';
import { largest as largestUniverse } from './screener';
import { ingest as ingestSocial, type IngestResult as SocialIngestResult } from './social';
import { overview } from './tape';

/** Matches `GET /api/universe` (`src/routes/api/universe/+server.ts`). */
const WARM_UNIVERSE_LIMIT = 250;

/** Retry backoff schedule for `collect-social` (matches Cloud Scheduler `--max-retry-attempts=3`). */
export const SOCIAL_RETRY_DELAYS_MS = [30_000, 60_000, 120_000] as const;

/** Retry backoff schedule for `collect-news`, `collect-intraday`, `collect-politicians` (`--max-retry-attempts=1`). */
export const SINGLE_RETRY_DELAYS_MS = [60_000] as const;

export type JobName =
	| 'warm-overview'
	| 'warm-universe'
	| 'collect-social'
	| 'collect-news'
	| 'collect-intraday'
	| 'collect-politicians';

export interface JobRunners {
	warmOverview: () => Promise<unknown>;
	warmUniverse: () => Promise<unknown>;
	collectSocial: () => Promise<SocialIngestResult>;
	latestSocialAt: () => Promise<number | null>;
	collectNews: () => Promise<NewsIngestResult>;
	collectIntraday: () => Promise<IntradayIngestReport>;
	collectPoliticians: () => Promise<CongressIngestReport>;
}

export interface JobsOptions {
	now?: () => number;
	env?: Record<string, string | undefined>;
	log?: (message: string) => void;
	warn?: (message: string) => void;
	error?: (message: string) => void;
	runners?: Partial<JobRunners>;
	/** Test-only override to exercise the job runner inside Vitest. */
	allowInTest?: boolean;
}

const liveRunners = (): JobRunners => ({
	warmOverview: () => overview(),
	warmUniverse: () => largestUniverse(WARM_UNIVERSE_LIMIT),
	collectSocial: () => ingestSocial(),
	latestSocialAt: async () => (await socialHistory().latest())?.at ?? null,
	collectNews: () => ingestNews(),
	collectIntraday: () => ingestIntraday(),
	collectPoliticians: () => ingestPoliticians()
});

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Whether this process should run the six background jobs in-process.
 *
 * - Always `false` when `VITEST` is set in `env`.
 * - `IN_PROCESS_JOBS=on` or `off` (case-insensitive, trimmed) decides outright.
 * - Any other non-empty value is logged via `warn` and read as unset.
 * - Unset: enabled only when `NODE_ENV === 'production'`.
 */
export function jobsScheduleWanted(
	env: Record<string, string | undefined> = process.env,
	warn: (message: string) => void = console.warn
): boolean {
	if (env.VITEST) return false;
	const setting = (env.IN_PROCESS_JOBS ?? '').trim().toLowerCase();
	if (setting === 'on') return true;
	if (setting === 'off') return false;
	if (setting) warn(`[jobs] IN_PROCESS_JOBS=${setting} is not "on" or "off"; read as unset`);
	return env.NODE_ENV === 'production';
}

/* ---- Runtime state ------------------------------------------------------ */

let running = false;
let generation = 0;

const timers = new Set<ReturnType<typeof setTimeout>>();
const intervals = new Set<ReturnType<typeof setInterval>>();
const sleepCancels = new Set<() => void>();
const inFlight = new Set<JobName>();

interface CollectorSpec<T> {
	name: Exclude<JobName, 'warm-overview' | 'warm-universe'>;
	nextAt: (nowMs: number) => number;
	retryDelaysMs: readonly number[];
	run: () => Promise<T>;
	summarize: (result: T, ms: number) => string;
}

/**
 * Sleeps for `delayMs` with an `.unref?.()` timer that `stopJobs()` cancels
 * immediately. Resolves `true` when the delay elapsed in the same generation,
 * `false` if cancelled by `stopJobs()`.
 */
function sleep(delayMs: number, gen: number): Promise<boolean> {
	if (gen !== generation) return Promise.resolve(false);
	return new Promise<boolean>((resolve) => {
		let settled = false;
		const cancel = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			timers.delete(timer);
			sleepCancels.delete(cancel);
			resolve(false);
		};
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			timers.delete(timer);
			sleepCancels.delete(cancel);
			resolve(gen === generation);
		}, delayMs);
		timer.unref?.();
		timers.add(timer);
		sleepCancels.add(cancel);
	});
}

function summarizeSocial(r: SocialIngestResult, ms: number): string {
	return `[jobs] collect-social ok rows=${r.rows} tracked=${r.tracked} toned=${r.toned} pruned=${r.pruned} (${ms}ms)`;
}

function summarizeNews(r: NewsIngestResult, ms: number): string {
	const waiting = r.waiting ? ` waiting=${r.waiting}` : '';
	const err = r.error ? ` err=${r.error}` : '';
	return `[jobs] collect-news ok read=${r.read.length} kept=${r.kept} tagged=${r.tagged} companies=${r.companies}${waiting}${err} (${ms}ms)`;
}

function summarizeIntraday(r: IntradayIngestReport, ms: number): string {
	const session = r.session ? ` session=${r.session}` : '';
	return `[jobs] collect-intraday ${r.status}${session} read=${r.read} stored=${r.stored} gaps=${r.gaps} (${ms}ms)`;
}

function summarizePoliticians(r: CongressIngestReport, ms: number): string {
	return `[jobs] collect-politicians ${r.status} read=${r.read.length} backlog=${r.backlog} annuals=${r.annuals.read.length} (${ms}ms)`;
}

/**
 * Starts the in-process timers for both market cache warmers and all four
 * scheduled collectors, plus startup catch-up for `collect-social` and
 * `collect-intraday`.
 *
 * Idempotent on repeated calls; skipped under Vitest unless `allowInTest: true`.
 */
export function startJobs(opts: JobsOptions = {}): void {
	const inTest = Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');
	if (inTest && !opts.allowInTest) return;
	if (running) return;

	const rawEnv = opts.env ?? process.env;
	const env = opts.allowInTest && opts.env === undefined ? { ...rawEnv, VITEST: undefined } : rawEnv;
	const now = opts.now ?? Date.now;
	const log = opts.log ?? console.info;
	const warn = opts.warn ?? console.warn;
	const error = opts.error ?? console.error;

	if (!jobsScheduleWanted(env, warn)) {
		log('[jobs] in-process jobs disabled (IN_PROCESS_JOBS); /api/ingest/* routes remain available');
		return;
	}

	const runners: JobRunners = { ...liveRunners(), ...opts.runners };
	running = true;
	const gen = ++generation;

	const runWarmer = async (name: 'warm-overview' | 'warm-universe', fn: () => Promise<unknown>): Promise<void> => {
		if (gen !== generation || inFlight.has(name)) return;
		inFlight.add(name);
		try {
			await fn();
		} catch (e) {
			if (gen === generation) error(`[jobs] ${name} failed: ${messageOf(e)}`);
		} finally {
			if (gen === generation) inFlight.delete(name);
		}
	};

	const runCollector = async <T>(spec: CollectorSpec<T>): Promise<void> => {
		if (gen !== generation) return;
		if (inFlight.has(spec.name)) {
			warn(`[jobs] ${spec.name} skipped: previous run still in flight`);
			return;
		}
		inFlight.add(spec.name);
		const totalAttempts = 1 + spec.retryDelaysMs.length;
		try {
			for (let attempt = 1; attempt <= totalAttempts; attempt++) {
				if (gen !== generation) return;
				const began = now();
				try {
					const result = await spec.run();
					if (gen === generation) log(spec.summarize(result, Math.max(0, now() - began)));
					return;
				} catch (e) {
					if (gen !== generation) return;
					const msg = messageOf(e);
					if (attempt < totalAttempts) {
						const delayMs = spec.retryDelaysMs[attempt - 1];
						warn(
							`[jobs] ${spec.name} attempt ${attempt}/${totalAttempts} failed (${msg}); retrying in ${delayMs / 1000}s`
						);
						const cont = await sleep(delayMs, gen);
						if (!cont) return;
					} else {
						error(`[jobs] ${spec.name} failed after ${totalAttempts} attempts: ${msg}`);
					}
				}
			}
		} finally {
			if (gen === generation) inFlight.delete(spec.name);
		}
	};

	const armCollector = <T>(spec: CollectorSpec<T>, fromMs: number): void => {
		if (gen !== generation) return;
		const targetAt = spec.nextAt(fromMs);
		const delay = Math.max(1, targetAt - now());
		const timer = setTimeout(() => {
			timers.delete(timer);
			if (gen !== generation) return;
			const firedAt = Math.max(now(), targetAt);
			void runCollector(spec);
			armCollector(spec, firedAt);
		}, delay);
		timer.unref?.();
		timers.add(timer);
	};

	const socialSpec: CollectorSpec<SocialIngestResult> = {
		name: 'collect-social',
		nextAt: nextSocialRunAt,
		retryDelaysMs: SOCIAL_RETRY_DELAYS_MS,
		run: () => runners.collectSocial(),
		summarize: summarizeSocial
	};

	const newsSpec: CollectorSpec<NewsIngestResult> = {
		name: 'collect-news',
		nextAt: nextNewsRunAt,
		retryDelaysMs: SINGLE_RETRY_DELAYS_MS,
		run: () => runners.collectNews(),
		summarize: summarizeNews
	};

	const intradaySpec: CollectorSpec<IntradayIngestReport> = {
		name: 'collect-intraday',
		nextAt: nextIntradayRunAt,
		retryDelaysMs: SINGLE_RETRY_DELAYS_MS,
		run: () => runners.collectIntraday(),
		summarize: summarizeIntraday
	};

	const politiciansSpec: CollectorSpec<CongressIngestReport> = {
		name: 'collect-politicians',
		nextAt: nextPoliticiansRunAt,
		retryDelaysMs: SINGLE_RETRY_DELAYS_MS,
		run: () => runners.collectPoliticians(),
		summarize: summarizePoliticians
	};

	// Market warmers: 60s cadence, gated to weekdays 09:00–16:59 ET.
	const warmInterval = setInterval(() => {
		if (gen !== generation) return;
		if (!isMarketWarmWindow(now())) return;
		void runWarmer('warm-overview', runners.warmOverview);
		void runWarmer('warm-universe', runners.warmUniverse);
	}, WARM_INTERVAL_MS);
	warmInterval.unref?.();
	intervals.add(warmInterval);

	// Collectors: self-rearming wall-clock timers.
	const currentMs = now();
	armCollector(socialSpec, currentMs);
	armCollector(newsSpec, currentMs);
	armCollector(intradaySpec, currentMs);
	armCollector(politiciansSpec, currentMs);

	log(
		'[jobs] started in-process schedule (warmers 60s ET market hours; social hourly UTC; news :05/:20/:35/:50 UTC; intraday 16:20/20:20 ET Mon-Fri; politicians 08:20/20:20 ET daily)'
	);

	// Startup catch-up: social (if current UTC hour snapshot is missing).
	void (async () => {
		let latestAt: number | null = null;
		try {
			latestAt = await runners.latestSocialAt();
		} catch (e) {
			if (gen !== generation) return;
			warn(`[jobs] collect-social startup check failed (${messageOf(e)}); running catch-up`);
		}
		if (gen !== generation) return;
		if (needsSocialCatchup(latestAt, now())) {
			log('[jobs] collect-social startup catch-up: current UTC hour missing');
			await runCollector(socialSpec);
		}
	})();

	// Startup catch-up: intraday (weekday at or after 16:20 ET).
	if (shouldCatchupIntraday(currentMs)) {
		log('[jobs] collect-intraday startup catch-up: weekday at/after 16:20 ET');
		void runCollector(intradaySpec);
	}
}

/** Cancels all active job/retry timers and resets scheduler state. */
export function stopJobs(): void {
	running = false;
	generation++;
	for (const cancel of [...sleepCancels]) cancel();
	sleepCancels.clear();
	for (const timer of timers) clearTimeout(timer);
	timers.clear();
	for (const interval of intervals) clearInterval(interval);
	intervals.clear();
	inFlight.clear();
}
