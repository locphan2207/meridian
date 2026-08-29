/**
 * home.treasury.gov — the par yield curve.
 *
 * The Treasury publishes the daily curve as CSV for a whole year at a time, no
 * key, no account. It is the market's own answer to the question the dot plot
 * answers for the Committee — where rates are going — and having both on one
 * panel is the point: one is a projection, the other is a price, and the panel
 * never conflates them.
 *
 * Two dates are read, not one. A curve on its own is a shape; a curve against
 * where it was a month ago is a *move*, and which end of it moved is most of
 * what a reader wants. `comparison` is therefore part of the same read rather
 * than a second request, and it carries the date it actually found — the
 * Treasury does not publish on weekends or holidays, so "a month ago" resolves
 * to the nearest session at or before that day and the panel labels whatever it
 * got.
 *
 * Six hours, matching the fundamentals TTL in `nasdaq.ts` for the same reason:
 * this is published once a day, after the close.
 */

import type { CurvePoint } from '$lib/domain/macro';
import { cached } from '../cache';
import { upstream } from '../http';

const TTL_MS = 6 * 60 * 60_000;
const SWR_MS = 24 * 60 * 60_000;

function url(year: number): string {
	return (
		'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/' +
		`daily-treasury-rates.csv/${year}/all?type=daily_treasury_yield_curve` +
		`&field_tdr_date_value=${year}&page&_format=csv`
	);
}

/**
 * The Treasury's own column headings, mapped to a tenor and its length.
 *
 * Months are what order the curve — `1M` sorts after `1Y` as text, which would
 * draw the short end in the middle of the chart. The 1.5-, 2- and 4-month bills
 * are recent additions and are carried like any other point: the wire reports
 * what was published, and which tenors to draw is the display layer's call.
 */
const TENORS: Record<string, { tenor: string; months: number }> = {
	'1 Mo': { tenor: '1M', months: 1 },
	'1.5 Month': { tenor: '1.5M', months: 1.5 },
	'2 Mo': { tenor: '2M', months: 2 },
	'3 Mo': { tenor: '3M', months: 3 },
	'4 Mo': { tenor: '4M', months: 4 },
	'6 Mo': { tenor: '6M', months: 6 },
	'1 Yr': { tenor: '1Y', months: 12 },
	'2 Yr': { tenor: '2Y', months: 24 },
	'3 Yr': { tenor: '3Y', months: 36 },
	'5 Yr': { tenor: '5Y', months: 60 },
	'7 Yr': { tenor: '7Y', months: 84 },
	'10 Yr': { tenor: '10Y', months: 120 },
	'20 Yr': { tenor: '20Y', months: 240 },
	'30 Yr': { tenor: '30Y', months: 360 }
};

/** One published session of the curve. */
export interface CurveDay {
	/** `YYYY-MM-DD`. */
	date: string;
	points: CurvePoint[];
}

export interface Curve {
	latest?: CurveDay;
	/** The nearest published session at or before a month before `latest`. */
	comparison?: CurveDay;
}

/** Splits one CSV line, honouring the quoted headers the Treasury emits. */
export function splitCsvLine(line: string): string[] {
	const out: string[] = [];
	let field = '';
	let quoted = false;

	for (let i = 0; i < line.length; i++) {
		const c = line[i];
		if (c === '"') {
			// A doubled quote inside a quoted field is one literal quote.
			if (quoted && line[i + 1] === '"') {
				field += '"';
				i++;
			} else {
				quoted = !quoted;
			}
		} else if (c === ',' && !quoted) {
			out.push(field);
			field = '';
		} else {
			field += c;
		}
	}
	out.push(field);
	return out.map((f) => f.trim());
}

/** `08/28/2026` -> `2026-08-28`. */
function isoFromUs(value: string): string | undefined {
	const m = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
	if (!m) return undefined;
	return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

/**
 * The published sessions in a CSV, newest first.
 *
 * Exported and pure so the parse is testable without the network — the same
 * split `fed.ts` makes, for the same reason. A row missing a tenor drops that
 * point rather than the row: the Treasury genuinely did not issue a 20-year
 * between 1987 and 2020, and a gap in the curve is a fact about issuance.
 */
export function parseCurveCsv(csv: string): CurveDay[] {
	const lines = csv.trim().split(/\r?\n/);
	if (lines.length < 2) return [];

	const headers = splitCsvLine(lines[0]);
	const dateAt = headers.indexOf('Date');
	if (dateAt === -1) return [];

	const days: CurveDay[] = [];

	for (const line of lines.slice(1)) {
		const cells = splitCsvLine(line);
		const date = isoFromUs(cells[dateAt] ?? '');
		if (!date) continue;

		const points: CurvePoint[] = [];
		for (let i = 0; i < headers.length; i++) {
			const spec = TENORS[headers[i]];
			if (!spec || i === dateAt) continue;
			const value = Number(cells[i]);
			// A blank cell is a tenor that was not published that day. `Number('')`
			// is 0, which would draw a real zero-yield point on the curve.
			if (!cells[i] || !Number.isFinite(value)) continue;
			points.push({ tenor: spec.tenor, months: spec.months, yield: value });
		}

		if (points.length) days.push({ date, points: points.sort((a, b) => a.months - b.months) });
	}

	return days.sort((a, b) => b.date.localeCompare(a.date));
}

async function fetchYear(year: number): Promise<CurveDay[]> {
	const csv = await upstream<string>(url(year), {
		source: 'treasury/yield-curve',
		accept: 'text'
	});
	return parseCurveCsv(csv);
}

/** How far back the comparison curve is drawn from. */
const COMPARISON_DAYS = 30;

/**
 * The latest curve, and the nearest one to a month before it.
 *
 * Reaches into the previous year only when the current year does not go back
 * far enough — that is, for the first few weeks of January. The rest of the
 * year it is one request.
 */
export async function yieldCurve(): Promise<Curve> {
	return cached('treasury:curve', { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const now = new Date();
		let days = await fetchYear(now.getUTCFullYear());

		const latest = days[0];
		if (!latest) return {};

		const target = new Date(Date.parse(`${latest.date}T00:00:00Z`) - COMPARISON_DAYS * 86_400_000)
			.toISOString()
			.slice(0, 10);

		// Early January: this year's file starts after the date we want.
		const oldest = days[days.length - 1];
		if (oldest && oldest.date > target) {
			try {
				days = days.concat(await fetchYear(now.getUTCFullYear() - 1));
			} catch {
				// The previous year is an enhancement, not the answer. Losing it
				// costs the comparison line and nothing else, and a curve with no
				// comparison is a state the panel already draws.
			}
		}

		const comparison = days.find((d) => d.date <= target);
		return { latest, comparison };
	});
}
