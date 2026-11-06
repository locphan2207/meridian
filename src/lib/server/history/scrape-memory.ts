/**
 * The daily scrape's runs in the process, for development and tests — and,
 * as for every dataset in this store, allowed in production: there a restart
 * forgets the runs, and nothing a reader owned is lost. `durable: false` says
 * so. `runs` is for tests; the port itself has no read.
 */

import type { ScrapeRun } from '$lib/domain/scrape';
import type { ScrapeRunsHistory } from './ports';

export function memoryScrapeRuns(): ScrapeRunsHistory & { runs: Map<string, ScrapeRun> } {
	const runs = new Map<string, ScrapeRun>();
	return {
		name: 'memory',
		durable: false,
		runs,

		async put(run) {
			runs.set(run.date, structuredClone(run));
		}
	};
}
