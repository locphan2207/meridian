/**
 * The daily scrape's latest run in the process, for development and tests —
 * and, as for every dataset in this store, allowed in production: there a
 * restart forgets the run, the schedule finds no header and runs again, and
 * nothing a reader owned is lost. `durable: false` says so. `docs` is for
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

		async header(targetId) {
			const h = docs.get(headerId(targetId));
			return h ? (structuredClone(h) as ScrapeHeader) : null;
		},

		async deletePartsFrom(targetId, from) {
			for (const [id, doc] of docs) {
				if ('part' in doc && doc.targetId === targetId && doc.part >= from) docs.delete(id);
			}
		}
	};
}
