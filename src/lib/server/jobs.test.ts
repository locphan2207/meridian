import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { easternInstant } from '$lib/domain/intraday';
import type { CongressIngestReport } from './congressIngest';
import type { IngestReport as IntradayIngestReport } from './intraday';
import {
	jobsScheduleWanted,
	SINGLE_RETRY_DELAYS_MS,
	SOCIAL_RETRY_DELAYS_MS,
	startJobs,
	stopJobs,
	type JobRunners
} from './jobs';
import type { NewsIngestResult } from './news';
import type { IngestResult as SocialIngestResult } from './social';

const SOCIAL_OK: SocialIngestResult = {
	at: Date.parse('2026-05-11T14:00:00Z'),
	rows: 500,
	tracked: 80,
	pruned: 0,
	toned: 42,
	store: 'memory',
	durable: false
};

const NEWS_OK: NewsIngestResult = {
	read: ['20260511140000'],
	skipped: [],
	gaps: 0,
	cursor: '20260511140000',
	rows: 1000,
	kept: 50,
	tagged: 12,
	companies: 9,
	store: 'memory',
	durable: false
};

const INTRADAY_OK: IntradayIngestReport = {
	status: 'stored',
	session: '2026-05-11',
	closeMinute: 960,
	population: { funds: 15, members: 503, recent: 2, total: 520 },
	read: 520,
	stored: 520,
	gaps: 0,
	gapSample: [],
	bases: 520,
	rebased: 0,
	rows: 520,
	ms: 1000
};

const POLITICIANS_OK: CongressIngestReport = {
	chamber: 'house',
	status: 'not-modified',
	indexes: [],
	candidates: 0,
	backlog: 0,
	read: [],
	partial: [],
	paper: [],
	missing: [],
	failed: [],
	pending: [],
	unmatched: [],
	unlinked: [],
	rows: 0,
	annuals: {
		members: 0,
		unmatched: 0,
		backlog: 0,
		read: [],
		partial: [],
		paper: [],
		missing: [],
		other: [],
		pending: [],
		failed: [],
		assets: 0,
		unread: 0
	},
	writes: { filings: 0, memberYears: 0, months: 0, members: 0, ledger: 1 },
	requests: 2,
	ms: 120,
	store: 'memory',
	durable: false
};

function makeRunners(overrides: Partial<JobRunners> = {}): {
	runners: JobRunners;
	spies: {
		warmOverview: ReturnType<typeof vi.fn<() => Promise<unknown>>>;
		warmUniverse: ReturnType<typeof vi.fn<() => Promise<unknown>>>;
		collectSocial: ReturnType<typeof vi.fn<() => Promise<SocialIngestResult>>>;
		latestSocialAt: ReturnType<typeof vi.fn<() => Promise<number | null>>>;
		collectNews: ReturnType<typeof vi.fn<() => Promise<NewsIngestResult>>>;
		collectIntraday: ReturnType<typeof vi.fn<() => Promise<IntradayIngestReport>>>;
		collectPoliticians: ReturnType<typeof vi.fn<() => Promise<CongressIngestReport>>>;
	};
} {
	const spies = {
		warmOverview: vi.fn<() => Promise<unknown>>(async () => ({})),
		warmUniverse: vi.fn<() => Promise<unknown>>(async () => []),
		collectSocial: vi.fn<() => Promise<SocialIngestResult>>(async () => SOCIAL_OK),
		latestSocialAt: vi.fn<() => Promise<number | null>>(async () => Date.now()),
		collectNews: vi.fn<() => Promise<NewsIngestResult>>(async () => NEWS_OK),
		collectIntraday: vi.fn<() => Promise<IntradayIngestReport>>(async () => INTRADAY_OK),
		collectPoliticians: vi.fn<() => Promise<CongressIngestReport>>(async () => POLITICIANS_OK)
	};
	return {
		runners: { ...spies, ...overrides },
		spies
	};
}

beforeEach(() => {
	stopJobs();
});

