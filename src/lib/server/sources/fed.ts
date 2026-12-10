/**
 * federalreserve.gov — the FOMC meeting calendar.
 *
 * The Board publishes its own schedule years ahead, and this is the only free
 * source that carries the whole of it. Two things make it worth reading an HTML
 * page when a JSON feed sits one directory away in `nasdaq.ts`:
 *
 * **It is the authority.** Nasdaq's economic calendar carries a `Fed Interest
 * Rate Decision` row, but this page is the Federal Reserve saying when it
 * meets. So the schedule is built from here and never from the release feed,
 * and `domain/macro.ts` says so at more length — including why the feed once
 * seemed to date September 2026's decision the 17th against the Board's
 * 15th–16th: its `date=` answers for the day before, which the source now
 * corrects.
 *
 * **It reaches past the feed's horizon.** Nasdaq answers for roughly six weeks
 * either side of today — the October meeting is already past its edge — where
 * this page carries the current year and the next in full.
 *
 * ## On reading markup
 *
 * There is no API, so this parses the rendered page, and that fragility is
 * contained rather than wished away. `parseFomcCalendar` is exported and pure,
 * so the parse is tested against real markup without a network call; every
 * field is optional; an unrecognised row is skipped rather than guessed at; and
 * a restyled page yields an empty schedule, which the panel already draws as a
 * failed source. It cannot invent a date, which is the only outcome that would
 * actually matter.
 *
 * Cached for a day. The Board amends this page perhaps twice a year, and a
 * meeting that moved is not news that has to arrive within the hour.
 */

import type { FomcMeeting } from '$lib/domain/macro';
import { cached } from '../cache';
import { upstream } from '../http';

const CALENDAR = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';

const TTL_MS = 24 * 60 * 60_000;
const SWR_MS = 7 * 24 * 60 * 60_000;

const MONTHS: Record<string, number> = {
	jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
	apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
	aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
	nov: 11, november: 11, dec: 12, december: 12
};

function monthNumber(name: string): number | undefined {
	return MONTHS[name.trim().toLowerCase()];
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * One meeting row: the month cell, then the date cell.
 *
 * Neither can be matched on an exact class string — both are sometimes wrapped
 * in `<strong>`, and the month cell carries a `--shaded` modifier on alternate
 * rows.
 */
const ROW =
	/fomc-meeting__month[^>]*>\s*(?:<strong>)?\s*([A-Za-z/]+)\s*(?:<\/strong>)?\s*<\/div>\s*<div[^>]*fomc-meeting__date[^>]*>\s*(?:<strong>)?\s*([^<]*?)\s*(?:<\/strong>)?\s*<\/div>/g;

/** `>2026 FOMC Meetings<` — the heading each block of rows sits under. */
const YEAR_HEADING = />(\d{4})\s+FOMC\s+Meetings</g;

/** A panel's footnote: `* Meeting associated with…`, or the months spelled out. */
const FOOTER = /panel-footer[^>]*>([\s\S]*?)<\/div>/;

/** A month by its full, capitalised name — the footer's own spelling. */
const MONTH_NAME =
	/\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/g;

/**
 * The months a year's footer names as carrying projections.
 *
 * For a year the Board has published ahead, it marks no row with an
 * asterisk; the footer says it instead — on 10 December 2026, 2027's read
 * "The March, June, September, and November meetings are associated with a
 * Summary of Economic Projections unless otherwise decided by the
 * Committee." A footer that names no month (`* Meeting associated with…`, the
 * asterisk's legend) names none here. Only what the footer spells out is
 * read: the projections months are never assumed from the calendar.
 */
function footerMonths(footer: string): Set<number> {
	const months = new Set<number>();
	if (!/Summary of Economic Projections/i.test(footer)) return months;
	MONTH_NAME.lastIndex = 0;
	for (let m = MONTH_NAME.exec(footer); m; m = MONTH_NAME.exec(footer)) {
		const n = monthNumber(m[1]);
		if (n) months.add(n);
	}
	return months;
}

/** `(Released August 19, 2026)`, in the row's minutes cell. */
const RELEASED = /\(Released\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\)/;

/**
 * Splits the date cell into its parts.
 *
 * The shapes the page actually uses: `27-28`, `17-18*`, `30-1` (spanning a
 * month end), and `22 (notation vote)` for a vote taken without a meeting. The
 * asterisk marks a meeting carrying a Summary of Economic Projections and a
 * press conference — the difference between a meeting that can move the
 * projected path and one that cannot — so it is parsed rather than stripped.
 */
function parseDateCell(
	cell: string
): { first: number; last: number; projections: boolean; note?: string } | null {
	const projections = cell.includes('*');
	const note = cell.match(/\(([^)]+)\)/)?.[1]?.trim();

	const days = cell.replace(/\([^)]*\)/g, '').replace(/\*/g, '').trim();

	const range = days.match(/^(\d{1,2})\s*[-–]\s*(\d{1,2})$/);
	if (range) return { first: Number(range[1]), last: Number(range[2]), projections, note };

	const single = days.match(/^(\d{1,2})$/);
	if (single) return { first: Number(single[1]), last: Number(single[1]), projections, note };

	return null;
}

