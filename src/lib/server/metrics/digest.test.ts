import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pacificInstant } from '$lib/domain/metricsDigest';
import {
	memoryMetricsStore,
	recordActiveUser,
	recordEvent,
	recordVisitor,
	resetMetrics,
	resetMetricsConfig,
	setMetricsStore,
	type MetricsStore
} from './index';
import {
	digestScheduleDecision,
	isMailConfigured,
	mailConfig,
	setMetricsMailer,
	type MetricsMailMessage
} from './mail';
import { runDailyDigest, startDigestSchedule, stopDigestSchedule } from './digest';

const ENV_VARS = [
	'NODE_ENV',
	'METRICS_SMTP_USER',
	'METRICS_SMTP_PASS',
	'METRICS_SMTP_HOST',
	'METRICS_SMTP_PORT',
	'METRICS_EMAIL_TO',
	'METRICS_DIGEST_SCHEDULE',
	'METRICS_EXCLUDE_EMAILS',
	'PLUS_PREVIEW',
	'INGEST_TOKEN'
] as const;

let savedEnv: Record<string, string | undefined>;
let store: MetricsStore;

beforeEach(() => {
	savedEnv = Object.fromEntries(ENV_VARS.map((k) => [k, process.env[k]]));
	for (const k of ENV_VARS) delete process.env[k];
	process.env.INGEST_TOKEN = 'test-digest-secret';
	stopDigestSchedule();
	resetMetrics();
	resetMetricsConfig();
	setMetricsMailer(null);
	store = memoryMetricsStore();
	setMetricsStore(store);
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	stopDigestSchedule();
	for (const [k, v] of Object.entries(savedEnv)) {
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
	}
	resetMetrics();
	resetMetricsConfig();
	setMetricsMailer(null);
	setMetricsStore(null);
});

describe('mailConfig and digestScheduleDecision', () => {
	it('parses defaults and overrides cleanly', () => {
		expect(isMailConfigured({})).toBe(false);
		expect(isMailConfigured({ METRICS_SMTP_USER: 'owner@gmail.com' })).toBe(false);
		expect(isMailConfigured({ METRICS_SMTP_PASS: 'abcd efgh ijkl mnop' })).toBe(false);

		const def = mailConfig({
			METRICS_SMTP_USER: 'owner@gmail.com',
			METRICS_SMTP_PASS: 'secret-app-password'
		});
		expect(def.configured).toBe(true);
		expect(def.host).toBe('smtp.gmail.com');
		expect(def.port).toBe(465);
		expect(def.secure).toBe(true);
		expect(def.to).toBe('owner@gmail.com');

		const custom = mailConfig({
			METRICS_SMTP_USER: 'sender@gmail.com',
			METRICS_SMTP_PASS: 'secret-app-password',
			METRICS_SMTP_HOST: 'smtp.example.com',
			METRICS_SMTP_PORT: '587',
			METRICS_EMAIL_TO: 'alerts@example.com'
		});
		expect(custom.host).toBe('smtp.example.com');
		expect(custom.port).toBe(587);
		expect(custom.secure).toBe(false);
		expect(custom.to).toBe('alerts@example.com');
	});

	it('decides schedule status accurately across dev, test, production, and overrides', () => {
		expect(digestScheduleDecision({ VITEST: 'true', NODE_ENV: 'production' }).enabled).toBe(false);
		expect(digestScheduleDecision({ NODE_ENV: 'development' }).enabled).toBe(false);

		// Production without SMTP creds must stay gracefully disabled
		expect(digestScheduleDecision({ NODE_ENV: 'production' })).toEqual({
			enabled: false,
			reason: 'SMTP not configured'
		});

		// Production with SMTP creds is enabled by default
		expect(
			digestScheduleDecision({
				NODE_ENV: 'production',
				METRICS_SMTP_USER: 'owner@gmail.com',
				METRICS_SMTP_PASS: 'secret-pass'
			})
		).toEqual({ enabled: true, reason: 'production default' });

		// Explicit off disables even in production with SMTP
		expect(
			digestScheduleDecision({
				NODE_ENV: 'production',
				METRICS_SMTP_USER: 'owner@gmail.com',
				METRICS_SMTP_PASS: 'secret-pass',
				METRICS_DIGEST_SCHEDULE: 'off'
			})
		).toEqual({ enabled: false, reason: 'METRICS_DIGEST_SCHEDULE=off' });

		// Explicit on requires SMTP creds
		expect(
			digestScheduleDecision({
				NODE_ENV: 'development',
				METRICS_DIGEST_SCHEDULE: 'on'
			})
		).toEqual({ enabled: false, reason: 'SMTP not configured' });

		expect(
			digestScheduleDecision({
				NODE_ENV: 'development',
				METRICS_SMTP_USER: 'owner@gmail.com',
				METRICS_SMTP_PASS: 'secret-pass',
				METRICS_DIGEST_SCHEDULE: 'on'
			})
		).toEqual({ enabled: true, reason: 'METRICS_DIGEST_SCHEDULE=on' });

		// Unrecognized value warns and falls back to unset
		const warns: string[] = [];
		expect(
			digestScheduleDecision(
				{ NODE_ENV: 'development', METRICS_DIGEST_SCHEDULE: 'maybe' },
				(m) => warns.push(m)
			)
		).toEqual({ enabled: false, reason: 'non-production environment' });
		expect(warns).toHaveLength(1);
	});
});