afterEach(() => {
	stopJobs();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('jobsScheduleWanted', () => {
	const quiet = () => {};

	it('is enabled only in production when IN_PROCESS_JOBS is unset', () => {
		expect(jobsScheduleWanted({ NODE_ENV: 'production' }, quiet)).toBe(true);
		expect(jobsScheduleWanted({ NODE_ENV: 'development' }, quiet)).toBe(false);
		expect(jobsScheduleWanted({}, quiet)).toBe(false);
	});

	it('honors IN_PROCESS_JOBS=on|off case-insensitively and trimmed', () => {
		expect(jobsScheduleWanted({ NODE_ENV: 'production', IN_PROCESS_JOBS: 'off' }, quiet)).toBe(false);
		expect(jobsScheduleWanted({ NODE_ENV: 'production', IN_PROCESS_JOBS: ' OFF ' }, quiet)).toBe(false);
		expect(jobsScheduleWanted({ NODE_ENV: 'development', IN_PROCESS_JOBS: 'on' }, quiet)).toBe(true);
		expect(jobsScheduleWanted({ NODE_ENV: 'development', IN_PROCESS_JOBS: ' ON ' }, quiet)).toBe(true);
	});

	it('warns on unrecognized IN_PROCESS_JOBS values and falls back to unset behavior', () => {
		const warns: string[] = [];
		expect(
			jobsScheduleWanted({ NODE_ENV: 'production', IN_PROCESS_JOBS: 'maybe' }, (m) => warns.push(m))
		).toBe(true);
		expect(
			jobsScheduleWanted({ NODE_ENV: 'development', IN_PROCESS_JOBS: 'yes' }, (m) => warns.push(m))
		).toBe(false);
		expect(warns).toHaveLength(2);
		expect(warns[0]).toMatch(/\[jobs\] IN_PROCESS_JOBS=maybe/);
		expect(warns[1]).toMatch(/\[jobs\] IN_PROCESS_JOBS=yes/);
	});

	it('is always disabled when VITEST is set', () => {
		expect(jobsScheduleWanted({ VITEST: 'true', NODE_ENV: 'production' }, quiet)).toBe(false);
		expect(jobsScheduleWanted({ VITEST: '1', IN_PROCESS_JOBS: 'on' }, quiet)).toBe(false);
	});
});

describe('startJobs Vitest guard, idempotency, and schedule gating', () => {
	it('does nothing under Vitest unless allowInTest is passed', () => {
		const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
		const { runners, spies } = makeRunners();
		startJobs({ env: { NODE_ENV: 'production' }, runners });
		expect(infoSpy).not.toHaveBeenCalled();
		expect(spies.latestSocialAt).not.toHaveBeenCalled();
	});

	it('logs disabled and arms no timers when IN_PROCESS_JOBS=off', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(easternInstant('2026-05-11', 10 * 60)); // Mon 10:00 EDT
		const logs: string[] = [];
		const { runners, spies } = makeRunners();

		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production', IN_PROCESS_JOBS: 'off' },
			log: (m) => logs.push(m),
			runners
		});

		await vi.advanceTimersByTimeAsync(2 * 3_600_000);
		expect(logs).toEqual(['[jobs] in-process jobs disabled (IN_PROCESS_JOBS); /api/ingest/* routes remain available']);
		expect(spies.warmOverview).not.toHaveBeenCalled();
		expect(spies.warmUniverse).not.toHaveBeenCalled();
		expect(spies.collectSocial).not.toHaveBeenCalled();
		expect(spies.collectNews).not.toHaveBeenCalled();
	});

	it('is idempotent when startJobs is called twice', async () => {
		vi.useFakeTimers();
		// Monday 2026-05-11 10:00 EDT (14:00 UTC)
		const startMs = Date.parse('2026-05-11T14:00:00.000Z');
		vi.setSystemTime(startMs);
		const { runners, spies } = makeRunners({
			latestSocialAt: async () => startMs
		});

		const opts = {
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			runners
		};
		startJobs(opts);
		startJobs(opts);

		await vi.advanceTimersByTimeAsync(60_000);
		expect(spies.warmOverview).toHaveBeenCalledTimes(1);
		expect(spies.warmUniverse).toHaveBeenCalledTimes(1);
	});
});

