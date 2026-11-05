/**
 * The line beside the terminal's headline price that says how current it is.
 *
 * ## Why per name, and not in the top bar
 *
 * The top bar used to carry a `DELAYED PX` chip, a countdown to the browser's
 * next poll and the time on the exchange's clock. All three read as if they
 * applied to every price on screen, and none did: the price store reprices the
 * fast tier (the 1,000 largest listings, the S&P 500, the funds and the open
 * terminal) every 20 seconds and the other ~4,300 listings every five minutes
 * (`domain/priceStore.ts`), so a countdown to "the" refresh was true of roughly
 * one name in five. The owner had them removed (November 2026) and asked for
 * the disclosure where it is true — beside the one price it describes.
 *
 * ## What it says
 *
 * - In the session: when the price was read, on the **reader's** clock, and
 *   how often its tier is repriced — "As of 2:32:05 PM PST · refreshes every
 *   20s". The interval is the server's (`ApiSnapshot.refreshMs`), never a
 *   constant here, so a changed `PRICE_STORE_*_MS` cannot make it lie. Seconds
 *   are shown only when the cadence is under a minute; a five-minute name's
 *   seconds are noise. The date joins the time when the reading is not from
 *   the reader's today.
 * - Outside it: the headline is the last regular close, which nothing
 *   refreshes overnight, so the line names the close's session instead —
 *   "Close · Wed, Nov 4". That date is the exchange's session, which is a
 *   market fact rather than a reading time, so it is not converted.
 * - No tier (a name the store did not hold yet, priced by one read of its
 *   own): the time alone, since no cadence has been promised.
 * - No `at`: nothing. Absent means absent.
 *
 * Never a countdown, never a badge, never the word "delayed". Chrome, not a
 * direction: the component draws it in the label ink.
 *
 * `timeZone` and `locale` exist for tests; the page passes neither, so the
 * browser's own zone and conventions decide — the owner's "don't always show
 * ET".
 */

export interface StampInput {
	/** When Nasdaq answered for the price, epoch ms. */
	at: number | undefined;
	/** The reader's now, epoch ms — to tell today's reading from an older one. */
	now: number;
	/** `live` in the session; `close` for the last regular close. Absent reads as `live`. */
	basis?: 'live' | 'close';
	/** For `close`, the session's date, `YYYY-MM-DD`. */
	closeDate?: string;
	/** The tier's sweep interval, ms, as the server reports it. */
	refreshMs?: number;
	/** IANA zone. Omitted in the app: the browser's own. */
	timeZone?: string;
	/** BCP 47 locale. Omitted in the app: the browser's own. */
	locale?: string;
}

export interface PriceStamp {
	/** The visible line. */
	text: string;
	/** The fuller statement, for the title and the accessible name. */
	title: string;
}

/** "20s", "90s", "5 min", "2 min". Whole minutes read as minutes; anything else as seconds. */
export function intervalWords(ms: number): string {
	const s = Math.round(ms / 1000);
	if (s >= 60 && s % 60 === 0) return `${s / 60} min`;
	return `${s}s`;
}

function dayKey(ms: number, timeZone: string | undefined): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(new Date(ms));
}

/** The reading's time on the reader's clock, with its zone, and its date when it is not today. */
export function readingTime(
	at: number,
	now: number,
	opts: { seconds: boolean; timeZone?: string; locale?: string }
): string {
	const sameDay = dayKey(at, opts.timeZone) === dayKey(now, opts.timeZone);
	const sameYear = dayKey(at, opts.timeZone).slice(0, 4) === dayKey(now, opts.timeZone).slice(0, 4);
	return new Intl.DateTimeFormat(opts.locale, {
		timeZone: opts.timeZone,
		...(sameDay ? {} : { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }),
		hour: 'numeric',
		minute: '2-digit',
		...(opts.seconds ? { second: '2-digit' } : {}),
		timeZoneName: 'short'
	}).format(new Date(at));
}

/** "Wed, Nov 4" for a `YYYY-MM-DD` session date; the year when it is not the reader's. */
function sessionDate(date: string, now: number, locale: string | undefined, timeZone: string | undefined): string | undefined {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	if (!m) return undefined;
	// Noon UTC, formatted in UTC: a calendar date, not an instant, so no zone may move it.
	const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
	const sameYear = m[1] === dayKey(now, timeZone).slice(0, 4);
	return new Intl.DateTimeFormat(locale, {
		timeZone: 'UTC',
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		...(sameYear ? {} : { year: 'numeric' })
	}).format(d);
}

export function priceStamp(input: StampInput): PriceStamp | undefined {
	const { at, now, basis, closeDate, refreshMs, timeZone, locale } = input;
	if (at === undefined || !Number.isFinite(at)) return undefined;

	if (basis === 'close') {
		const read = readingTime(at, now, { seconds: false, timeZone, locale });
		const day = closeDate ? sessionDate(closeDate, now, locale, timeZone) : undefined;
		return day
			? {
					text: `Close · ${day}`,
					title: `The last regular-session close, ${day}; read ${read}. It is not repriced until the next session opens.`
				}
			: {
					text: `Close · as of ${read}`,
					title: `The last regular-session close, read ${read}. It is not repriced until the next session opens.`
				};
	}

	const cadence = refreshMs !== undefined && Number.isFinite(refreshMs) && refreshMs > 0 ? refreshMs : undefined;
	const time = readingTime(at, now, { seconds: cadence !== undefined && cadence < 60_000, timeZone, locale });
	if (cadence === undefined) {
		return { text: `As of ${time}`, title: `Price read ${time}.` };
	}
	const every = intervalWords(cadence);
	return {
		text: `As of ${time} · refreshes every ${every}`,
		title: `Price read ${time}. This name is repriced every ${every} during the session.`
	};
}
