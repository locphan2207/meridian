/**
 * Somewhere to keep chatter that the upstreams do not keep themselves.
 *
 * ApeWisdom and Tradestie both answer one question — *what is happening now* —
 * and neither carries a usable archive. That is the gap this port exists to
 * fill, and it is the only reason the app has a market-data database at all:
 * every other figure on screen is fetched, cached and thrown away, because
 * every other upstream will answer for the past when asked.
 *
 * ## This is not the accounts store, and must not become it
 *
 * `server/accounts/` holds one person's private data and is the only code in
 * the repository allowed to read a credential. What is behind this port is the
 * opposite: public, shared, identical for every visitor, and safe to serve to
 * anyone. They share a Firestore project and nothing else — no types, no
 * driver, no code path. Keeping them apart is what keeps "the accounts layer is
 * the only thing that can read private data" a true sentence rather than an
 * aspiration.
 *
 * ## Why the memory driver is allowed in production here
 *
 * `accounts/config.ts` refuses to start under `NODE_ENV=production` on its
 * in-memory driver, because a deployment that accepts sign-ups and loses them
 * is a failure a *user* discovers. This port makes the opposite call
 * deliberately: with no database configured, the social panel shows the live
 * snapshot and reports that it has no history. Nothing is lost, because nothing
 * here was ever the user's. That is the "degrade honestly" rule, and it is why
 * a fresh clone still runs `npm run dev` with no Google Cloud project — the
 * property the market half of this app has always had.
 */

import type {
	CongressLedger,
	MemberDoc,
	MemberYearPack,
	MonthPack,
	StoredFiling
} from '$lib/domain/congressArchive';
import type { RecentRequest, SessionPack } from '$lib/domain/intraday';
import type { CompanyNews, NewsCursor, SlotPack } from '$lib/domain/newsArchive';
import type { ColumnTable } from '$lib/domain/screenColumns';
import type { ScrapeHeader, ScrapePart } from '$lib/domain/scrape';
import type { SocialPoint, SocialSnapshot } from '$lib/domain/social';
import type { Split } from '$lib/domain/splits';

/** One name's series, plus what the store can say about its completeness. */
export interface StoredSeries {
	symbol: string;
	/** Hourly, oldest first. Empty when nothing has been collected for the name. */
	points: SocialPoint[];
}

export interface SocialHistory {
	/** Human-readable driver name, logged once at startup. */
	readonly name: string;

	/**
	 * Whether this driver keeps anything across a restart.
	 *
	 * Reported rather than inferred, because the API has to tell the client
	 * which of two very different things an empty series means: "nothing has
	 * been collected yet" or "this deployment does not collect".
	 */
	readonly durable: boolean;

	/** The most recent hourly snapshot, or `null` before the first ingest. */
	latest(): Promise<SocialSnapshot | null>;

	/**
	 * Stores a snapshot under its hour.
	 *
	 * Keyed by hour rather than appended, so re-running an ingest for an hour
	 * already collected overwrites instead of duplicating. A scheduler retrying
	 * a request whose response was lost is ordinary, and idempotence is what
	 * makes that a no-op rather than a corrupted series.
	 */
	putSnapshot(snapshot: SocialSnapshot): Promise<void>;

	/** One name's stored history, oldest first. */
	series(symbol: string): Promise<StoredSeries>;

	/**
	 * Appends one hour's point to many names at once.
	 *
	 * Plural because the caller always has the whole snapshot in hand, and one
	 * batched write of eighty names is the difference between a viable write
	 * budget and an unviable one.
	 */
	putPoints(at: number, rows: { symbol: string; point: SocialPoint }[]): Promise<void>;

	/**
	 * Drops snapshots older than `before`. Returns how many went.
	 *
	 * Bounded by the driver so that a long-paused scheduler resuming does not
	 * spend an entire day's write allowance catching up on deletions.
	 */
	prune(before: number): Promise<number>;
}

/* ---- News coverage ------------------------------------------------------ */

