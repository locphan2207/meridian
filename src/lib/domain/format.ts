/**
 * Formatting helpers. Pure functions, no Svelte — unit-testable on their own.
 *
 * The one rule that matters everywhere: negative numbers use a real minus sign
 * (U+2212), never a hyphen. It aligns with digits in a tabular font; a hyphen
 * does not.
 */

export const MINUS = '−';

/** Fixed-decimal number with thousands separators. 1234.5 -> "1,234.50" */
export function num(value: number, decimals = 2): string {
	return value.toLocaleString('en-US', {
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals
	});
}

/** Signed percentage, always with an explicit sign. 2.36 -> "+2.36%" */
export function pct(value: number, decimals = 2): string {
	return `${value >= 0 ? '+' : MINUS}${Math.abs(value).toFixed(decimals)}%`;
}

/** Signed absolute change. -4.28 -> "−4.28" */
export function signed(value: number, decimals = 2): string {
	return `${value >= 0 ? '+' : MINUS}${num(Math.abs(value), decimals)}`;
}

export function direction(value: number): 'up' | 'down' {
	return value >= 0 ? 'up' : 'down';
}

/**
 * Which way a price moved against the *print before it*, or nothing if it did
 * not move — what the tick flash is coloured from.
 *
 * Deliberately not `direction()`. That one takes the day's move and always
 * answers, because a flat day is still a day and the change reads as `+0.00%`
 * in the up colour. This one has a third answer and needs it: a poll that comes
 * back with the same price must produce no flash at all, and neither must the
 * first snapshot for a symbol — going from nothing to a price is the skeleton
 * resolving, not a tick, and flashing it would colour every row green on load.
 *
 * Both of those are the `undefined` case, which is why `prev` is optional
 * rather than the caller being trusted to check. It is also why this compares
 * against the previous price rather than `prevClose`: the day move is a
 * different statement, already shown beside the price and already coloured.
 */
export function tickDirection(
	prev: number | undefined,
	next: number | undefined
): 'up' | 'down' | undefined {
	if (prev === undefined || next === undefined || next === prev) return undefined;
	return next > prev ? 'up' : 'down';
}

export function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * How long ago something was published, in the shape the news items already
 * use: "41m", "1h 12m", "3d". Timestamps off the wire are absolute; every
 * place they're shown wants the age instead.
 */
