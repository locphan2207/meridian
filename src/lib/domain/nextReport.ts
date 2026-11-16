import type { ApiEarningsDate } from '$lib/data/api';
import { monthDay, num } from './format';

/**
 * The next scheduled report as one line atop Overview's session stats on a
 * phone (#209): "Reports earnings · Nov 17 after the close · est. 2.49".
 *
 * Absent means absent. No scheduled report, or one whose date has passed
 * (`today` is the Eastern calendar's, the one a session is dated in), is no
 * row at all, never a placeholder. The session slot is said only when
 * Nasdaq's calendar words one; the estimate only when there is one. A date
 * Zacks projected rather than the company announced says so, as the header
 * strip's "est." does — spelled out here, because "est." on this line is the
 * consensus EPS.
 */
export function nextReportLine(
	earnings: ApiEarningsDate | undefined,
	today: string
): string | undefined {
	if (!earnings || !/^\d{4}-\d{2}-\d{2}$/.test(earnings.date) || earnings.date < today) return undefined;

	const slot =
		earnings.hour === 'amc' ? ' after the close' : earnings.hour === 'bmo' ? ' before the open' : '';
	const when = `${monthDay(earnings.date)}${earnings.estimated ? ', projected' : slot}`;
	const eps = earnings.epsEstimate;
	const estimate =
		eps === undefined || !Number.isFinite(eps)
			? ''
			: ` · est. ${eps < 0 ? '−' : ''}${num(Math.abs(eps), 2)}`;

	return `Reports earnings · ${when}${estimate}`;
}

/** "in 11 days", "tomorrow", "3 days ago". Empty with no date to count to. */
export function countdown(away: number | undefined): string {
	if (away === undefined) return '';
	if (away === 0) return 'today';
	if (away === 1) return 'tomorrow';
	if (away > 0) return `in ${away} days`;
	if (away === -1) return '1 day ago';
	return `${Math.abs(away)} days ago`;
}

/**
 * The Earnings tab's next-print line, after its "Next earnings" (#242):
 * "Nov 17 · after the close · Oct 2026 · in 2 days", with the estimate set
 * apart by the caller in the measure's face.
 *
 * The same facts the tab's box carried before it became one line, and nothing
 * more: the date, the slot as Nasdaq's calendar words it, "projected" where
 * Zacks set the date rather than the company, the fiscal period and the
 * countdown. Unlike `nextReportLine`, a date already past is kept and counted
 * ("3 days ago"): this line answers which print is next on the calendar, and
 * the box said the same. No date is no parts; the caller says why.
 */
export function nextPrintParts(earnings: ApiEarningsDate | undefined, away: number | undefined): string[] {
	if (!earnings || !/^\d{4}-\d{2}-\d{2}$/.test(earnings.date)) return [];
	const hour = earnings.hour?.trim().toLowerCase();
	const slot =
		hour === 'amc' ? 'after the close' : hour === 'bmo' ? 'before the open' : (earnings.hour?.trim() ?? '');
	return [
		monthDay(earnings.date),
		slot,
		earnings.estimated ? 'projected' : '',
		earnings.period ?? '',
		countdown(away)
	].filter(Boolean);
}