/**
 * GDELT coverage, the second thing this store keeps.
 *
 * The same stance as the chatter history, for a different reason: GDELT
 * *does* keep an archive, but the only per-company way into it is a search
 * API that allows about one request every five seconds per address. So the
 * scheduled run reads each 15-minute file once and this port holds what it
 * found — public, shared, identical for everyone, and never anyone's private
 * data. Shapes and rules are in `domain/newsArchive.ts`.
 *
 * Every write is a merge. A driver reads what a document holds, upserts the
 * incoming items into it by key and writes the result; it never replaces a
 * document wholesale, so a re-run or an overlapping run cannot lose an item.
 */
export interface NewsHistory {
	readonly name: string;
	/** As `SocialHistory.durable`: whether an empty answer means "none yet" or "never kept". */
	readonly durable: boolean;

	/** The last run's cursor, or `null` before the first. */
	cursor(): Promise<NewsCursor | null>;
	/** Written last in a run, after everything it describes. */
	putCursor(cursor: NewsCursor): Promise<void>;

	/** Merges one slot's articles into its pack. */
	mergeSlot(pack: SlotPack): Promise<void>;

	/**
	 * Merges each company's new items into its document — one write per
	 * company, however many share classes it has.
	 */
	mergeCompanies(incoming: Omit<CompanyNews, 'expireAt'>[], now: number): Promise<void>;

	/** One company's document, or `null` when nothing has been stored for it. */
	company(companyId: string): Promise<CompanyNews | null>;
}

/* ---- Intraday sessions --------------------------------------------------- */

/**
 * The regular sessions behind the `5D` chart, the third thing this store
 * keeps.
 *
 * The chatter history's reason again: Nasdaq's chart feed serves one session
 * of minute prices and keeps nothing older, so a session has to be stored
 * when it closes or it is gone. One document per session holds the whole
 * population (`domain/intraday.ts` has the shape and the measurements) —
 * public prices, identical for everyone.
 *
 * Beside it, one small document: the names readers asked the chart for
 * recently, and the day they last did — nothing about who. It is how a name
 * outside the index gets collected once someone opens it. It is written from
 * `/api/bars` requests, never from an account or a watchlist; this port has no
 * way to read either.
 */
export interface IntradayHistory {
	readonly name: string;
	/** As `SocialHistory.durable`: whether an empty answer means "none yet" or "never kept". */
	readonly durable: boolean;

	/** The newest `limit` stored sessions still inside retention, newest first. */
	latest(limit: number): Promise<SessionPack[]>;

	/** One session, or `null` when nothing is stored for that date. */
	session(date: string): Promise<SessionPack | null>;

	/**
	 * Merges a run's session into the stored one (`mergeSession`) and returns
	 * the result with the size of what was written, in bytes. One write.
	 */
	mergeSession(pack: SessionPack): Promise<{ pack: SessionPack; bytes: number }>;

	/** The recently requested names, newest first. */
	recent(): Promise<RecentRequest[]>;

	/** Folds newly requested names into the list (`noteRecent`). One write. */
	noteRecent(incoming: RecentRequest[], today: string): Promise<void>;
}

/* ---- Congressional trades ---------------------------------------------- */

/**
 * The House's periodic transaction reports, the fourth thing this store
 * keeps.
 *
 * Stored for the news coverage's kind of reason: the Clerk publishes a
 * yearly index and one PDF per filing, and nothing answers per member or per
 * ticker, so a feed read live would be dozens of PDFs behind every page view.
 * The scheduled run reads each filing once (`server/congressIngest.ts`); the
 * documents and every rule about them are in `domain/congressArchive.ts`.
 * Public filings, identical for everyone — never anyone's private data.
 *
 * Reads answer `null` for a document past its `expireAt`, since Firestore's
 * TTL can lag a day. Writes are wholesale: a pack is rebuilt in the domain
 * from the filings a run touched, so the driver stores what it is handed.
 * A run writes its filings, then its packs, then the ledger — and the ledger
 * last, so a run that dies part-way is read again and overwrites itself.
 */
export interface CongressHistory {
	readonly name: string;
	/** As `SocialHistory.durable`: whether an empty answer means "none yet" or "never kept". */
	readonly durable: boolean;

	/** The cursor, or `null` before the first run. */
	ledger(): Promise<CongressLedger | null>;
	/** Written last in a run, after everything it describes. One write. */
	putLedger(ledger: CongressLedger): Promise<void>;