describe('market warmers', () => {
	it('run every 60s only during weekdays 09:00–16:59 ET and stay quiet on success', async () => {
		vi.useFakeTimers();
		// Monday 2026-05-11 08:58:30 EDT = 12:58:30Z
		const startMs = Date.parse('2026-05-11T12:58:30.000Z');
		vi.setSystemTime(startMs);
		const logs: string[] = [];
		const errors: string[] = [];
		const { runners, spies } = makeRunners({ latestSocialAt: async () => startMs });

		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: (m) => logs.push(m),
			error: (m) => errors.push(m),
			runners
		});
		logs.length = 0; // ignore startup banner

		// +60s -> 08:59:30 EDT (outside window)
		await vi.advanceTimersByTimeAsync(60_000);
		expect(spies.warmOverview).toHaveBeenCalledTimes(0);
		expect(spies.warmUniverse).toHaveBeenCalledTimes(0);

		// +60s -> 09:00:30 EDT (13:00:30Z, inside window; 13:00:00Z also triggers hourly collect-social)
		await vi.advanceTimersByTimeAsync(60_000);
		expect(spies.warmOverview).toHaveBeenCalledTimes(1);
		expect(spies.warmUniverse).toHaveBeenCalledTimes(1);
		expect(logs.filter((l) => l.includes('warm-'))).toEqual([]); // warmers stay quiet on success
		expect(errors).toEqual([]);

		// Jump to 16:59:30 EDT on Monday -> inside window on tick at 16:59:30, outside at 17:00:30
		stopJobs();
		vi.setSystemTime(Date.parse('2026-05-11T20:58:30.000Z')); // 16:58:30 EDT
		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			error: (m) => errors.push(m),
			runners: { ...runners, latestSocialAt: async () => Date.now() }
		});
		await vi.advanceTimersByTimeAsync(60_000); // 16:59:30 EDT
		expect(spies.warmOverview).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(60_000); // 17:00:30 EDT
		expect(spies.warmOverview).toHaveBeenCalledTimes(2);

		// Saturday 11:00 EDT -> never runs
		stopJobs();
		vi.setSystemTime(easternInstant('2026-05-16', 11 * 60));
		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			runners: { ...runners, latestSocialAt: async () => Date.now() }
		});
		await vi.advanceTimersByTimeAsync(5 * 60_000);
		expect(spies.warmOverview).toHaveBeenCalledTimes(2);
	});

	it('isolates warmers with independent single-flight locks and catches errors', async () => {
		vi.useFakeTimers();
		// Monday 2026-05-11 10:00 EDT
		const startMs = easternInstant('2026-05-11', 10 * 60);
		vi.setSystemTime(startMs);

		let releaseOverview!: () => void;
		const slowOverview = new Promise<void>((resolve) => {
			releaseOverview = resolve;
		});
		let overviewCalls = 0;
		let universeCalls = 0;
		const errors: string[] = [];

		const { runners } = makeRunners({
			latestSocialAt: async () => startMs,
			warmOverview: async () => {
				overviewCalls++;
				await slowOverview;
			},
			warmUniverse: async () => {
				universeCalls++;
				if (universeCalls === 1) throw new Error('nasdaq timeout');
			}
		});

		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			error: (m) => errors.push(m),
			runners
		});

		// Tick 1: overview hangs in flight; universe fails and logs cleanly
		await vi.advanceTimersByTimeAsync(60_000);
		expect(overviewCalls).toBe(1);
		expect(universeCalls).toBe(1);
		expect(errors).toEqual(['[jobs] warm-universe failed: nasdaq timeout']);

		// Tick 2: overview is still in flight (skipped), universe runs independently
		await vi.advanceTimersByTimeAsync(60_000);
		expect(overviewCalls).toBe(1);
		expect(universeCalls).toBe(2);

		// Release overview -> Tick 3 runs overview again
		releaseOverview();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(overviewCalls).toBe(2);
		expect(universeCalls).toBe(3);
	});
});

