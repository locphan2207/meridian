/**
 * News coverage in the process, for development and tests.
 *
 * Gone when the process stops, and allowed to be — see `ports.ts`. It merges
 * and trims exactly as the Firestore driver does (both call the same functions
 * in `domain/newsArchive.ts`), because a development store where a re-run
 * doubled a company's headlines would teach the wrong thing about production.
 * There is no TTL here; a merge trims what has aged past the window, and reads
 * filter by it regardless.
 */

import {
	mergeCompany,
	mergeSlot,
	type CompanyNews,
	type NewsCursor,
	type SlotPack
} from '$lib/domain/newsArchive';
import type { NewsHistory } from './ports';

export function memoryNews(): NewsHistory {
	let cursor: NewsCursor | null = null;
	const slots = new Map<number, SlotPack>();
	const companies = new Map<string, CompanyNews>();

	return {
		name: 'memory',
		durable: false,

		async cursor() {
			return cursor ? structuredClone(cursor) : null;
		},

		async putCursor(next) {
			cursor = structuredClone(next);
		},

		async mergeSlot(pack) {
			slots.set(pack.slot, mergeSlot(slots.get(pack.slot), structuredClone(pack)));
			// The TTL Firestore would apply, applied on write.
			for (const [slot, p] of slots) if (p.expireAt < pack.read) slots.delete(slot);
		},

		async mergeCompanies(incoming, now) {
			for (const doc of incoming) {
				companies.set(doc.companyId, mergeCompany(companies.get(doc.companyId), structuredClone(doc), now));
			}
			for (const [id, doc] of companies) if (doc.expireAt < now) companies.delete(id);
		},

		async company(companyId) {
			const doc = companies.get(companyId);
			return doc ? structuredClone(doc) : null;
		}
	};
}
