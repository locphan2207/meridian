import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { latestRound, nextMeeting } from '$lib/domain/macro';
import { parseFomcCalendar } from './fed';

/*
 * A slice of federalreserve.gov/monetarypolicy/fomccalendars.htm, reproducing
 * the markup shapes the real page uses: the `--shaded` modifier on alternate
 * rows, `<strong>`-wrapped month cells, the asterisk marking a meeting with
 * projections, a meeting spanning a month end, a notation vote, and a minutes
 * cell carrying its release date behind two links.
 *
 * A fixture rather than a live fetch because the parse is the fragile part and
 * the network is not what is being tested. `npm run check:api` puts the real
 * page on the wire.
 */
const PAGE = `
<div class="panel panel-default">
  <div class="panel-heading"><a href="#">2026 FOMC Meetings</a></div>
  <div class="row fomc-meeting">
    <div class="fomc-meeting__month col-xs-5 col-sm-3 col-md-2"><strong>July</strong></div>
    <div class="fomc-meeting__date col-xs-4 col-sm-9 col-md-10 col-lg-1">28-29</div>
    <div class="col-xs-12 col-md-4 col-lg-2"> </div>
    <div class="col-xs-12 col-md-4 col-lg-4 fomc-meeting__minutes">
      <a href="/files/fomcminutes20260729.pdf">PDF</a> |
      <a href="/monetarypolicy/fomcminutes20260729.htm">HTML</a>
      <br> (Released August 19, 2026)
    </div>
  </div>
  <div class="fomc-meeting--shaded row fomc-meeting">
    <div class="fomc-meeting--shaded fomc-meeting__month col-xs-5 col-sm-3 col-md-2"><strong>September</strong></div>
    <div class="fomc-meeting__date col-xs-4 col-sm-9 col-md-10 col-lg-1">15-16*</div>
    <div class="col-xs-12 col-md-4 col-lg-4 fomc-meeting__minutes"> </div>
  </div>
  <div class="row fomc-meeting">
    <div class="fomc-meeting__month col-xs-5 col-sm-3 col-md-2"><strong>Dec/Jan</strong></div>
    <div class="fomc-meeting__date col-xs-4 col-sm-9 col-md-10 col-lg-1">30-1</div>
  </div>
</div>
<div class="panel panel-default">
  <div class="panel-heading"><a href="#">2025 FOMC Meetings</a></div>
  <div class="row fomc-meeting">
    <div class="fomc-meeting__month col-xs-5 col-sm-3 col-md-2"><strong>August</strong></div>
    <div class="fomc-meeting__date col-xs-4 col-sm-9 col-md-10 col-lg-2">22 (notation vote)</div>
  </div>
</div>
`;

describe('parseFomcCalendar', () => {
	const meetings = parseFomcCalendar(PAGE);

	it('reads every row and sorts them ascending', () => {
		expect(meetings.map((m) => m.start)).toEqual([
			'2025-08-22',
			'2026-07-28',
			'2026-09-15',
			'2026-12-30'
		]);
	});

	it('takes the asterisk as the projections mark', () => {
		expect(meetings.find((m) => m.start === '2026-09-15')?.projections).toBe(true);
		expect(meetings.find((m) => m.start === '2026-07-28')?.projections).toBe(false);
	});

	it('rolls a meeting that spans the year end into the next year', () => {
		const spanning = meetings.find((m) => m.start === '2026-12-30');
		expect(spanning?.end).toBe('2027-01-01');
	});

	it('keeps the Fed’s own parenthetical and collapses a one-day vote', () => {
		const vote = meetings.find((m) => m.start === '2025-08-22');
		expect(vote?.note).toBe('notation vote');
		expect(vote?.end).toBe('2025-08-22');
	});

	it('attaches a minutes release only to the row that carries one', () => {
		expect(meetings.find((m) => m.start === '2026-07-28')?.minutes).toBe('2026-08-19');
		// The trap: a fixed-length window past this row's end reads into the
		// next one, and September would claim July's release date.
		expect(meetings.find((m) => m.start === '2026-09-15')?.minutes).toBeUndefined();
	});

	it('yields nothing rather than guessing when the page is unrecognisable', () => {
		expect(parseFomcCalendar('<html><body><p>Under maintenance</p></body></html>')).toEqual([]);
		// Rows with no year heading above them cannot be dated, so they are skipped.
		expect(parseFomcCalendar(PAGE.replace(/\d{4} FOMC Meetings/g, 'FOMC Meetings'))).toEqual([]);
	});
});

