/**
 * Daily product metrics digest — pure Pacific Time scheduling, delta math, and
 * multipart (plain-text + HTML) email formatter.
 *
 * Zero Svelte or Node imports so every date rollover, DST transition, delta
 * edge case, and rendered report section is unit-tested directly under Vitest.
 *
 * ## Absent means absent
 *
 * Day-over-day (`vs yesterday`) and 7-day average (`vs 7d avg`) deltas require
 * a real prior observation with a positive baseline. When history is missing
 * (such as the first week after launch) or the prior baseline is zero, the
 * percentage delta is undefined and renders as an em dash (`—`) — never `0%`,
 * `NaN`, or `Infinity`.
 */

import {
	emptyDailyMetrics,
	isMetricsDay,
	metricsDayFor,
	topSymbols,
	type DailyMetricsDoc,
	type MetricEvent,
	type SymbolCount
} from '$lib/domain/metrics';

/* ---- Pacific Time scheduling & calendar helpers ------------------------- */

/** Daily digest delivery time in Pacific Time (`08:00 America/Los_Angeles`). */
export const DIGEST_HOUR_PT = 8;
export const DIGEST_MINUTES_PT = DIGEST_HOUR_PT * 60;

const PACIFIC_CLOCK = new Intl.DateTimeFormat('en-US', {
	timeZone: 'America/Los_Angeles',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

const INT_FORMATTER = new Intl.NumberFormat('en-US');

const pad2 = (n: number): string => String(n).padStart(2, '0');

export interface PacificWallTime {
	/** `YYYY-MM-DD` in `America/Los_Angeles`. */
	date: string;
	/** Minutes elapsed since local midnight (`0..1439`). */
	minutes: number;
}

/** Reads an epoch ms instant onto the `America/Los_Angeles` wall clock. */
export function pacificOf(nowMs: number): PacificWallTime {
	const parts: Record<string, number> = {};
	for (const part of PACIFIC_CLOCK.formatToParts(new Date(nowMs))) {
		if (part.type !== 'literal') parts[part.type] = Number(part.value);
	}
	return {
		date: `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`,
		minutes: (parts.hour % 24) * 60 + parts.minute
	};
}

/**
 * Validates that `value` is a real Gregorian calendar `YYYY-MM-DD` date
 * (rejecting malformed strings and impossible dates such as `2026-02-30`).
 */
export function isValidMetricsDay(value: unknown): value is string {
	if (!isMetricsDay(value)) return false;
	const [y, m, d] = value.split('-').map(Number);
	const probe = new Date(Date.UTC(y, m - 1, d));
	return (
		probe.getUTCFullYear() === y &&
		probe.getUTCMonth() === m - 1 &&
		probe.getUTCDate() === d
	);
}

function shiftCalendarDay(date: string, deltaDays: number): string {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

/**
 * Resolves a Pacific Time calendar date and local minutes-after-midnight to
 * its UTC epoch ms instant.
 *
 * Pacific Time is UTC-7 during PDT and UTC-8 during PST; 08:00 PT never lands
 * inside the 02:00 DST skip/repeat window, so probing both offsets finds the
 * exact instant across spring-forward and fall-back days.
 */
export function pacificInstant(date: string, minutes: number): number {
	const [y, m, d] = date.split('-').map(Number);
	const wall = Date.UTC(y, m - 1, d, 0, minutes);
	for (const offsetHours of [7, 8]) {
		const candidate = wall + offsetHours * 3_600_000;
		const roundTrip = pacificOf(candidate);
		if (roundTrip.date === date && roundTrip.minutes === minutes) return candidate;
	}
	return wall + 8 * 3_600_000;
}

/** Returns yesterday's `YYYY-MM-DD` date in `America/Los_Angeles`. */
export function yesterdayMetricsDay(nowMs: number): string {
	return shiftCalendarDay(metricsDayFor(nowMs), -1);
}

/**
 * Returns the `count` preceding `YYYY-MM-DD` dates before `date`, newest first
 * (`[0]` is `date - 1`).
 */
export function priorMetricsDays(date: string, count: number): string[] {
	const n = Math.max(0, Math.floor(count));
	const dates: string[] = [];
	for (let i = 1; i <= n; i++) {
		dates.push(shiftCalendarDay(date, -i));
	}
	return dates;
}

/**
 * Computes epoch ms of the next `08:00 America/Los_Angeles` strictly `> nowMs`.
 *
 * Follows Pacific wall time across spring-forward (23-hour day) and fall-back
 * (25-hour day) transitions.
 */
export function nextDigestRunAt(nowMs: number): number {
	const today = metricsDayFor(nowMs);
	const todayAt = pacificInstant(today, DIGEST_MINUTES_PT);
	if (todayAt > nowMs) return todayAt;
	return pacificInstant(shiftCalendarDay(today, 1), DIGEST_MINUTES_PT);
}

/** Whether `nowMs` is at or after `08:00` on the current `America/Los_Angeles` day. */
export function isPastDigestHourPt(nowMs: number): boolean {
	return pacificOf(nowMs).minutes >= DIGEST_MINUTES_PT;
}

/* ---- Digest types & delta math ------------------------------------------ */

export interface DailyMetricsDigestMeta {
	durable: boolean;
	ownerExcluded: boolean;
}

export interface DailyMetricsDigestInput {
	date: string;
	doc: DailyMetricsDoc | null;
	previousDay?: DailyMetricsDoc | null;
	priorSevenDays?: ReadonlyArray<DailyMetricsDoc | null>;
	meta: DailyMetricsDigestMeta;
}

export type DeltaDirection = 'up' | 'down' | 'flat';

export interface MetricDelta {
	baseline: number;
	diff: number;
	pct: number;
	direction: DeltaDirection;
	/** Clean formatted string (`+12% (+4)`, `-5% (-2)`, `0%`, or `+12% (avg 8.5)`). */
	label: string;
}

export interface HeadlineKpi {
	key: 'visits' | 'uniqueVisitors' | 'uniqueUsers' | 'signups' | 'logins';
	label: string;
	value: number;
	vsYesterday?: MetricDelta;
	vs7dAvg?: MetricDelta;
}

export interface DailyDigestSummary {
	date: string;
	visits: number;
	uniqueVisitors: number;
	uniqueUsers: number;
	signups: number;
	logins: number;
	topTickers: SymbolCount[];
	priorDaysCount: number;
	durable: boolean;
	ownerExcluded: boolean;
}

export interface FormattedDailyMetricsDigest {
	subject: string;
	text: string;
	html: string;
	summary: DailyDigestSummary;
}

const EM_DASH = '—';

function formatCount(n: number): string {
	return INT_FORMATTER.format(Math.max(0, Math.floor(n)));
}

function formatAvg(n: number): string {
	const rounded = Math.round(n * 10) / 10;
	if (Number.isInteger(rounded)) return INT_FORMATTER.format(rounded);
	return rounded.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function countOf(doc: DailyMetricsDoc, event: MetricEvent): number {
	const raw = doc.counts[event];
	return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

function computeDelta(
	current: number,
	baseline: number | undefined,
	mode: 'dod' | 'avg'
): MetricDelta | undefined {
	if (baseline === undefined || !Number.isFinite(baseline) || baseline <= 0) {
		return undefined;
	}
	const diff = current - baseline;
	const pct = (diff / baseline) * 100;
	const roundedPct = Math.round(pct);
	const sign = roundedPct > 0 ? '+' : '';
	const pctText = roundedPct === 0 ? '0%' : `${sign}${roundedPct}%`;
	const direction: DeltaDirection = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';

	let label: string;
	if (mode === 'dod') {
		const roundedDiff = Math.round(diff);
		if (roundedDiff === 0) {
			label = pctText;
		} else {
			const diffSign = roundedDiff > 0 ? '+' : '-';
			label = `${pctText} (${diffSign}${INT_FORMATTER.format(Math.abs(roundedDiff))})`;
		}
	} else {
		label = `${pctText} (avg ${formatAvg(baseline)})`;
	}

	return { baseline, diff, pct, direction, label };
}

/* ---- Report section definitions ----------------------------------------- */

interface MetricRow {
	label: string;
	value: number;
}

interface FeatureGroup {
	name: string;
	items: MetricRow[];
}

function escapeHtml(raw: string): string {
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function extractKpi(doc: DailyMetricsDoc, key: HeadlineKpi['key']): number {
	switch (key) {
		case 'visits':
			return countOf(doc, 'visit');
		case 'uniqueVisitors':
			return Math.max(0, Math.floor(doc.uniqueVisitors || 0));
		case 'uniqueUsers':
			return Math.max(0, Math.floor(doc.uniqueUsers || 0));
		case 'signups':
			return countOf(doc, 'auth.signup');
		case 'logins':
			return countOf(doc, 'auth.signin');
	}
}

const HEADLINE_SPECS: ReadonlyArray<{ key: HeadlineKpi['key']; label: string }> = [
	{ key: 'visits', label: 'Visits' },
	{ key: 'uniqueVisitors', label: 'Unique Visitors' },
	{ key: 'uniqueUsers', label: 'Signed-in Active Users (DAU)' },
	{ key: 'signups', label: 'Sign-ups' },
	{ key: 'logins', label: 'Logins' }
];

function buildSections(doc: DailyMetricsDoc) {
	const c = (event: MetricEvent) => countOf(doc, event);

	const topLevelViews: MetricRow[] = [
		{ label: 'Terminal', value: c('view.terminal') },
		{ label: 'Map', value: c('view.map') },
		{ label: 'Screener', value: c('view.screener') },
		{ label: 'Macro', value: c('view.macro') },
		{ label: 'Congress', value: c('view.congress') },
		{ label: 'Congress Member Pages', value: c('view.congress_member') },
		{ label: 'Account', value: c('view.account') },
		{ label: 'Plus', value: c('view.plus') }
	];

	const terminalTabs: MetricRow[] = [
		{ label: 'Overview', value: c('tab.overview') },
		{ label: 'Signals', value: c('tab.signals') },
		{ label: 'News', value: c('tab.news') },
		{ label: 'Earnings', value: c('tab.earnings') },
		{ label: 'Ownership', value: c('tab.ownership') },
		{ label: 'Option Chain', value: c('tab.chain') },
		{ label: 'Notes', value: c('tab.notes') }
	];

	const terminalInteractions: MetricRow[] = [
		{ label: 'Earnings · Bars', value: c('earnings.view_bars') },
		{ label: 'Earnings · Table', value: c('earnings.view_table') },
		{ label: 'Ownership · Insider', value: c('ownership.view_insider') },
		{ label: 'Ownership · Institutional', value: c('ownership.view_institutional') },
		{ label: 'Ownership · Open-market only', value: c('ownership.open_market_only') },
		{ label: 'Option Chain · Expiry changes', value: c('chain.expiry_change') }
	];

	const chartRanges: MetricRow[] = [
		{ label: '1D', value: c('chart.range_1D') },
		{ label: '5D', value: c('chart.range_5D') },
		{ label: '1M', value: c('chart.range_1M') },
		{ label: '3M', value: c('chart.range_3M') },
		{ label: '6M', value: c('chart.range_6M') },
		{ label: 'YTD', value: c('chart.range_YTD') },
		{ label: '1Y', value: c('chart.range_1Y') },
		{ label: '5Y', value: c('chart.range_5Y') },
		{ label: 'Overlay toggles', value: c('chart.overlay_toggle') }
	];

	const featureGroups: FeatureGroup[] = [
		{
			name: 'Search',
			items: [
				{ label: 'Open', value: c('search.open') },
				{ label: 'Query', value: c('search.query') },
				{ label: 'Symbol select', value: c('search.select_symbol') },
				{ label: 'News select', value: c('search.select_news') },
				{ label: 'Note select', value: c('search.select_note') }
			]
		},
		{
			name: 'Notes',
			items: [
				{ label: 'Open', value: c('notes.open') },
				{ label: 'Create', value: c('notes.create') },
				{ label: 'Edit', value: c('notes.edit') },
				{ label: 'Delete', value: c('notes.delete') }
			]
		},
		{
			name: 'Watchlist',
			items: [
				{ label: 'Add', value: c('watchlist.add') },
				{ label: 'Remove', value: c('watchlist.remove') },
				{ label: 'List create', value: c('watchlist.list_create') },
				{ label: 'List delete', value: c('watchlist.list_delete') },
				{ label: 'List switch', value: c('watchlist.list_switch') }
			]
		},
		{
			name: 'Screener',
			items: [
				{ label: 'Filter', value: c('screener.filter') },
				{ label: 'Sort', value: c('screener.sort') },
				{ label: 'Preview', value: c('screener.preview_open') }
			]
		},
		{
			name: 'Map',
			items: [
				{ label: 'Replay', value: c('map.replay_play') },
				{ label: 'Tile click', value: c('map.tile_click') }
			]
		},
		{
			name: 'Congress',
			items: [
				{ label: 'Window', value: c('congress.window_change') },
				{ label: 'Filter', value: c('congress.filter') }
			]
		},
		{
			name: 'Share',
			items: [
				{ label: 'Open', value: c('share.open') },
				{ label: 'Copy image', value: c('share.copy_image') },
				{ label: 'Download', value: c('share.download') },
				{ label: 'Copy link', value: c('share.copy_link') }
			]
		},
		{
			name: 'Theme & Plus',
			items: [
				{ label: 'Theme toggle', value: c('theme.toggle') },
				{ label: 'Plus showcase', value: c('plus.showcase_view') },
				{ label: 'Checkout starts', value: c('billing.checkout_started') }
			]
		}
	];

	const authFunnel: MetricRow[] = [
		{ label: 'Sign-ups', value: c('auth.signup') },
		{ label: 'Logins', value: c('auth.signin') },
		{ label: 'Sign-outs', value: c('auth.signout') },
		{ label: 'Password resets', value: c('auth.password_reset') },
		{ label: 'Account deletions', value: c('auth.account_deleted') }
	];

	return {
		topLevelViews,
		terminalTabs,
		terminalInteractions,
		chartRanges,
		featureGroups,
		authFunnel
	};
}

/* ---- Plain-text renderer ------------------------------------------------ */

function renderPlainText(params: {
	date: string;
	kpis: HeadlineKpi[];
	topTickers: SymbolCount[];
	sections: ReturnType<typeof buildSections>;
	meta: DailyMetricsDigestMeta;
	priorDaysCount: number;
}): string {
	const { date, kpis, topTickers, sections, meta, priorDaysCount } = params;
	const lines: string[] = [];

	lines.push(`MERIDIAN DAILY METRICS — ${date}`);
	lines.push('========================================');
	lines.push('');

	lines.push('HEADLINE KPIS');
	for (const kpi of kpis) {
		const dod = kpi.vsYesterday?.label ?? EM_DASH;
		const avg = kpi.vs7dAvg?.label ?? EM_DASH;
		lines.push(
			`  ${kpi.label}: ${formatCount(kpi.value)}  |  vs yesterday: ${dod}  |  vs 7d avg: ${avg}`
		);
	}
	lines.push('');

	lines.push('TOP 10 VIEWED TICKERS');
	if (topTickers.length === 0) {
		lines.push('  No ticker views recorded');
	} else {
		topTickers.forEach((item, idx) => {
			lines.push(`  ${idx + 1}. ${item.symbol} — ${formatCount(item.count)}`);
		});
	}
	lines.push('');

	lines.push('TOP-LEVEL VIEWS');
	for (const row of sections.topLevelViews) {
		lines.push(`  ${row.label}: ${formatCount(row.value)}`);
	}
	lines.push('');

	lines.push('TERMINAL SUB-TABS & CHART');
	lines.push('  Sub-tabs:');
	for (const row of sections.terminalTabs) {
		lines.push(`    ${row.label}: ${formatCount(row.value)}`);
	}
	lines.push('  Sub-tab views:');
	for (const row of sections.terminalInteractions) {
		lines.push(`    ${row.label}: ${formatCount(row.value)}`);
	}
	lines.push(
		`  Chart ranges & overlays: ${sections.chartRanges
			.map((r) => `${r.label} ${formatCount(r.value)}`)
			.join(' · ')}`
	);
	lines.push('');

	lines.push('CORE FEATURE ACTIVITY');
	for (const group of sections.featureGroups) {
		const summary = group.items.map((item) => `${item.label} ${formatCount(item.value)}`).join(' · ');
		lines.push(`  ${group.name}: ${summary}`);
	}
	lines.push('');

	lines.push('AUTH & ACCOUNT FUNNEL');
	for (const row of sections.authFunnel) {
		lines.push(`  ${row.label}: ${formatCount(row.value)}`);
	}
	lines.push('');

	lines.push('----------------------------------------');
	lines.push(`Window: ${date} 00:00–23:59 America/Los_Angeles`);
	lines.push(
		`Owner/internal exclusion: ${meta.ownerExcluded ? 'excluded' : 'not configured'}`
	);
	lines.push(`Store: ${meta.durable ? 'firestore' : 'memory'}`);
	if (priorDaysCount > 0 && priorDaysCount < 7) {
		lines.push(`7d baseline note: averaged over ${priorDaysCount} available prior day${priorDaysCount === 1 ? '' : 's'}`);
	}

	return lines.join('\n');
}

/* ---- Email-safe HTML renderer ------------------------------------------- */

function deltaColor(delta: MetricDelta | undefined): string {
	if (!delta || delta.direction === 'flat') return '#666660';
	return delta.direction === 'up' ? '#15803d' : '#b91c1c';
}

function renderKeyValueRowsHtml(rows: ReadonlyArray<MetricRow>): string {
	return rows
		.map(
			(row) => `<tr>
				<td style="padding:7px 0;border-bottom:1px solid #ecece6;color:#2c2c28;font-size:13px;">${escapeHtml(row.label)}</td>
				<td style="padding:7px 0;border-bottom:1px solid #ecece6;color:#151513;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;text-align:right;font-weight:600;">${escapeHtml(formatCount(row.value))}</td>
			</tr>`
		)
		.join('');
}

function renderHtml(params: {
	date: string;
	kpis: HeadlineKpi[];
	topTickers: SymbolCount[];
	sections: ReturnType<typeof buildSections>;
	meta: DailyMetricsDigestMeta;
	priorDaysCount: number;
}): string {
	const { date, kpis, topTickers, sections, meta, priorDaysCount } = params;

	const kpiRowsHtml = kpis
		.map((kpi) => {
			const dodText = kpi.vsYesterday?.label ?? EM_DASH;
			const avgText = kpi.vs7dAvg?.label ?? EM_DASH;
			return `<tr>
				<td style="padding:9px 8px 9px 0;border-bottom:1px solid #ecece6;color:#2c2c28;font-size:13px;">${escapeHtml(kpi.label)}</td>
				<td style="padding:9px 8px;border-bottom:1px solid #ecece6;color:#151513;font-size:14px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;text-align:right;font-weight:700;">${escapeHtml(formatCount(kpi.value))}</td>
				<td style="padding:9px 8px;border-bottom:1px solid #ecece6;color:${deltaColor(kpi.vsYesterday)};font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;text-align:right;white-space:nowrap;">${escapeHtml(dodText)}</td>
				<td style="padding:9px 0 9px 8px;border-bottom:1px solid #ecece6;color:${deltaColor(kpi.vs7dAvg)};font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;text-align:right;white-space:nowrap;">${escapeHtml(avgText)}</td>
			</tr>`;
		})
		.join('');

	const tickersHtml =
		topTickers.length === 0
			? `<p style="margin:0;padding:10px 0;color:#666660;font-size:13px;font-style:italic;">No ticker views recorded</p>`
			: `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
				<thead>
					<tr>
						<th align="left" style="padding:6px 0;border-bottom:1px solid #d6d6ce;color:#666660;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;width:40px;">#</th>
						<th align="left" style="padding:6px 0;border-bottom:1px solid #d6d6ce;color:#666660;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">Ticker</th>
						<th align="right" style="padding:6px 0;border-bottom:1px solid #d6d6ce;color:#666660;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">Terminal Views</th>
					</tr>
				</thead>
				<tbody>
					${topTickers
						.map(
							(item, idx) => `<tr>
								<td style="padding:7px 0;border-bottom:1px solid #ecece6;color:#666660;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">${idx + 1}</td>
								<td style="padding:7px 0;border-bottom:1px solid #ecece6;color:#151513;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-weight:700;">${escapeHtml(item.symbol)}</td>
								<td style="padding:7px 0;border-bottom:1px solid #ecece6;color:#151513;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;text-align:right;font-weight:600;">${escapeHtml(formatCount(item.count))}</td>
							</tr>`
						)
						.join('')}
				</tbody>
			</table>`;

	const chartChipsHtml = sections.chartRanges
		.map(
			(row) =>
				`<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 8px;background:#f4f4ef;border:1px solid #e2e2da;border-radius:4px;font-size:12px;color:#2c2c28;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">${escapeHtml(row.label)}: <strong>${escapeHtml(formatCount(row.value))}</strong></span>`
		)
		.join('');

	const featureRowsHtml = sections.featureGroups
		.map(
			(group) => `<tr>
				<td style="padding:8px 12px 8px 0;border-bottom:1px solid #ecece6;color:#151513;font-size:13px;font-weight:600;vertical-align:top;white-space:nowrap;">${escapeHtml(group.name)}</td>
				<td style="padding:8px 0;border-bottom:1px solid #ecece6;color:#3c3c36;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;line-height:1.6;">${group.items
					.map((item) => `${escapeHtml(item.label)}&nbsp;<strong>${escapeHtml(formatCount(item.value))}</strong>`)
					.join(' &middot; ')}</td>
			</tr>`
		)
		.join('');

	const headingStyle =
		'margin:24px 0 10px 0;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#4a4a44;';
	const subheadingStyle =
		'margin:14px 0 6px 0;font-size:12px;font-weight:600;color:#5c5c55;';

	const baselineNote =
		priorDaysCount > 0 && priorDaysCount < 7
			? `<br/>7d baseline averaged over ${priorDaysCount} available prior day${priorDaysCount === 1 ? '' : 's'}.`
			: '';

	return `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8" />
	<meta name="viewport" content="width=device-width,initial-scale=1" />
	<title>Meridian Daily Metrics · ${escapeHtml(date)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#151513;-webkit-font-smoothing:antialiased;">
	<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f4f4ef;padding:20px 12px;">
		<tr>
			<td align="center">
				<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:640px;background-color:#ffffff;border:1px solid #e2e2da;border-radius:8px;overflow:hidden;">
					<tr>
						<td style="background-color:#151513;padding:20px 24px;border-bottom:3px solid #4fd6e8;">
							<div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#4fd6e8;">Meridian</div>
							<div style="margin-top:4px;font-size:20px;font-weight:700;color:#ffffff;">Daily Metrics &middot; ${escapeHtml(date)}</div>
						</td>
					</tr>
					<tr>
						<td style="padding:20px 24px 24px 24px;">
							<h2 style="margin:0 0 10px 0;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#4a4a44;">Headline KPIs</h2>
							<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
								<thead>
									<tr>
										<th align="left" style="padding:6px 8px 6px 0;border-bottom:1px solid #d6d6ce;color:#666660;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">Metric</th>
										<th align="right" style="padding:6px 8px;border-bottom:1px solid #d6d6ce;color:#666660;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">Count</th>
										<th align="right" style="padding:6px 8px;border-bottom:1px solid #d6d6ce;color:#666660;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">vs Yesterday</th>
										<th align="right" style="padding:6px 0 6px 8px;border-bottom:1px solid #d6d6ce;color:#666660;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">vs 7d Avg</th>
									</tr>
								</thead>
								<tbody>${kpiRowsHtml}</tbody>
							</table>

							<h2 style="${headingStyle}">Top 10 Viewed Tickers</h2>
							${tickersHtml}

							<h2 style="${headingStyle}">Top-Level Views</h2>
							<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
								<tbody>${renderKeyValueRowsHtml(sections.topLevelViews)}</tbody>
							</table>

							<h2 style="${headingStyle}">Terminal Sub-Tabs &amp; Chart</h2>
							<div style="${subheadingStyle}">Sub-tabs</div>
							<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
								<tbody>${renderKeyValueRowsHtml(sections.terminalTabs)}</tbody>
							</table>
							<div style="${subheadingStyle}">Sub-tab views &amp; controls</div>
							<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
								<tbody>${renderKeyValueRowsHtml(sections.terminalInteractions)}</tbody>
							</table>
							<div style="${subheadingStyle}">Chart ranges &amp; overlays</div>
							<div style="padding-top:4px;">${chartChipsHtml}</div>

							<h2 style="${headingStyle}">Core Feature Activity</h2>
							<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
								<tbody>${featureRowsHtml}</tbody>
							</table>

							<h2 style="${headingStyle}">Auth &amp; Account Funnel</h2>
							<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
								<tbody>${renderKeyValueRowsHtml(sections.authFunnel)}</tbody>
							</table>
						</td>
					</tr>
					<tr>
						<td style="background-color:#fafaf7;padding:16px 24px;border-top:1px solid #ecece6;color:#666660;font-size:11px;line-height:1.6;">
							Window: ${escapeHtml(date)} 00:00&ndash;23:59 America/Los_Angeles<br/>
							Owner/internal exclusion: <strong>${meta.ownerExcluded ? 'excluded' : 'not configured'}</strong> &middot;
							Store: <strong>${meta.durable ? 'firestore' : 'memory'}</strong>${baselineNote}
						</td>
					</tr>
				</table>
			</td>
		</tr>
	</table>
</body>
</html>`;
}

/* ---- Main formatter ----------------------------------------------------- */

/**
 * Formats a complete daily product metrics digest (subject, plain-text, HTML,
 * and machine-readable summary) from pure domain inputs.
 */
export function formatDailyMetricsDigest(
	input: DailyMetricsDigestInput
): FormattedDailyMetricsDigest {
	const doc = input.doc ?? emptyDailyMetrics(input.date);
	const presentPrior = (input.priorSevenDays ?? []).filter(
		(d): d is DailyMetricsDoc => d !== null && d !== undefined
	);

	const kpis: HeadlineKpi[] = HEADLINE_SPECS.map(({ key, label }) => {
		const value = extractKpi(doc, key);
		const yesterdayBaseline =
			input.previousDay !== null && input.previousDay !== undefined
				? extractKpi(input.previousDay, key)
				: undefined;
		const avgBaseline =
			presentPrior.length > 0
				? presentPrior.reduce((sum, prior) => sum + extractKpi(prior, key), 0) /
					presentPrior.length
				: undefined;

		return {
			key,
			label,
			value,
			vsYesterday: computeDelta(value, yesterdayBaseline, 'dod'),
			vs7dAvg: computeDelta(value, avgBaseline, 'avg')
		};
	});

	const visits = extractKpi(doc, 'visits');
	const uniqueVisitors = extractKpi(doc, 'uniqueVisitors');
	const uniqueUsers = extractKpi(doc, 'uniqueUsers');
	const signups = extractKpi(doc, 'signups');
	const logins = extractKpi(doc, 'logins');
	const topTickers = topSymbols(doc.symbols, 10);
	const sections = buildSections(doc);

	const subject = `Meridian Daily Metrics · ${input.date} · ${formatCount(visits)} visits · ${formatCount(uniqueUsers)} users`;

	const text = renderPlainText({
		date: input.date,
		kpis,
		topTickers,
		sections,
		meta: input.meta,
		priorDaysCount: presentPrior.length
	});

	const html = renderHtml({
		date: input.date,
		kpis,
		topTickers,
		sections,
		meta: input.meta,
		priorDaysCount: presentPrior.length
	});

	const summary: DailyDigestSummary = {
		date: input.date,
		visits,
		uniqueVisitors,
		uniqueUsers,
		signups,
		logins,
		topTickers,
		priorDaysCount: presentPrior.length,
		durable: input.meta.durable,
		ownerExcluded: input.meta.ownerExcluded
	};

	return { subject, text, html, summary };
}