export function ago(at: number, now: number = Date.now()): string {
	const elapsed = Math.max(0, now - at);
	if (elapsed < MINUTE) return 'now';
	if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`;

	if (elapsed < DAY) {
		const hours = Math.floor(elapsed / HOUR);
		const minutes = Math.floor((elapsed % HOUR) / MINUTE);
		return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
	}

	return `${Math.floor(elapsed / DAY)}d`;
}

/** An instant on the reader's calendar and clock. */
export interface ReaderClock {
	/** `YYYY-MM-DD` on the reader's calendar. */
	date: string;
	/** `HH:MM`, 24-hour, on the reader's clock. */
	time: string;
	/** Minutes after the reader's midnight. */
	minutes: number;
	/** The zone's short name as the browser words it: `PST`, `EST`, `GMT+9`. */
	zone: string;
}

const READER_CLOCKS = new Map<string, Intl.DateTimeFormat>();

/**
 * An instant as the reader's own clock reads it (owner, 6 November 2026:
 * every time of day on screen follows the browser's time zone).
 *
 * Display only. Which session a bar belongs to, where the session opens and
 * closes and what date a session carries are New York's and stay computed on
 * New York's clock (`intraday.ts` `easternOf`); this is what a reader is
 * *shown* of an instant once that is decided. `timeZone` is for tests — the
 * page passes none, and the browser's zone is used.
 */
export function readerClock(ms: number, timeZone?: string): ReaderClock {
	const key = timeZone ?? '';
	let f = READER_CLOCKS.get(key);
	if (!f) {
		f = new Intl.DateTimeFormat('en-US', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
			timeZoneName: 'short'
		});
		READER_CLOCKS.set(key, f);
	}
	const p: Record<string, string> = {};
	for (const part of f.formatToParts(new Date(ms))) p[part.type] = part.value;
	const hour = Number(p.hour) % 24;
	const minute = Number(p.minute);
	const pad = (n: number) => String(n).padStart(2, '0');
	return {
		date: `${p.year}-${p.month}-${p.day}`,
		time: `${pad(hour)}:${pad(minute)}`,
		minutes: hour * 60 + minute,
		zone: p.timeZoneName ?? ''
	};
}

/**
 * The time a slow-tier price was read, on the reader's clock: "10:35".
 *
 * The price store reprices about a thousand names every twenty seconds and
 * the other four thousand every five minutes (`domain/priceStore.ts`). A
 * watchlist name in the slow tier is not promoted (owner, November 2026), so
 * its price can be minutes old beside rows that are seconds old, and the rail
 * says so with the time rather than leaving the two looking alike. A fast-tier
 * price, or one with no tier (read once, outside the store), has no label: it
 * is as current as the feed's own cadence.
 *
 * The browser's zone, not New York's (owner, November 2026: "don't always show
 * ET") — this is when a price was taken, not when a session is scheduled. The
 * zone's name is in the row's title (`priceStamp`'s `readingTime`); the row
 * itself has room for the 24-hour figure alone. `timeZone` is for tests.
 */
export function slowPriceTime(
	tier: 'fast' | 'slow' | undefined,
	at: number | undefined,
	timeZone?: string
): string | undefined {
	if (tier !== 'slow' || at === undefined || !Number.isFinite(at)) return undefined;
	return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
		new Date(at)
	);
}

/**
 * A length of time, in the largest unit that keeps it short: "20m", "9h",
 * "5d", "13mo", "3y". For the window a sample covers, which runs from minutes
 * for the busiest names — ninety messages on SPY span about twenty — to years
 * for one nobody posts about. "last 25677h" is a number nobody reads as three
 * years, and "last 0h" is not a window at all.
 */
export function duration(hours: number): string {
	const minutes = Math.round(hours * 60);
	if (minutes < 60) return `${Math.max(1, minutes)}m`;
	if (hours < 48) return `${Math.round(hours)}h`;
	const days = hours / 24;
	if (days < 60) return `${Math.round(days)}d`;
	const months = days / (365.25 / 12);
	if (months < 24) return `${Math.round(months)}mo`;
	return `${Math.round(months / 12)}y`;
}

/**
 * Where the last price sits inside the 52-week range, as a percentage.
 * Clamped to 3–97 so the marker dot never clips off either end of its track.
 */
export function rangePosition(px: number, lo: number, hi: number): number {
	const span = hi - lo || 1;
	return clamp(((px - lo) / span) * 100, 3, 97);
}

/**
 * What is written where there is no value.
 *
 * It means one thing only: **we asked and there is none.** A fund has no P/E, a
 * name with no listed options has no implied volatility, a listing younger than
 * a year has no 52-week low. It does *not* mean "still loading" — that is a
 * skeleton, and conflating the two tells a reader either to keep waiting for
 * something that will never arrive, or to stop waiting for something that will.
 */
export const NONE = '—';

/* ---- Absent-safe wrappers ----------------------------------------------- */

/*
 * Every figure on screen is optional now, because every upstream is allowed to
 * have no answer. Without these, each call site grows its own
 * `x === undefined ? NONE : num(x)` and they drift: some check `null`, some
 * check `NaN`, some print `0`. One wrapper per formatter keeps the absent case
 * identical everywhere it appears.
 */

/** `num`, or a dash. Also catches `NaN`, which a division upstream can produce. */
export function numOr(value: number | undefined | null, decimals = 2): string {
	if (value === undefined || value === null || !Number.isFinite(value)) return NONE;
	return num(value, decimals);
}

/** `pct`, or a dash. */
export function pctOr(value: number | undefined | null, decimals = 2): string {
	if (value === undefined || value === null || !Number.isFinite(value)) return NONE;
	return pct(value, decimals);
}

/** `signed`, or a dash. */
export function signedOr(value: number | undefined | null, decimals = 2): string {
	if (value === undefined || value === null || !Number.isFinite(value)) return NONE;
	return signed(value, decimals);
}

/**
 * A volatility, from the fraction every source quotes it as to the percent
 * every screen shows it as. `0.2346` -> `23.5%`.
 *
 * Its own function because the conversion is the entire bug surface: implied
 * vol arrives as a fraction, realised vol is computed as a fraction, and both
 * are displayed as percentages. A call site that forgets the ×100 renders
 * `0.23%` for a 23% volatility — a plausible-looking number that is wrong.
 */
export function volPct(fraction: number | undefined | null, decimals = 1): string {
	if (fraction === undefined || fraction === null || !Number.isFinite(fraction)) return NONE;
	return `${(fraction * 100).toFixed(decimals)}%`;
}

/**
 * A market cap or other large currency figure: `4.57T`, `273.1B`, `812.0M`.
 *
 * **Takes whole currency units** — `4572794419400` — which is what Meridian's
 * own API returns. See the note on `marketCap` below: that one takes millions,
 * the two differ by a factor of a million, and both produce plausible output.
 */
export function cap(units: number | undefined | null): string {
	if (units === undefined || units === null || !Number.isFinite(units) || units <= 0) return NONE;
	if (units >= 1e12) return `${(units / 1e12).toFixed(2)}T`;
	if (units >= 1e9) return `${(units / 1e9).toFixed(1)}B`;
	if (units >= 1e6) return `${(units / 1e6).toFixed(1)}M`;
	return num(units, 0);
}

/**
 * A statement line in whole dollars: `$64.6B`, `$836M`, `−$1.1B`.
 *
 * Unlike `cap`, signed and never a dash for a negative: an operating loss is a
 * figure, and the minus is the reading. Millions are whole because a line of
 * an income statement is not read to the hundred thousand.
 */
export function usd(value: number | undefined | null): string {
	if (value === undefined || value === null || !Number.isFinite(value)) return NONE;
	const sign = value < 0 ? MINUS : '';
	const a = Math.abs(value);
	if (a >= 1e12) return `${sign}$${(a / 1e12).toFixed(2)}T`;
	if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(1)}B`;
	if (a >= 1e6) return `${sign}$${Math.round(a / 1e6)}M`;
	return `${sign}$${num(a, 0)}`;
}