describe('collectors scheduling, startup catch-up, single-flight, and retry backoff', () => {
	it('runs collect-social startup catch-up when current UTC hour is missing and skips when already stored', async () => {
		vi.useFakeTimers();
		// Monday 2026-05-11 14:15 UTC (10:15 EDT — before intraday catch-up)
		const startMs = Date.parse('2026-05-11T14:15:00.000Z');
		vi.setSystemTime(startMs);

		// Case 1: previous hour only -> should catch up
		const { runners: r1, spies: s1 } = makeRunners({
			latestSocialAt: async () => Date.parse('2026-05-11T13:00:00.000Z')
		});
		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			runners: r1
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(s1.collectSocial).toHaveBeenCalledTimes(1);
		expect(s1.collectIntraday).toHaveBeenCalledTimes(0);

		// Case 2: current UTC hour already stored -> should NOT catch up
		stopJobs();
		const { runners: r2, spies: s2 } = makeRunners({
			latestSocialAt: async () => Date.parse('2026-05-11T14:00:00.000Z')
		});
		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			runners: r2
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(s2.collectSocial).toHaveBeenCalledTimes(0);

		// Advance 45m to 15:00:00Z -> scheduled hourly tick runs
		await vi.advanceTimersByTimeAsync(45 * 60_000);
		expect(s2.collectSocial).toHaveBeenCalledTimes(1);

		// Case 3: latestSocialAt throws -> warns and still triggers catch-up without crashing
		stopJobs();
		vi.setSystemTime(startMs);
		const warns: string[] = [];
		const { runners: r3, spies: s3 } = makeRunners({
			latestSocialAt: async () => {
				throw new Error('firestore unavailable');
			}
		});
		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			warn: (m) => warns.push(m),
			runners: r3
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(warns).toEqual([
			'[jobs] collect-social startup check failed (firestore unavailable); running catch-up'
		]);
		expect(s3.collectSocial).toHaveBeenCalledTimes(1);
	});

	it('runs collect-intraday startup catch-up on weekdays at/after 16:20 ET, never before or on weekends', async () => {
		vi.useFakeTimers();

		// Monday 17:00 EDT -> catches up immediately
		const mon1700 = easternInstant('2026-05-11', 17 * 60);
		vi.setSystemTime(mon1700);
		const { runners: r1, spies: s1 } = makeRunners({ latestSocialAt: async () => mon1700 });
		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			runners: r1
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(s1.collectIntraday).toHaveBeenCalledTimes(1);

		// Saturday 17:00 EDT -> does NOT catch up
		stopJobs();
		const sat1700 = easternInstant('2026-05-16', 17 * 60);
		vi.setSystemTime(sat1700);
		const { runners: r2, spies: s2 } = makeRunners({ latestSocialAt: async () => sat1700 });
		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			runners: r2
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(s2.collectIntraday).toHaveBeenCalledTimes(0);
	});

	it('fires news (:05/:20/:35/:50 UTC), intraday (16:20/20:20 ET), and politicians (08:20/20:20 ET) on schedule', async () => {
		vi.useFakeTimers();
		// Monday 2026-05-11 08:15 EDT = 12:15:00Z
		const startMs = Date.parse('2026-05-11T12:15:00.000Z');
		vi.setSystemTime(startMs);

		const logs: string[] = [];
		const { runners, spies } = makeRunners({ latestSocialAt: async () => startMs });
		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: (m) => logs.push(m),
			runners
		});

		// +5m -> 12:20Z (08:20 EDT): news + politicians fire
		await vi.advanceTimersByTimeAsync(5 * 60_000);
		expect(spies.collectNews).toHaveBeenCalledTimes(1);
		expect(spies.collectPoliticians).toHaveBeenCalledTimes(1);
		expect(spies.collectIntraday).toHaveBeenCalledTimes(0);
		expect(spies.collectSocial).toHaveBeenCalledTimes(0);

		// +15m -> 12:35Z: news fires again
		await vi.advanceTimersByTimeAsync(15 * 60_000);
		expect(spies.collectNews).toHaveBeenCalledTimes(2);

		// Advance to 16:20 EDT (20:20Z) -> +7h45m more
		await vi.advanceTimersByTimeAsync((7 * 60 + 45) * 60_000);
		expect(spies.collectIntraday).toHaveBeenCalledTimes(1);
		expect(spies.collectSocial).toHaveBeenCalledTimes(8); // 13..20 UTC
		expect(logs.some((l) => l.startsWith('[jobs] collect-intraday stored session=2026-05-11'))).toBe(true);
		expect(logs.some((l) => l.startsWith('[jobs] collect-politicians not-modified'))).toBe(true);
	});

	it('retries collect-social up to 3 times with 30s / 60s / 120s backoff and logs final failure', async () => {
		vi.useFakeTimers();
		expect(SOCIAL_RETRY_DELAYS_MS).toEqual([30_000, 60_000, 120_000]);

		// Start at 13:59:00Z with current hour already stored so we test the 14:00:00Z tick cleanly
		const startMs = Date.parse('2026-05-11T13:59:00.000Z');
		vi.setSystemTime(startMs);

		const warns: string[] = [];
		const errors: string[] = [];
		let attempts = 0;
		const { runners } = makeRunners({
			latestSocialAt: async () => startMs,
			collectSocial: async () => {
				attempts++;
				throw new Error(`apewisdom 503 #${attempts}`);
			}
		});

		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			warn: (m) => warns.push(m),
			error: (m) => errors.push(m),
			runners
		});

		// 14:00:00Z -> attempt 1 fails, schedules retry 1 in 30s
		await vi.advanceTimersByTimeAsync(60_000);
		expect(attempts).toBe(1);
		expect(warns).toHaveLength(1);
		expect(warns[0]).toContain('attempt 1/4 failed');
		expect(warns[0]).toContain('retrying in 30s');

		// 29.999s later -> retry 1 has not fired yet
		await vi.advanceTimersByTimeAsync(29_999);
		expect(attempts).toBe(1);
		// +1ms -> attempt 2 fails, schedules retry 2 in 60s
		await vi.advanceTimersByTimeAsync(1);
		expect(attempts).toBe(2);
		expect(warns[1]).toContain('attempt 2/4 failed');
		expect(warns[1]).toContain('retrying in 60s');

		// +60s -> attempt 3 fails, schedules retry 3 in 120s
		await vi.advanceTimersByTimeAsync(60_000);
		expect(attempts).toBe(3);
		expect(warns[2]).toContain('attempt 3/4 failed');
		expect(warns[2]).toContain('retrying in 120s');

		// +120s -> attempt 4 fails, logs final error, stops retrying
		await vi.advanceTimersByTimeAsync(120_000);
		expect(attempts).toBe(4);
		expect(errors).toEqual(['[jobs] collect-social failed after 4 attempts: apewisdom 503 #4']);

		// No more retries until next hour
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(attempts).toBe(4);
	});

	it('retries collect-news once after 60s and succeeds on retry', async () => {
		vi.useFakeTimers();
		expect(SINGLE_RETRY_DELAYS_MS).toEqual([60_000]);

		// 14:04:00Z -> next news tick at 14:05:00Z
		const startMs = Date.parse('2026-05-11T14:04:00.000Z');
		vi.setSystemTime(startMs);

		let calls = 0;
		const logs: string[] = [];
		const warns: string[] = [];
		const errors: string[] = [];
		const { runners } = makeRunners({
			latestSocialAt: async () => startMs,
			collectNews: async () => {
				calls++;
				if (calls === 1) throw new Error('gdelt 502');
				return NEWS_OK;
			}
		});

		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: (m) => logs.push(m),
			warn: (m) => warns.push(m),
			error: (m) => errors.push(m),
			runners
		});

		// 14:05:00Z -> attempt 1 fails
		await vi.advanceTimersByTimeAsync(60_000);
		expect(calls).toBe(1);
		expect(warns).toEqual(['[jobs] collect-news attempt 1/2 failed (gdelt 502); retrying in 60s']);

		// 14:06:00Z -> attempt 2 succeeds
		await vi.advanceTimersByTimeAsync(60_000);
		expect(calls).toBe(2);
		expect(errors).toEqual([]);
		expect(logs.some((l) => l.startsWith('[jobs] collect-news ok read=1 kept=50'))).toBe(true);
	});

	it('prevents overlapping runs of the same collector via single-flight lock', async () => {
		vi.useFakeTimers();
		// 14:04:00Z -> news fires at 14:05:00Z and 14:20:00Z
		const startMs = Date.parse('2026-05-11T14:04:00.000Z');
		vi.setSystemTime(startMs);

		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let calls = 0;
		const warns: string[] = [];

		const { runners } = makeRunners({
			latestSocialAt: async () => startMs,
			collectNews: async () => {
				calls++;
				if (calls === 1) await gate;
				return NEWS_OK;
			}
		});

		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			warn: (m) => warns.push(m),
			runners
		});

		// 14:05:00Z -> starts run 1 and hangs
		await vi.advanceTimersByTimeAsync(60_000);
		expect(calls).toBe(1);

		// 14:20:00Z -> skipped because run 1 is still in flight
		await vi.advanceTimersByTimeAsync(15 * 60_000);
		expect(calls).toBe(1);
		expect(warns).toContain('[jobs] collect-news skipped: previous run still in flight');

		// Release run 1 -> 14:35:00Z runs cleanly
		release();
		await vi.advanceTimersByTimeAsync(15 * 60_000);
		expect(calls).toBe(2);
	});

	it('stopJobs cancels all scheduled timers and pending retry timers cleanly', async () => {
		vi.useFakeTimers();
		const startMs = Date.parse('2026-05-11T13:59:00.000Z');
		vi.setSystemTime(startMs);

		let socialCalls = 0;
		let warmCalls = 0;
		const { runners } = makeRunners({
			latestSocialAt: async () => startMs,
			warmOverview: async () => {
				warmCalls++;
			},
			collectSocial: async () => {
				socialCalls++;
				throw new Error('upstream down');
			}
		});

		startJobs({
			allowInTest: true,
			now: () => Date.now(),
			env: { NODE_ENV: 'production' },
			log: () => {},
			warn: () => {},
			error: () => {},
			runners
		});

		// 14:00:00Z -> social attempt 1 fails and arms 30s retry timer; warmer runs once
		await vi.advanceTimersByTimeAsync(60_000);
		expect(socialCalls).toBe(1);
		expect(warmCalls).toBe(1);

		// Stop everything mid-backoff
		stopJobs();

		// Advance 24 hours: neither the 30s retry nor any scheduled tick may fire
		await vi.advanceTimersByTimeAsync(24 * 3_600_000);
		expect(socialCalls).toBe(1);
		expect(warmCalls).toBe(1);
	});
});
