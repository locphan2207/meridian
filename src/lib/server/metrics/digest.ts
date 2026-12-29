/**
 * Daily product metrics digest runner and 08:00 PT in-process scheduler.
 *
 * Flushes buffered metrics, reads the target day plus up to 7 preceding days,
 * formats the multipart digest (`domain/metricsDigest.ts`), sends it over Gmail
 * SMTP (`mail.ts`), and stamps `emailedAt` on `metricsDaily/{YYYY-MM-DD}` for
 * idempotency.
 *
 * ## Startup catch-up and single-flight
 *
 * Unlike the daily scrape, a VM reboot or release across 08:00 PT must not drop
 * yesterday's digest. When `startDigestSchedule()` runs after 08:00 PT, it
 * triggers a background catch-up run; `emailedAt` guarantees a no-op if
 * yesterday was already delivered, and per-date serialization plus a scheduled
 * single-flight guard guarantee catch-up and timer ticks never send duplicates.
 */

import {
	formatDailyMetricsDigest,
	isPastDigestHourPt,
	isValidMetricsDay,
	nextDigestRunAt,
	priorMetricsDays,
	yesterdayMetricsDay,
	type DailyDigestSummary
} from '$lib/domain/metricsDigest';
import { flushMetrics, metricsConfig, metricsDriver, metricsStore } from './index';
import { digestScheduleDecision, isMailConfigured, sendMetricsDigest } from './mail';

export interface RunDailyDigestOptions {
	/** Target PT day (`YYYY-MM-DD`). Defaults to yesterday in `America/Los_Angeles`. */
	date?: string;
	/** Render without sending email or stamping `emailedAt`. Works without SMTP config. */
	dryRun?: boolean;
	/** Re-send even if `emailedAt` is already stamped on the day's document. */
	force?: boolean;
	/** Epoch ms clock override (tests). */
	now?: number;
}

export type DailyDigestSkipReason = 'already_emailed' | 'smtp_not_configured';

export interface DailyDigestResult {
	date: string;
	sent: boolean;
	skipped: boolean;
	reason?: DailyDigestSkipReason;
	dryRun: boolean;
	summary: DailyDigestSummary;
	subject?: string;
	text?: string;
	html?: string;
}

const inFlightByDate = new Map<string, Promise<DailyDigestResult>>();

async function executeDailyDigest(opts: {
	date: string;
	dryRun: boolean;
	force: boolean;
	now: number;
}): Promise<DailyDigestResult> {
	const { date, dryRun, force, now } = opts;

	await flushMetrics(now);

	const priorDates = priorMetricsDays(date, 7);
	const store = metricsStore();
	const docs = await store.getDays([date, ...priorDates]);
	const doc = docs.get(date) ?? null;
	const previousDay = docs.get(priorDates[0]) ?? null;
	const priorSevenDays = priorDates.map((d) => docs.get(d) ?? null);

	const formatted = formatDailyMetricsDigest({
		date,
		doc,
		previousDay,
		priorSevenDays,
		meta: {
			durable: metricsDriver() === 'firestore',
			ownerExcluded: metricsConfig().excludeEmails.length > 0
		}
	});

	if (dryRun) {
		return {
			date,
			sent: false,
			skipped: false,
			dryRun: true,
			summary: formatted.summary,
			subject: formatted.subject,
			text: formatted.text,
			html: formatted.html
		};
	}

	if (doc?.emailedAt && !force) {
		return {
			date,
			sent: false,
			skipped: true,
			reason: 'already_emailed',
			dryRun: false,
			summary: formatted.summary
		};
	}

	if (!isMailConfigured()) {
		return {
			date,
			sent: false,
			skipped: true,
			reason: 'smtp_not_configured',
			dryRun: false,
			summary: formatted.summary
		};
	}

	await sendMetricsDigest({
		subject: formatted.subject,
		text: formatted.text,
		html: formatted.html
	});

	await store.markEmailed(date, new Date(now).toISOString());

	console.info(
		`[meridian] sent daily metrics digest for ${date} ` +
			`(${formatted.summary.visits} visits, ${formatted.summary.uniqueUsers} users)`
	);

	return {
		date,
		sent: true,
		skipped: false,
		dryRun: false,
		summary: formatted.summary
	};
}

