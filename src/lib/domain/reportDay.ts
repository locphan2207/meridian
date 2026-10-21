/**
 * Which calendar days to read to find the day a past quarter was reported.
 *
 * Nasdaq's day-by-day earnings calendar still answers for past days with the
 * Zacks figures the surprise table used to carry, but it is keyed by *day*, not
 * by company: learning when one name reported is a matter of reading days until
 * one lists it. This module decides which days, in which order, and nothing
 * else — no reads, no clock — so the search can be tested against recorded
 * calendars.
 *
 * ## The window
 *
 * From one week to ten weeks after the quarter closed. The large caps land in
 * the first half of it — JPMorgan thirteen days out, Walmart twenty, NVIDIA and
 * Apple a month, a small cap like e.l.f. five weeks — and ten weeks covers the
 * 10-K deadline a smaller filer reports its fourth quarter against. A name that
 * is not on any of those days is reported missing rather than searched for
 * further, because past ten weeks a hit would more likely be the wrong quarter
 * than a late one.
 *
 * ## The order
 *
 * Nearest the expected lag first. A company reports on a steady rhythm — the
 * same weekday, within a few days of the same distance from the quarter end —
 * so once one quarter has been found its lag predicts the others to within a
 * session or two, and the search usually ends on the first wave of reads. The
 * first quarter searched is seeded from the *next* scheduled report when the
 * company has one, and from a month out when it has none.
 *
 * Weekends are never read: nobody reports on one, and Nasdaq's calendar lists
 * nothing on them. Holidays are read and answer with nothing, which costs a
 * request but is not worth a holiday table to save.
 */

/** Days after the quarter end the search starts. */
export const SEARCH_FROM = 7;
/** Days after the quarter end the search gives up. */
export const SEARCH_TO = 70;
/** The lag searched outward from when nothing better is known: about a month. */
export const DEFAULT_LAG = 30;

const DAY_MS = 86_400_000;

function utc(iso: string): number | undefined {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
	if (!m) return undefined;
	const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
	return Number.isNaN(t) ? undefined : t;
}

function iso(t: number): string {
	return new Date(t).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`, both `YYYY-MM-DD`. */
export function daysBetween(from: string, to: string): number | undefined {
	const a = utc(from);
	const b = utc(to);
	return a === undefined || b === undefined ? undefined : Math.round((b - a) / DAY_MS);
}

/**
 * The calendar days to read for one quarter, most likely first.
 *
 * Weekdays from `SEARCH_FROM` to `SEARCH_TO` days after `quarterEnd`, cut off
 * at `today` — a day that has not happened lists no print — and ordered by
 * distance from `lag`, the earlier of two equally distant days first.
 *
 * With `weekday` (`0` Sunday … `6` Saturday), days falling on it come first.
 * A company reports on the same weekday quarter after quarter — Apple and
 * Walmart Thursdays, JPMorgan Tuesdays, NVIDIA and e.l.f. Wednesdays, in every
 * one of the four quarters read for each — while its lag drifts by a week:
 * NVIDIA's runs 24 to 31 days. So the same weekday a week either side of the
 * lag is a likelier day than the day beside it.
 */
export function searchDays(
	quarterEnd: string,
	today: string,
	lag: number = DEFAULT_LAG,
	weekday?: number
): string[] {
	const end = utc(quarterEnd);
	const stop = utc(today);
	if (end === undefined || stop === undefined) return [];

	const days: { date: string; offset: number; usual: boolean }[] = [];
	for (let offset = SEARCH_FROM; offset <= SEARCH_TO; offset++) {
		const t = end + offset * DAY_MS;
		if (t > stop) break;
		const day = new Date(t).getUTCDay();
		if (day === 0 || day === 6) continue;
		days.push({ date: iso(t), offset, usual: day === weekday });
	}

	return days
		.sort(
			(a, b) =>
				Number(b.usual) - Number(a.usual) ||
				Math.abs(a.offset - lag) - Math.abs(b.offset - lag) ||
				a.offset - b.offset
		)
		.map((d) => d.date);
}

/**
 * The quarter after `quarterEnd`, for a print the income statement does not
 * have yet.
 *
 * The statement gains a column when the 10-Q is filed, which is days to weeks
 * after the earnings release — so on 21 October JPMorgan's statement still ends
 * at June although it reported September on the 13th. The quarter after the
 * newest column is therefore searched for too.
 *
 * Month-end quarters step to the next month-end three on (`6/30` → `9/30`);
 * anything else is a 52/53-week calendar and steps thirteen weeks (`6/27` →
 * `9/26` for Apple). The match against the calendar is on the fiscal month
 * with a month of tolerance, so a week's error either way is harmless.
 */
export function nextQuarterEnd(quarterEnd: string): string | undefined {
	const t = utc(quarterEnd);
	if (t === undefined) return undefined;

	const d = new Date(t);
	const monthEnd = new Date(t + DAY_MS).getUTCDate() === 1;
	if (monthEnd) return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 4, 0));
	return iso(t + 91 * DAY_MS);
}

/**
 * Months between two fiscal keys (`2026-06`), or `undefined` if either is not one.
 *
 * The income statement dates a quarter `12/27/2025` and the calendar words the
 * same one `Dec/2025`; a 52/53-week year can close on `1/1` against a calendar
 * that says `Dec`. One month either way is the same quarter, and three is the
 * next one, so a tolerance of one cannot match the wrong quarter.
 */
export function monthsApart(a: string | undefined, b: string | undefined): number | undefined {
	const pa = /^(\d{4})-(\d{2})$/.exec(a ?? '');
	const pb = /^(\d{4})-(\d{2})$/.exec(b ?? '');
	if (!pa || !pb) return undefined;
	return Math.abs(
		Number(pa[1]) * 12 + Number(pa[2]) - (Number(pb[1]) * 12 + Number(pb[2]))
	);
}
