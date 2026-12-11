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
 *   When it is the market's own last session (`marketClose`, the overview's
 *   `lastSession`) it describes the market rather than the name, and the top
 *   bar said it once beside the session word (owner, 6 November 2026) until
 *   the owner removed that date on 8 November 2026, because a weekend reader
 *   took the last session's date for today's. The stamp is still marked
 *   `market`, and the header does not draw it at any width, so the market's
 *   own close is dated by the map's, the movers' and the screener's
 *   eyebrows, not on the terminal. A name whose close is another
 *   session's (it did not trade, its
 *   price is stale) keeps its own "Close · <date>" at every width, so
 *   provenance is never lost.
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
	/** The market's last completed session, `YYYY-MM-DD` (`ApiOverview.lastSession`), when known. */
	marketClose?: string;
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
	/**
	 * The stamp says only the whole market's last close, which the header does
	 * not draw (the top bar's copy of it was removed, 8 November 2026).
	 */
	market?: boolean;
	/**
	 * The time of day inside `text`, verbatim, when the line has one — so the
	 * header can set the time in the measure's face and the words around it
	 * in the UI's (#198). See `stampParts`.
	 */
	time?: string;
}

/**
 * `text` cut around its time: the words before, the time, the words after.
 * No `time`, or one the text does not contain, is the whole text before.
 */
export function stampParts(stamp: Pick<PriceStamp, 'text' | 'time'>): { before: string; time?: string; after: string } {
	const at = stamp.time ? stamp.text.indexOf(stamp.time) : -1;
	if (!stamp.time || at < 0) return { before: stamp.text, after: '' };
	return { before: stamp.text.slice(0, at), time: stamp.time, after: stamp.text.slice(at + stamp.time.length) };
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
	const { at, now, basis, closeDate, marketClose, refreshMs, timeZone, locale } = input;
	if (at === undefined || !Number.isFinite(at)) return undefined;

	if (basis === 'close') {
		const read = readingTime(at, now, { seconds: false, timeZone, locale });
		const day = closeDate ? sessionDate(closeDate, now, locale, timeZone) : undefined;
		return day
			? {
					text: `Close · ${day}`,
					title: `The last regular-session close, ${day}; read ${read}. It is not repriced until the next session opens.`,
					...(marketClose !== undefined && marketClose === closeDate ? { market: true } : {})
				}
			: {
					text: `Close · as of ${read}`,
					title: `The last regular-session close, read ${read}. It is not repriced until the next session opens.`
				};
	}

	const cadence = refreshMs !== undefined && Number.isFinite(refreshMs) && refreshMs > 0 ? refreshMs : undefined;
	const time = readingTime(at, now, { seconds: cadence !== undefined && cadence < 60_000, timeZone, locale });
	if (cadence === undefined) {
		return { text: `As of ${time}`, title: `Price read ${time}.`, time };
	}
	const every = intervalWords(cadence);
	return {
		text: `As of ${time} · refreshes every ${every}`,
		title: `Price read ${time}. This name is repriced every ${every} during the session.`,
		time
	};
}

/* ---- The extended-hours print ------------------------------------------ */

export interface ExtendedStampInput {
	session: 'pre' | 'post' | 'night';
	/** When the print traded, epoch ms (`ApiExtended.tradedAt`). Never when it was fetched. */
	tradedAt: number | undefined;
	now: number;
	/** How long the server holds a read of the print (`ApiExtended.refreshMs`). */
	refreshMs?: number;
	/** How often the page asks for it again. */
	pollMs?: number;
	timeZone?: string;
	locale?: string;
}

const positiveMs = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n) && n > 0;

/**
 * The words after the pre-market, after-hours or overnight price: when it
 * traded, and how often it is re-read — "7:19 PM PST · refreshes every 1 min".
 *
 * **The overnight print** (`night`, Nasdaq's Night Session, 21:00–04:00 ET;
 * owner, 11 December 2026) is the quote page's, or else the chart read's
 * newest night minute (`domain/extendedPrint` `pickNightPrint`) — there is no
 * delayed table at night — so its title names the quote: "Last overnight
 * trade 1:28 AM EST, from Nasdaq's quote. Re-read every 30s." Its cadence is
 * the same slower-of-two rule: the quote read's 30-second hold against the
 * page's 20 seconds.
 *
 * Outside the session the headline is the regular close and its stamp names
 * the close's session, so this print is the one price on the terminal that
 * moves, and it says how current it is beside itself, in the headline stamp's
 * voice (owner, 6 November 2026).
 *
 * - **The time is the trade's**, on the reader's clock: the newer of Nasdaq's
 *   delayed trades table (a quarter-hour behind) and its chart read's last
 *   minute (about one behind), whichever the server chose
 *   (`domain/extendedPrint`; owner, 9 November 2026) — how far behind the wall
 *   clock it is, is exactly what a reader should be able to see. With no
 *   `tradedAt` there is no time — never `at`, which is only when we asked,
 *   and the server sends no price without one.
 * - **The cadence is the slower of the two clocks a new print has to pass**:
 *   the server holds each read for `refreshMs` and the page re-asks every
 *   `pollMs`. Asking every 20 seconds against a one-minute hold refreshes
 *   once a minute, and the line says the minute.
 * - Neither known: nothing.
 *
 * Minutes, not seconds: the trade time is a market fact that moves when a
 * trade lands, not a reading clock.
 */
export function extendedStamp(input: ExtendedStampInput): PriceStamp | undefined {
	const { session, tradedAt, now, refreshMs, pollMs, timeZone, locale } = input;
	const label = session === 'pre' ? 'pre-market' : session === 'night' ? 'overnight' : 'after-hours';
	const source = session === 'night' ? "Nasdaq's quote" : "Nasdaq's delayed extended-hours tape";
	const time =
		tradedAt !== undefined && Number.isFinite(tradedAt)
			? readingTime(tradedAt, now, { seconds: false, timeZone, locale })
			: undefined;
	const clocks = [refreshMs, pollMs].filter(positiveMs);
	const every = clocks.length ? intervalWords(Math.max(...clocks)) : undefined;

	if (time && every) {
		return {
			text: `${time} · refreshes every ${every}`,
			title: `Last ${label} trade ${time}, from ${source}. Re-read every ${every}.`,
			time
		};
	}
	if (time) return { text: time, title: `Last ${label} trade ${time}, from ${source}.`, time };
	if (every) {
		return {
			text: `refreshes every ${every}`,
			title: `The ${label} price, re-read every ${every}. Nasdaq did not date its trade.`
		};
	}
	return undefined;
}

/**
 * The extended print's stamp for the `as-of` line it shares with the headline's
 * own stamp, with the session it belongs to. Away from the print it describes,
 * the bare time would read as the headline's, so the line marks it — with an
 * icon the component draws from `session` (a moon, a sunrise; owner, 7 November
 * 2026; stars for the overnight print, owner, 11 December 2026), not with the
 * words, which the icon carries as its name. The text is the bare stamp:
 * "7:19 PM PST · refreshes every 1 min", "1:28 AM EST · refreshes every 30s".
 */
export function extendedAsOf(
	session: 'pre' | 'post' | 'night',
	stamp: PriceStamp
): PriceStamp & { session: 'pre' | 'post' | 'night' } {
	return { session, text: stamp.text, title: stamp.title, ...(stamp.time ? { time: stamp.time } : {}) };
}