	filing(id: string): Promise<StoredFiling | null>;
	month(month: string): Promise<MonthPack | null>;
	memberYear(member: string, year: number): Promise<MemberYearPack | null>;
	member(id: string): Promise<MemberDoc | null>;

	/** One write per filing. */
	putFilings(filings: readonly StoredFiling[]): Promise<void>;
	/** One write per pack. */
	putPacks(packs: {
		months: readonly MonthPack[];
		memberYears: readonly MemberYearPack[];
		members: readonly MemberDoc[];
	}): Promise<void>;
}

/* ---- Screener columns ---------------------------------------------------- */

/**
 * The screener's per-company columns, the fifth thing this store keeps — and
 * the one kept for a different reason. Nasdaq answers for them whenever
 * asked; what does not survive is the hour it takes the warmer
 * (`server/screen.ts`) to ask for every listing over its floor. So the table
 * is written here after each pass and read once when a process starts, to put
 * the columns back on screen while the first pass runs. Memory stays the
 * working copy; this is its backup, and no request reads it.
 *
 * Public figures, identical for everyone. The shape — one packed document,
 * split only near Firestore's ceiling, each row with its own read time — and
 * the seven-day limit applied on load are in `domain/screenColumns.ts`.
 */
export interface ScreenColumnsHistory {
	readonly name: string;
	/** As `SocialHistory.durable`: whether a saved table outlives this process. */
	readonly durable: boolean;

	/** The saved table as of `now`, its old rows dropped; `null` when there is none to use. */
	load(now: number): Promise<ColumnTable | null>;

	/**
	 * Replaces the saved table wholesale, and answers how many documents and
	 * bytes that took. One write a document, normally one.
	 */
	save(table: ColumnTable): Promise<{ parts: number; bytes: number }>;
}

/* ---- The daily scrape ---------------------------------------------------- */

/**
 * The daily scrape's latest run, the sixth thing this store keeps: each
 * target's results packed in parts and a header written last
 * (`domain/scrape.ts` has the shape). Only the latest run is kept and it is
 * overwritten in place (owner, 6 November 2026), so there is no TTL. Stored
 * because a page keeps no record of what it said this morning.
 *
 * One read: `latest`, the header and the parts it names, which
 * `server/shortFloat.ts` loads into memory on start and after each run —
 * never on a request.
 */
export interface ScrapeRunsHistory {
	readonly name: string;
	/** As `SocialHistory.durable`. */
	readonly durable: boolean;

	/** Writes one part, replacing whatever that part held. */
	putPart(part: ScrapePart): Promise<void>;

	/** Writes a target's header, last, once its parts are written. */
	putHeader(header: ScrapeHeader): Promise<void>;

	/** Deletes a target's parts numbered `from` and above: a longer earlier run's tail. */
	deletePartsFrom(targetId: string, from: number): Promise<void>;

	/**
	 * A target's header and the parts it names, `0 … parts − 1`, each `null`
	 * where no such document exists; `header` is `null` before any run.
	 * Whether they make a whole run is `completeRun`'s question
	 * (`domain/finvizShort.ts`). Two reads: the header, then its parts in one.
	 */
	latest(targetId: string): Promise<{ header: ScrapeHeader | null; parts: (ScrapePart | null)[] }>;
}

/* ---- Splits ------------------------------------------------------------- */

/**
 * The splits Nasdaq's calendar listed, kept `SPLIT_KEEP_DAYS` after each took
 * effect (`domain/splits.ts`), the seventh thing this store keeps. Stored
 * because the calendar forgets a split the day after it takes effect, while
 * the stored intraday sessions from before it live ten days more and are read
 * in new shares only while the split is known.
 *
 * One document, `splits/recent`, overwritten when the kept set changes —
 * about once a day — and read once an hour. No TTL: one overwritten
 * document has nothing to accumulate, and `mergeSplits` drops what has aged
 * out. Public facts, identical for everyone.
 */
export interface SplitsHistory {
	readonly name: string;
	/** As `SocialHistory.durable`. */
	readonly durable: boolean;

	/** The kept splits; empty before any were written. */
	load(): Promise<Split[]>;

	/** Replaces the kept splits wholesale. */
	save(splits: readonly Split[]): Promise<void>;
}
