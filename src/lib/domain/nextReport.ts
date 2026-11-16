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