/**
 * Runs the daily metrics digest for one PT day (defaulting to yesterday PT).
 *
 * Non-dry-run calls for the same date are serialized in-process so concurrent
 * triggers cannot race between checking `emailedAt` and stamping it.
 */
export async function runDailyDigest(
	opts: RunDailyDigestOptions = {}
): Promise<DailyDigestResult> {
	const now = opts.now ?? Date.now();
	const date = opts.date ?? yesterdayMetricsDay(now);
	if (!isValidMetricsDay(date)) {
		throw new Error(`Invalid metrics day: ${date}`);
	}

	const dryRun = Boolean(opts.dryRun);
	const force = Boolean(opts.force);

	if (dryRun) {
		return executeDailyDigest({ date, dryRun: true, force, now });
	}

	while (inFlightByDate.has(date)) {
		await inFlightByDate.get(date)?.catch(() => {});
	}

	const run = executeDailyDigest({ date, dryRun: false, force, now });
	inFlightByDate.set(date, run);
	try {
		return await run;
	} finally {
		if (inFlightByDate.get(date) === run) {
			inFlightByDate.delete(date);
		}
	}
}

/* ---- In-process 08:00 PT scheduler -------------------------------------- */

export interface DigestScheduleOptions {
	now?: () => number;
	env?: Record<string, string | undefined>;
	log?: (message: string) => void;
	warn?: (message: string) => void;
	/** Test-only override to exercise the scheduler inside Vitest. */
	allowInTest?: boolean;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let scheduled = false;
let announcedDisabled = false;
let scheduledInFlight: Promise<DailyDigestResult | null> | null = null;

function runScheduledDigest(nowMs: number): Promise<DailyDigestResult | null> {
	if (scheduledInFlight) return scheduledInFlight;
	const task = runDailyDigest({ now: nowMs })
		.catch((e) => {
			console.error(
				`[meridian] daily metrics digest failed: ${e instanceof Error ? e.message : String(e)}`
			);
			return null;
		})
		.finally(() => {
			if (scheduledInFlight === task) scheduledInFlight = null;
		});
	scheduledInFlight = task;
	return task;
}

/**
 * Arms the 08:00 `America/Los_Angeles` daily digest timer and performs startup
 * catch-up if it is already at or after 08:00 PT.
 *
 * Skipped under Vitest, idempotent on repeated calls, and gracefully disabled
 * without throwing whenever SMTP credentials are absent.
 */
export function startDigestSchedule(opts: DigestScheduleOptions = {}): void {
	const inTest = Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');
	if (inTest && !opts.allowInTest) return;
	if (scheduled) return;

	const env = opts.env ?? process.env;
	const now = opts.now ?? Date.now;
	const log = opts.log ?? console.info;
	const warn = opts.warn ?? console.warn;

	const decision = digestScheduleDecision(env, warn);
	if (!decision.enabled) {
		if (!announcedDisabled) {
			announcedDisabled = true;
			log(`[meridian] daily metrics digest disabled (${decision.reason})`);
		}
		return;
	}

	scheduled = true;
	log('[meridian] daily metrics digest scheduled for 08:00 PT');

	const currentMs = now();
	if (isPastDigestHourPt(currentMs)) {
		void runScheduledDigest(currentMs);
	}

	const arm = (fromMs: number) => {
		if (!scheduled) return;
		const targetAt = nextDigestRunAt(fromMs);
		const delay = Math.max(1_000, targetAt - now());
		timer = setTimeout(() => {
			timer = undefined;
			if (!scheduled) return;
			const firedAt = Math.max(now(), targetAt);
			void runScheduledDigest(firedAt);
			arm(firedAt);
		}, delay);
		timer.unref?.();
	};

	arm(currentMs);
}

/** Test seam: cancels any armed digest timer and resets scheduler state. */
export function stopDigestSchedule(): void {
	scheduled = false;
	announcedDisabled = false;
	if (timer) {
		clearTimeout(timer);
		timer = undefined;
	}
}