describe('runDailyDigest', () => {
	it('flushes buffered metrics and renders dryRun even when SMTP is unconfigured', async () => {
		const dayMs = pacificInstant('2026-05-09', 14 * 60);
		recordEvent('visit', { now: dayMs });
		recordEvent('view.terminal', { symbol: 'NVDA', now: dayMs });
		recordVisitor('203.0.113.10', 'TestBrowser/1.0', dayMs);
		recordActiveUser('uid-1', dayMs);

		const sent: MetricsMailMessage[] = [];
		setMetricsMailer(async (msg) => {
			sent.push(msg);
		});

		// Run on 2026-05-10 at 08:00 PT -> defaults to yesterday (2026-05-09)
		const runNow = pacificInstant('2026-05-10', 8 * 60);
		const result = await runDailyDigest({ dryRun: true, now: runNow });

		expect(result.date).toBe('2026-05-09');
		expect(result.dryRun).toBe(true);
		expect(result.sent).toBe(false);
		expect(result.skipped).toBe(false);
		expect(result.summary.visits).toBe(1);
		expect(result.summary.uniqueVisitors).toBe(1);
		expect(result.summary.uniqueUsers).toBe(1);
		expect(result.summary.topTickers).toEqual([{ symbol: 'NVDA', count: 1 }]);
		expect(result.subject).toBe('Meridian Daily Metrics · 2026-05-09 · 1 visits · 1 users');
		expect(result.text).toContain('NVDA');
		expect(result.html).toContain('NVDA');

		// Did not call mailer or stamp emailedAt
		expect(sent).toHaveLength(0);
		const stored = await store.getDay('2026-05-09');
		expect(stored?.emailedAt).toBeUndefined();
	});

	it('gracefully skips without throwing when SMTP is not configured on a live run', async () => {
		const result = await runDailyDigest({ date: '2026-05-09' });

		expect(result.sent).toBe(false);
		expect(result.skipped).toBe(true);
		expect(result.reason).toBe('smtp_not_configured');
		expect(result.dryRun).toBe(false);
		expect((await store.getDay('2026-05-09'))?.emailedAt).toBeUndefined();
	});

	it('sends email, stamps emailedAt, skips duplicates, and honors force', async () => {
		process.env.METRICS_SMTP_USER = 'owner-secret@gmail.com';
		process.env.METRICS_SMTP_PASS = 'super-secret-app-pass';
		process.env.METRICS_EMAIL_TO = 'dest-secret@gmail.com';

		const dayMs = pacificInstant('2026-05-09', 10 * 60);
		recordEvent('visit', { now: dayMs });
		recordEvent('visit', { now: dayMs });
		recordActiveUser('uid-1', dayMs);

		const sent: MetricsMailMessage[] = [];
		setMetricsMailer(async (msg) => {
			sent.push(msg);
		});

		const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
		const runNow = pacificInstant('2026-05-10', 8 * 60);

		const first = await runDailyDigest({ date: '2026-05-09', now: runNow });
		expect(first.sent).toBe(true);
		expect(first.skipped).toBe(false);
		expect(sent).toHaveLength(1);
		expect(sent[0].subject).toBe('Meridian Daily Metrics · 2026-05-09 · 2 visits · 1 users');

		const stored = await store.getDay('2026-05-09');
		expect(stored?.emailedAt).toBe(new Date(runNow).toISOString());

		// Verify logs never contain credentials or email addresses
		const logged = infoSpy.mock.calls.map((c) => c.join(' ')).join('\n');
		expect(logged).toContain('sent daily metrics digest for 2026-05-09 (2 visits, 1 users)');
		expect(logged).not.toContain('owner-secret@gmail.com');
		expect(logged).not.toContain('dest-secret@gmail.com');
		expect(logged).not.toContain('super-secret-app-pass');

		// Second call is idempotent -> skipped
		const second = await runDailyDigest({ date: '2026-05-09', now: runNow + 60_000 });
		expect(second.sent).toBe(false);
		expect(second.skipped).toBe(true);
		expect(second.reason).toBe('already_emailed');
		expect(sent).toHaveLength(1);

		// Force resends
		const forced = await runDailyDigest({ date: '2026-05-09', force: true, now: runNow + 120_000 });
		expect(forced.sent).toBe(true);
		expect(forced.skipped).toBe(false);
		expect(sent).toHaveLength(2);
	});

	it('does not stamp emailedAt when SMTP send fails', async () => {
		process.env.METRICS_SMTP_USER = 'owner@gmail.com';
		process.env.METRICS_SMTP_PASS = 'app-pass';
		setMetricsMailer(async () => {
			throw new Error('SMTP connection refused');
		});

		await expect(runDailyDigest({ date: '2026-05-09' })).rejects.toThrow('SMTP connection refused');
		expect((await store.getDay('2026-05-09'))?.emailedAt).toBeUndefined();
	});

	it('serializes concurrent non-dry-run sends for the same date so only one email goes out', async () => {
		process.env.METRICS_SMTP_USER = 'owner@gmail.com';
		process.env.METRICS_SMTP_PASS = 'app-pass';

		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let sendCount = 0;
		setMetricsMailer(async () => {
			sendCount++;
			await gate;
		});

		const p1 = runDailyDigest({ date: '2026-05-09' });
		const p2 = runDailyDigest({ date: '2026-05-09' });
		release();

		const [r1, r2] = await Promise.all([p1, p2]);
		expect(sendCount).toBe(1);
		expect([r1.sent, r2.sent].sort()).toEqual([false, true]);
		expect([r1.reason, r2.reason]).toContain('already_emailed');
	});
});

