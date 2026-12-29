import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pacificInstant } from '$lib/domain/metricsDigest';
import { resetHistoryConfig } from '$lib/server/history/config';
import {
	memoryMetricsStore,
	recordActiveUser,
	recordEvent,
	recordVisitor,
	resetMetrics,
	resetMetricsConfig,
	setMetricsStore,
	type MetricsStore
} from '$lib/server/metrics';
import { setMetricsMailer, type MetricsMailMessage } from '$lib/server/metrics/mail';
import { POST } from './+server';

const ENV_VARS = [
	'NODE_ENV',
	'INGEST_TOKEN',
	'METRICS_SMTP_USER',
	'METRICS_SMTP_PASS',
	'METRICS_EMAIL_TO',
	'METRICS_EXCLUDE_EMAILS',
	'PLUS_PREVIEW'
] as const;

let savedEnv: Record<string, string | undefined>;
let store: MetricsStore;

beforeEach(() => {
	savedEnv = Object.fromEntries(ENV_VARS.map((k) => [k, process.env[k]]));
	for (const k of ENV_VARS) delete process.env[k];
	process.env.INGEST_TOKEN = 'test-ingest-secret';
	resetHistoryConfig();
	resetMetrics();
	resetMetricsConfig();
	setMetricsMailer(null);
	store = memoryMetricsStore();
	setMetricsStore(store);
});

afterEach(() => {
	vi.restoreAllMocks();
	for (const [k, v] of Object.entries(savedEnv)) {
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
	}
	resetHistoryConfig();
	resetMetrics();
	resetMetricsConfig();
	setMetricsMailer(null);
	setMetricsStore(null);
});

async function callPost(opts: { query?: string; token?: string | null } = {}): Promise<Response> {
	const qs = opts.query ? `?${opts.query}` : '';
	const url = new URL(`https://meridianstock.app/api/ingest/metrics-digest${qs}`);
	const headers: Record<string, string> = {};
	if (opts.token !== null) {
		headers['x-ingest-token'] = opts.token ?? 'test-ingest-secret';
	}
	const request = new Request(url, { method: 'POST', headers });
	const event = { request, url } as unknown as Parameters<typeof POST>[0];
	return POST(event);
}

describe('POST /api/ingest/metrics-digest', () => {
	it('returns 401 no-store when token is missing, wrong, or unset in production', async () => {
		const missing = await callPost({ token: null });
		expect(missing.status).toBe(401);
		expect(missing.headers.get('cache-control')).toBe('no-store');

		const wrong = await callPost({ token: 'wrong-token' });
		expect(wrong.status).toBe(401);
		expect(wrong.headers.get('cache-control')).toBe('no-store');

		delete process.env.INGEST_TOKEN;
		process.env.NODE_ENV = 'production';
		resetHistoryConfig();

		const prodUnset = await callPost({ token: null });
		expect(prodUnset.status).toBe(401);
		expect(prodUnset.headers.get('cache-control')).toBe('no-store');
	});

	it('rejects malformed or impossible dates with 404 no-store', async () => {
		for (const bad of ['not-a-date', '2026-02-30', '2026-13-01', '2025-02-29', '']) {
			const res = await callPost({ query: `date=${encodeURIComponent(bad)}` });
			expect(res.status, `expected 404 for date=${bad}`).toBe(404);
			expect(res.headers.get('cache-control')).toBe('no-store');
		}
	});

	it('supports dryRun=1 even when SMTP credentials are unset', async () => {
		const dayMs = pacificInstant('2026-05-10', 12 * 60);
		recordEvent('visit', { now: dayMs });
		recordEvent('view.terminal', { symbol: 'AAPL', now: dayMs });
		recordVisitor('198.51.100.1', 'Agent/1.0', dayMs);
		recordActiveUser('user-7', dayMs);

		const res = await callPost({ query: 'date=2026-05-10&dryRun=1' });
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe('no-store');

		const body = await res.json();
		expect(body.date).toBe('2026-05-10');
		expect(body.dryRun).toBe(true);
		expect(body.sent).toBe(false);
		expect(body.skipped).toBe(false);
		expect(body.summary.visits).toBe(1);
		expect(body.summary.uniqueVisitors).toBe(1);
		expect(body.summary.uniqueUsers).toBe(1);
		expect(body.summary.topTickers).toEqual([{ symbol: 'AAPL', count: 1 }]);
		expect(body.subject).toBe('Meridian Daily Metrics · 2026-05-10 · 1 visits · 1 users');
		expect(body.text).toContain('AAPL');
		expect(body.html).toContain('AAPL');
	});

	it('sends live digest, enforces idempotency, and supports force=true', async () => {
		process.env.METRICS_SMTP_USER = 'owner@gmail.com';
		process.env.METRICS_SMTP_PASS = 'app-pass';

		const sent: MetricsMailMessage[] = [];
		setMetricsMailer(async (msg) => {
			sent.push(msg);
		});

		const first = await callPost({ query: 'date=2026-05-10' });
		expect(first.status).toBe(200);
		expect(first.headers.get('cache-control')).toBe('no-store');
		const firstBody = await first.json();
		expect(firstBody.sent).toBe(true);
		expect(firstBody.skipped).toBe(false);
		expect(firstBody.html).toBeUndefined();
		expect(sent).toHaveLength(1);

		const second = await callPost({ query: 'date=2026-05-10' });
		expect(second.status).toBe(200);
		const secondBody = await second.json();
		expect(secondBody.sent).toBe(false);
		expect(secondBody.skipped).toBe(true);
		expect(secondBody.reason).toBe('already_emailed');
		expect(sent).toHaveLength(1);

		const forced = await callPost({ query: 'date=2026-05-10&force=true' });
		expect(forced.status).toBe(200);
		const forcedBody = await forced.json();
		expect(forcedBody.sent).toBe(true);
		expect(sent).toHaveLength(2);
	});

	it('returns 502 no-store when SMTP delivery fails', async () => {
		process.env.METRICS_SMTP_USER = 'owner@gmail.com';
		process.env.METRICS_SMTP_PASS = 'app-pass';

		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		setMetricsMailer(async () => {
			throw new Error('535 Authentication failed');
		});

		const res = await callPost({ query: 'date=2026-05-10' });
		expect(res.status).toBe(502);
		expect(res.headers.get('cache-control')).toBe('no-store');
		const body = await res.json();
		expect(body.error).toContain('535 Authentication failed');
		expect(errSpy).toHaveBeenCalled();
	});
});
