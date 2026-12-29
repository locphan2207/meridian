/**
 * Standalone fixed-window per-IP rate limiter for `POST /api/metrics/event`.
 *
 * Kept inside `server/metrics/` rather than importing from `server/accounts/`
 * so the metrics subsystem has zero dependency on accounts internals.
 */

export interface MetricsRateLimit {
	limit: number;
	windowMs: number;
}

/** 60 batched beacons per minute per IP — generous for real browsing, tight against scripts. */
export const METRICS_EVENT_RATE_LIMIT: MetricsRateLimit = {
	limit: 60,
	windowMs: 60_000
};

export type RateLimitDecision =
	| { allowed: true }
	| { allowed: false; retryAfterSeconds: number };

interface Window {
	count: number;
	resetAt: number;
}

const windows = new Map<string, Window>();

export function checkMetricsRateLimit(
	ip: string,
	now = Date.now(),
	rule: MetricsRateLimit = METRICS_EVENT_RATE_LIMIT
): RateLimitDecision {
	const key = ip.trim() || 'unknown';
	const existing = windows.get(key);

	if (!existing || existing.resetAt <= now) {
		windows.set(key, { count: 1, resetAt: now + rule.windowMs });
		sweep(now);
		return { allowed: true };
	}

	existing.count += 1;
	if (existing.count > rule.limit) {
		const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
		return { allowed: false, retryAfterSeconds };
	}

	return { allowed: true };
}

function sweep(now: number): void {
	if (windows.size < 512) return;
	for (const [key, win] of windows) {
		if (win.resetAt <= now) windows.delete(key);
	}
}

/** Test seam: clears all rate-limit windows. */
export function resetMetricsRateLimit(): void {
	windows.clear();
}