/**
 * The published schedule, ascending, from the page's markup.
 *
 * Pure and exported so the parse can be tested against real markup — the part
 * of this module most likely to break is the only part with no network in it.
 *
 * A meeting carries projections when its row has the asterisk or its month
 * is named in its year's footer, which is how the Board marks a year it has
 * published ahead. `unmarked` is told of each year where neither parsed.
 *
 * A meeting running across a month end carries both months in its cell
 * (`Apr/May`, `30-1`), so the end date takes the second month, and when that
 * wraps December into January it takes the following year too.
 */
export function parseFomcCalendar(
	html: string,
	unmarked?: (year: number) => void
): FomcMeeting[] {
	const marks: { at: number; year: number }[] = [];
	YEAR_HEADING.lastIndex = 0;
	for (let m = YEAR_HEADING.exec(html); m; m = YEAR_HEADING.exec(html)) {
		marks.push({ at: m.index, year: Number(m[1]) });
	}
	marks.sort((a, b) => a.at - b.at);

	/** Each year's footer months: the first footer after its heading, before the next heading. */
	const footers = new Map<number, Set<number>>();
	marks.forEach((mark, i) => {
		const end = marks[i + 1]?.at ?? html.length;
		const footer = html.slice(mark.at, end).match(FOOTER)?.[1];
		footers.set(mark.year, footer ? footerMonths(footer) : new Set());
	});

	/** Which year heading this row sits under — the last one before it. */
	const yearAt = (index: number): number | undefined => {
		let found: number | undefined;
		for (const mark of marks) {
			if (mark.at > index) break;
			found = mark.year;
		}
		return found;
	};

	const meetings: FomcMeeting[] = [];

	ROW.lastIndex = 0;
	for (let m = ROW.exec(html); m; m = ROW.exec(html)) {
		const year = yearAt(m.index);
		if (!year) continue;

		const [startName, endName = startName] = m[1].split('/');
		const startMonth = monthNumber(startName);
		const endMonth = monthNumber(endName);
		const days = parseDateCell(m[2]);
		if (!startMonth || !endMonth || !days) continue;

		// December into January is the one wrap that changes the year.
		const endYear = endMonth < startMonth ? year + 1 : year;

		// Either mark is enough: the row's asterisk, or its month in the footer.
		const named = footers.get(year);
		const projections =
			days.projections || !!named?.has(startMonth) || !!named?.has(endMonth);

		const meeting: FomcMeeting = {
			start: `${year}-${pad(startMonth)}-${pad(days.first)}`,
			end: `${endYear}-${pad(endMonth)}-${pad(days.last)}`,
			projections
		};
		if (days.note) meeting.note = days.note;

		/*
		 * The minutes cell sits at the end of this row — and the search has to
		 * stop there. A fixed-length window past the row's own end reads into
		 * the next row, so a meeting with no minutes yet would take the release
		 * date of whichever later meeting had them: September's row would claim
		 * July's minutes. The bound is the next row's month cell.
		 */
		const nextRow = html.indexOf('fomc-meeting__month', m.index + 1);
		const rowEnd = Math.min(nextRow === -1 ? html.length : nextRow, m.index + 3000);
		const released = html.slice(m.index, rowEnd).match(RELEASED);
		const releasedMonth = released ? monthNumber(released[1]) : undefined;
		if (released && releasedMonth) {
			meeting.minutes = `${released[3]}-${pad(releasedMonth)}-${pad(Number(released[2]))}`;
		}

		meetings.push(meeting);
	}

	/*
	 * A year whose rows carry no asterisk and whose footer names no month has
	 * no projections marker that parsed. Its meetings are left as read — none
	 * marked — and the caller is told, because a page restyled under the
	 * parser looks exactly like this, and a guess from the month would not.
	 */
	if (unmarked) {
		const years = [...new Set(meetings.map((m) => Number(m.start.slice(0, 4))))];
		for (const year of years) {
			if (footers.get(year)?.size) continue;
			if (meetings.some((m) => m.projections && m.start.startsWith(`${year}-`))) continue;
			unmarked(year);
		}
	}

	return meetings.sort((a, b) => a.start.localeCompare(b.start));
}

/** Years already logged as unmarked, so a day's re-reads say it once. */
const loggedUnmarked = new Set<number>();

/** The published FOMC calendar, ascending. */
export async function fomcCalendar(): Promise<FomcMeeting[]> {
	return cached('fed:fomc-calendar', { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const html = await upstream<string>(CALENDAR, {
			source: 'fed/fomc-calendar',
			accept: 'text'
		});
		return parseFomcCalendar(html, (year) => {
			if (loggedUnmarked.has(year)) return;
			loggedUnmarked.add(year);
			console.warn(
				`[fed] ${year}: no projections marker parsed (no asterisk, no footer months); meetings left unmarked`
			);
		});
	});
}
