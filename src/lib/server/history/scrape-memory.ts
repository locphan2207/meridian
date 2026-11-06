/**
 * The daily scrape's latest run in the process, for development and tests —
 * and, as for every dataset in this store, allowed in production: there a
 * restart forgets the run until the next morning's, and nothing a reader
 * owned is lost. `durable: false` says so. `docs` is for
 * tests and holds what Firestore would, by document id.
 */

import { headerId, partId, type ScrapeHeader, type ScrapePart } from '$lib/domain/scrape';
import type { ScrapeRunsHistory } from './ports';

export function memoryScrapeRuns(): ScrapeRunsHistory & { docs: Map<string, ScrapePart | ScrapeHeader> } {
	const docs = new Map<string, ScrapePart | ScrapeHeader>();
	return {
		name: 'memory',
		durable: false,
		docs,

		async putPart(part) {
			docs.set(partId(part.targetId, part.part), structuredClone(part));
		},

		async putHeader(header) {
			docs.set(headerId(header.targetId), structuredClone(header));
		},

		async deletePartsFrom(targetId, from) {
			for (const [id, doc] of docs) {
				if ('part' in doc && doc.targetId === targetId && doc.part >= from) docs.delete(id);
			}
		},

		async latest(targetId) {
			const header = (docs.get(headerId(targetId)) as ScrapeHeader | undefined) ?? null;
			if (!header) return { header: null, parts: [] };
			const parts = Array.from({ length: header.parts }, (_, n) => {
				const doc = docs.get(partId(targetId, n)) as ScrapePart | undefined;
				return doc ? structuredClone(doc) : null;
			});
			return { header: structuredClone(header), parts };
		}
	};
}
