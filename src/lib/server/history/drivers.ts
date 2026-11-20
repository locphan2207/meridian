/**
 * Which history driver this process runs on, decided once.
 *
 * The same shape as `accounts/drivers.ts`, and the same reason for the startup
 * log line: whether chatter history survives a restart is invisible from the
 * outside — the social panel renders either way — so the process says which it
 * is rather than leaving it to be discovered from a chart that never grows past
 * an hour.
 *
 * The difference from accounts is what the memory case *means*. There, memory
 * in production is a refusal. Here it is a supported deployment: no database,
 * no cron, live snapshot only, no history. That is a smaller product, not a
 * broken one, and it is what a fresh clone gets.
 */

import { historyConfig } from './config';
import { firestoreHistory } from './store-firestore';
import { memoryHistory } from './store-memory';
import { firestoreNews } from './news-firestore';
import { memoryNews } from './news-memory';
import { firestoreIntraday } from './intraday-firestore';
import { memoryIntraday } from './intraday-memory';
import { firestoreCongress } from './congress-firestore';
import { memoryCongress } from './congress-memory';
import { firestoreScreenColumns } from './screen-firestore';
import { memoryScreenColumns } from './screen-memory';
import { firestoreSplits, memorySplits } from './splits-store';
import { firestoreScrapeRuns } from './scrape-firestore';
import { memoryScrapeRuns } from './scrape-memory';
import type {
	CongressHistory,
	IntradayHistory,
	NewsHistory,
	ScrapeRunsHistory,
	ScreenColumnsHistory,
	SplitsHistory,
	SocialHistory
} from './ports';

let store: SocialHistory | undefined;

export function socialHistory(): SocialHistory {
	if (store) return store;

	const config = historyConfig();
	store = config.driver === 'firestore' ? firestoreHistory() : memoryHistory();

	if (config.driver === 'memory') {
		console.warn(
			'[meridian] social history is in-memory: the chatter series resets when this process stops. ' +
				'Set GOOGLE_CLOUD_PROJECT to keep it in Firestore.'
		);
	} else {
		console.info(
			`[meridian] social history on ${store.name}, project ${config.projectId}, ` +
				`${config.retentionDays}d retention`
		);
	}

	return store;
}

/**
 * Test seam: installs a store directly.
 *
 * Tests use this rather than environment variables so two suites can each hold
 * an isolated history in one process with no reset step between them.
 */
export function setSocialHistory(next: SocialHistory | undefined): void {
	store = next;
}

let news: NewsHistory | undefined;

/**
 * The news coverage store, on the same driver as the chatter history.
 *
 * One decision for both because they are one database: a deployment that
 * keeps chatter history keeps news coverage, and a fresh clone keeps neither.
 * With memory, the News tab shows Nasdaq's articles only — a smaller product,
 * not a broken one.
 */
export function newsHistory(): NewsHistory {
	if (news) return news;

	const config = historyConfig();
	news = config.driver === 'firestore' ? firestoreNews() : memoryNews();

	if (config.driver === 'memory') {
		console.warn(
			'[meridian] news coverage is in-memory: GDELT headlines reset when this process stops. ' +
				'Set GOOGLE_CLOUD_PROJECT to keep them in Firestore.'
		);
	}

	return news;
}

/** Test seam, as `setSocialHistory`. */
export function setNewsHistory(next: NewsHistory | undefined): void {
	news = next;
}

let intraday: IntradayHistory | undefined;

/**
 * The intraday sessions behind `5D`, on the same driver as the other two, for
 * the same reason: one database. With memory, `5D` is five daily closes and
 * says this deployment does not keep intraday history.
 */
export function intradayHistory(): IntradayHistory {
	if (intraday) return intraday;

	const config = historyConfig();
	intraday = config.driver === 'firestore' ? firestoreIntraday() : memoryIntraday();

	if (config.driver === 'memory') {
		console.warn(
			'[meridian] intraday sessions are in-memory: 5D draws daily closes. ' +
				'Set GOOGLE_CLOUD_PROJECT to keep sessions in Firestore.'
		);
	}

	return intraday;
}

/** Test seam, as `setSocialHistory`. */
export function setIntradayHistory(next: IntradayHistory | undefined): void {
	intraday = next;
}

let congress: CongressHistory | undefined;

/**
 * Congressional trades, on the same driver as the other three, for the same
 * reason: one database. With memory, the Politicians tab will say this
 * deployment does not collect filings — `durable: false` — and nothing a
 * reader owned is lost.
 */
export function congressHistory(): CongressHistory {
	if (congress) return congress;

	const config = historyConfig();
	congress = config.driver === 'firestore' ? firestoreCongress() : memoryCongress();

	if (config.driver === 'memory') {
		console.warn(
			'[meridian] congressional filings are in-memory: they reset when this process stops. ' +
				'Set GOOGLE_CLOUD_PROJECT to keep them in Firestore.'
		);
	}

	return congress;
}

/** Test seam, as `setSocialHistory`. */
export function setCongressHistory(next: CongressHistory | undefined): void {
	congress = next;
}

let screenColumns: ScreenColumnsHistory | undefined;

/**
 * The screener's column backup, on the same driver as the other four, for the
 * same reason: one database. With memory, a restart starts the columns cold —
 * an hour of dashes while the first pass runs, as before there was a backup —
 * and nothing a reader owned is lost.
 */
export function screenColumnsHistory(): ScreenColumnsHistory {
	if (screenColumns) return screenColumns;

	const config = historyConfig();
	screenColumns = config.driver === 'firestore' ? firestoreScreenColumns() : memoryScreenColumns();

	if (config.driver === 'memory') {
		console.warn(
			'[meridian] screener columns are backed up in memory: a restart starts them cold. ' +
				'Set GOOGLE_CLOUD_PROJECT to keep them in Firestore.'
		);
	}

	return screenColumns;
}

/** Test seam, as `setSocialHistory`. */
export function setScreenColumnsHistory(next: ScreenColumnsHistory | undefined): void {
	screenColumns = next;
}

let scrapeRuns: ScrapeRunsHistory | undefined;

/**
 * The daily scrape's runs, on the same driver as the other five, for the same
 * reason: one database. With memory, a restart forgets the runs.
 */
export function scrapeRunsHistory(): ScrapeRunsHistory {
	if (scrapeRuns) return scrapeRuns;

	const config = historyConfig();
	scrapeRuns = config.driver === 'firestore' ? firestoreScrapeRuns() : memoryScrapeRuns();

	if (config.driver === 'memory') {
		console.warn(
			'[meridian] scrape runs are in-memory: they reset when this process stops. ' +
				'Set GOOGLE_CLOUD_PROJECT to keep them in Firestore.'
		);
	}

	return scrapeRuns;
}

/** Test seam, as `setSocialHistory`. */
export function setScrapeRunsHistory(next: ScrapeRunsHistory | undefined): void {
	scrapeRuns = next;
}

let splits: SplitsHistory | undefined;

/**
 * The kept splits, on the same driver as the others. With memory, a restart
 * forgets the splits the calendar no longer lists, and stored sessions from
 * before them — which the memory driver does not keep across a restart either
 * — are not read.
 */
export function splitsHistory(): SplitsHistory {
	if (splits) return splits;
	splits = historyConfig().driver === 'firestore' ? firestoreSplits() : memorySplits();
	return splits;
}

/** Test seam, as `setSocialHistory`. */
export function setSplitsHistory(next: SplitsHistory | undefined): void {
	splits = next;
}
