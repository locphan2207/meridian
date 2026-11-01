/**
 * Congressional filings in the process, for development and tests.
 *
 * Gone when the process stops, and allowed to be — see `ports.ts`. It stores
 * the packed documents the Firestore driver writes (`packMonth` and the rest,
 * in `domain/congressArchive.ts`) and reads them back through the same
 * unpacking, so a row the compact format cannot carry is lost here too rather
 * than only in production. It reports `durable: false`.
 */

import {
	packLedger,
	packMember,
	packMemberYear,
	packMonth,
	readableDoc,
	unpackFiling,
	unpackLedger,
	unpackMember,
	unpackMemberYear,
	unpackMonth
} from '$lib/domain/congressArchive';
import type { CongressHistory } from './ports';

export function memoryCongress(): CongressHistory {
	const docs = new Map<string, Record<string, unknown>>();
	const get = (path: string) => {
		const d = docs.get(path);
		return d ? structuredClone(d) : undefined;
	};
	const live = <T extends { expireAt: number }>(doc: T | null) => (doc && readableDoc(doc, Date.now()) ? doc : null);
	const put = (path: string, doc: object) => docs.set(path, structuredClone(doc) as Record<string, unknown>);

	return {
		name: 'memory',
		durable: false,

		async ledger() {
			return unpackLedger(get('congressLedger/house'));
		},
		async putLedger(ledger) {
			put('congressLedger/house', packLedger(ledger));
		},

		async filing(id) {
			return live(unpackFiling(get(`congressFilings/${id}`)));
		},
		async month(month) {
			return live(unpackMonth(get(`congressMonths/${month}`)));
		},
		async memberYear(member, year) {
			return live(unpackMemberYear(get(`congressMemberYears/${member}-${year}`)));
		},
		async member(id) {
			return live(unpackMember(get(`congressMembers/${id}`)));
		},

		async putFilings(filings) {
			for (const f of filings) put(`congressFilings/${f.id}`, f);
		},
		async putPacks({ months, memberYears, members }) {
			for (const m of months) put(`congressMonths/${m.month}`, packMonth(m));
			for (const y of memberYears) put(`congressMemberYears/${y.member}-${y.year}`, packMemberYear(y));
			for (const m of members) put(`congressMembers/${m.member.id}`, packMember(m));
		}
	};
}