/** A share count in whole shares: `59.4M`, `1.20B`. Same unit note as `cap`. */
export function shares(count: number | undefined | null): string {
	if (count === undefined || count === null || !Number.isFinite(count) || count <= 0) return NONE;
	if (count >= 1e9) return `${(count / 1e9).toFixed(2)}B`;
	if (count >= 1e6) return `${(count / 1e6).toFixed(1)}M`;
	if (count >= 1e3) return `${(count / 1e3).toFixed(1)}K`;
	return num(count, 0);
}

/**
 * A market cap in the shape the rest of the app already writes it: `4.41T`,
 * `273.1B`, `812.0M`.
 *
 * **Takes millions**, because that is the unit the provider reports in and
 * converting at the call site is how a market cap ends up a million times off.
 */
export function marketCap(millions: number): string {
	if (!Number.isFinite(millions) || millions <= 0) return NONE;
	if (millions >= 1e6) return `${(millions / 1e6).toFixed(2)}T`;
	if (millions >= 1e3) return `${(millions / 1e3).toFixed(1)}B`;
	return `${millions.toFixed(1)}M`;
}

/** A share count, also in millions in and `182.4M` out. */
export function shareVolume(millions: number): string {
	if (!Number.isFinite(millions) || millions <= 0) return NONE;
	if (millions >= 1e3) return `${(millions / 1e3).toFixed(2)}B`;
	return `${millions.toFixed(1)}M`;
}

/** A dividend yield already in percent. Nothing paid reads as a dash, not 0%. */
export function yieldPct(percent: number | undefined): string {
	if (percent === undefined || !Number.isFinite(percent) || percent <= 0) return NONE;
	return `${percent.toFixed(2)}%`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * `2026-08-27` -> `Aug 27`, matching the earnings dates already in the dataset.
 *
 * Split rather than parsed. `new Date('2026-08-27')` is midnight *UTC*, so
 * formatting it anywhere west of Greenwich renders the day before — which for a
 * date this is only ever displayed as would be a silent off-by-one.
 */
export function monthDay(isoDate: string): string {
	const [y, m, d] = (isoDate ?? '').split('-').map(Number);
	if (!y || !m || !d || m < 1 || m > 12) return NONE;
	return `${MONTHS[m - 1]} ${String(d).padStart(2, '0')}`;
}

/**
 * `2026-08-27` -> `Aug 27 2026`.
 *
 * The year-carrying sibling of `monthDay`, for the one place a date is read
 * against other dates rather than on its own: the earnings table spans four
 * quarters and therefore two calendar years, and `Feb 20` above `Nov 19` sorts
 * the wrong way in a reader's head without the year to separate them. The next
 * *scheduled* report keeps `monthDay` — it is at most a quarter out, so the
 * year is never in question there.
 *
 * Split rather than parsed, for the reason `monthDay` gives: `new Date()` on a
 * bare ISO date is midnight UTC and renders the previous day west of Greenwich.
 */
export function monthDayYear(isoDate: string): string {
	const [y, m, d] = (isoDate ?? '').split('-').map(Number);
	if (!y || !m || !d || m < 1 || m > 12) return NONE;
	return `${MONTHS[m - 1]} ${String(d).padStart(2, '0')} ${y}`;
}
