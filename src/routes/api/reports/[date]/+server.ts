/**
 * `GET /api/reports/2026-11-19` — one day of Nasdaq's earnings calendar
 * (`ApiReportDay`), for the X poster (`scripts/post/`), which reads the last
 * few weeks of it to learn which large companies have reported.
 *
 * The read is the one the Earnings tab's history already makes when the
 * surprise table is silent (`nasdaq.earningsCalendar`), so a day a drawer has
 * read costs nothing more. A date that is not `YYYY-MM-DD`, or outside the
 * last 120 days and the next 30, is a 404: the range bounds how many
 * distinct days a caller can make the server hold. A past day is a settled
 * record and the edge holds it six hours; today and the days ahead are still
 * filling, ten minutes.
 */

import type { ApiReportDay } from '$lib/data/api';
import { reportDayInRange } from '$lib/domain/socialPost';
import { easternOf } from '$lib/domain/intraday';
import { earningsCalendar } from '$lib/server/sources/nasdaq';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const date = params.date ?? '';
	const today = easternOf(Date.now()).date;
	if (!reportDayInRange(date, today)) return notFound(date ? `report day ${date}` : 'report day');

	try {
		const prints = await earningsCalendar(date);
		const ttl = date < today ? { maxAge: 21600, swr: 43200 } : { maxAge: 600, swr: 600 };
		return ok({ date, prints } satisfies ApiReportDay, ttl);
	} catch (e) {
		return failed(e);
	}
};