/*
 * The real page on 10 December 2026, trimmed to three panels in the order the
 * Board prints them: 2026, then the past years down to 2021, then 2027 *last*.
 * The year a row belongs to is the heading above it, not the panel's place on
 * the page — and the next decision is January 2027's.
 *
 * 2027 is the year published ahead: no row carries an asterisk, and its
 * footer names the projections meetings instead — "The March, June,
 * September, and November meetings are associated with a Summary of Economic
 * Projections unless otherwise decided by the Committee."
 */
describe('the recorded page at the year end', () => {
	const page = readFileSync(
		new URL('../fixtures/fomccalendars-2026-12-10.html', import.meta.url),
		'utf8'
	);
	const unmarked: number[] = [];
	const meetings = parseFomcCalendar(page, (y) => unmarked.push(y));
	const of = (year: number) => meetings.filter((m) => m.start.startsWith(`${year}-`));

	it('reads 2027 under its own heading though it is printed after 2021', () => {
		expect(meetings.map((m) => m.end)).toEqual([
			'2021-12-15',
			'2026-12-09',
			'2027-01-27',
			'2027-03-17',
			'2027-04-28',
			'2027-06-09',
			'2027-07-28',
			'2027-09-15',
			'2027-10-27',
			'2027-11-17'
		]);
	});

	it('takes January 2027 as next on 10 December 2026', () => {
		expect(nextMeeting(meetings, '2026-12-10')?.start).toBe('2027-01-26');
	});

	it('marks 2027 from the footer: March, June, September and November', () => {
		expect(of(2027).filter((m) => m.projections).map((m) => m.start.slice(5, 7))).toEqual([
			'03',
			'06',
			'09',
			'11'
		]);
	});

	it('still marks 2026 and 2021 by their asterisks', () => {
		expect(of(2026).map((m) => m.projections)).toEqual([true]);
		expect(of(2021).map((m) => m.projections)).toEqual([true]);
	});

	it('reports no year as unmarked', () => {
		expect(unmarked).toEqual([]);
	});

	it('late January 2027: January decides alone, then March is next with projections', () => {
		// The decision day: January is next and decision only; December's round is in force.
		expect(nextMeeting(meetings, '2027-01-27')?.end).toBe('2027-01-27');
		expect(nextMeeting(meetings, '2027-01-27')?.projections).toBe(false);
		expect(latestRound(meetings, '2027-01-27')?.end).toBe('2026-12-09');
		// The day after: March is next, and it carries projections.
		expect(nextMeeting(meetings, '2027-01-28')?.end).toBe('2027-03-17');
		expect(nextMeeting(meetings, '2027-01-28')?.projections).toBe(true);
		expect(latestRound(meetings, '2027-01-28')?.end).toBe('2026-12-09');
		// After March decides, its round is the one in force.
		expect(latestRound(meetings, '2027-03-18')?.end).toBe('2027-03-17');
	});
});

describe('a year with no projections marker', () => {
	const panel = (year: number, footer: string) => `
<div class="panel panel-default">
  <div class="panel-heading"><h4><a>${year} FOMC Meetings</a></h4></div>
  <div class="row fomc-meeting">
    <div class="fomc-meeting__month col-xs-5"><strong>March</strong></div>
    <div class="fomc-meeting__date col-xs-4">16-17</div>
  </div>
  <div class="panel-footer">${footer}</div>
</div>`;

	it('leaves its meetings unmarked and says which year, never guessing from the month', () => {
		const told: number[] = [];
		const meetings = parseFomcCalendar(
			panel(2028, '* Meeting associated with a Summary of Economic Projections.') +
				panel(2027, '* The March meeting is associated with a Summary of Economic Projections.'),
			(y) => told.push(y)
		);
		expect(meetings.map((m) => [m.start, m.projections])).toEqual([
			['2027-03-16', true],
			['2028-03-16', false]
		]);
		expect(told).toEqual([2028]);
	});

	it('reads a footer that names months without the projections phrase as naming none', () => {
		const meetings = parseFomcCalendar(panel(2027, 'Note: the March meeting may move.'));
		expect(meetings[0].projections).toBe(false);
	});
});