describe('startDigestSchedule', () => {
	it('does nothing under Vitest by default', () => {
		const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
		startDigestSchedule();
		expect(infoSpy).not.toHaveBeenCalled();
	});

	it('logs disabled status cleanly when SMTP is unconfigured in production', () => {
		const logs: string[] = [];
		startDigestSchedule({
			allowInTest: true,
			env: { NODE_ENV: 'production' },
			log: (m) => logs.push(m)
		});
		expect(logs).toEqual(['[meridian] daily metrics digest disabled (SMTP not configured)']);
	});

	it('performs startup catch-up when started at or after 08:00 PT and skips if already emailed', async () => {
		vi.useFakeTimers();
		process.env.METRICS_SMTP_USER = 'owner@gmail.com';
		process.env.METRICS_SMTP_PASS = 'app-pass';

		const sent: MetricsMailMessage[] = [];
		setMetricsMailer(async (msg) => {
			sent.push(msg);
		});

		// Start at 09:30 PDT on 2026-05-10 -> should catch up 2026-05-09 immediately
		const startMs = pacificInstant('2026-05-10', 9 * 60 + 30);
		vi.setSystemTime(startMs);

		const logs: string[] = [];
		startDigestSchedule({
			allowInTest: true,
			now: () => Date.now(),
			env: {
				NODE_ENV: 'production',
				METRICS_SMTP_USER: 'owner@gmail.com',
				METRICS_SMTP_PASS: 'app-pass'
			},
			log: (m) => logs.push(m)
		});

		await vi.advanceTimersByTimeAsync(0);
		expect(logs).toContain('[meridian] daily metrics digest scheduled for 08:00 PT');
		expect(sent).toHaveLength(1);
		expect(sent[0].subject).toContain('2026-05-09');

		// Restarting later the same day must NOT re-send because emailedAt is stamped
		stopDigestSchedule();
		vi.setSystemTime(pacificInstant('2026-05-10', 11 * 60));
		startDigestSchedule({
			allowInTest: true,
			now: () => Date.now(),
			env: {
				NODE_ENV: 'production',
				METRICS_SMTP_USER: 'owner@gmail.com',
				METRICS_SMTP_PASS: 'app-pass'
			},
			log: () => {}
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(sent).toHaveLength(1);
	});

	it('waits until 08:00 PT when started earlier in the morning, then fires and re-arms', async () => {
		vi.useFakeTimers();
		process.env.METRICS_SMTP_USER = 'owner@gmail.com';
		process.env.METRICS_SMTP_PASS = 'app-pass';

		const sent: MetricsMailMessage[] = [];
		setMetricsMailer(async (msg) => {
			sent.push(msg);
		});

		// Start at 07:55 PDT on 2026-05-10 (5 minutes before 08:00 PT)
		const startMs = pacificInstant('2026-05-10', 7 * 60 + 55);
		vi.setSystemTime(startMs);

		startDigestSchedule({
			allowInTest: true,
			now: () => Date.now(),
			env: {
				NODE_ENV: 'production',
				METRICS_SMTP_USER: 'owner@gmail.com',
				METRICS_SMTP_PASS: 'app-pass'
			},
			log: () => {}
		});

		await vi.advanceTimersByTimeAsync(0);
		expect(sent).toHaveLength(0);

		// Advance 5 minutes to 08:00 PDT -> sends 2026-05-09 digest
		await vi.advanceTimersByTimeAsync(5 * 60_000);
		expect(sent).toHaveLength(1);
		expect(sent[0].subject).toContain('2026-05-09');

		// Advance 24 hours to 2026-05-11 08:00 PDT -> sends 2026-05-10 digest
		await vi.advanceTimersByTimeAsync(24 * 3_600_000);
		expect(sent).toHaveLength(2);
		expect(sent[1].subject).toContain('2026-05-10');
	});
});
