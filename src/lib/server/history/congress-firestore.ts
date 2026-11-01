/**
 * Congressional filings in Firestore.
 *
 * ```
 * congressFilings/{H-20030891}            one filing, every row as read
 * congressMonths/{YYYY-MM}                the feed's pack for one filing month
 * congressMembers/{bioguide}              identity, the member's filings, the latest annual's holdings
 * congressMemberYears/{bioguide}-{YYYY}   one member's rows for one trade year
 * congressLedger/house                    the cursor
 * ```
 *
 * Shapes, sizes and every rule are in `domain/congressArchive.ts`. Every read
 * is one document by id — no query, so no index to declare.
 *
 * ## Writes are wholesale, in order
 *
 * The domain rebuilds each pack from the filings a run touched and this
 * stores the result: filings first, then packs, then the ledger, each group
 * in batches. Not a transaction per document, as `news-firestore.ts` uses,
 * because nothing here is merged in the driver — a rebuilt pack is a function
 * of the filings, and two runs over the same ledger read the same filings and
 * write the same packs. `server/congressIngest.ts` runs one at a time in the
 * process, and the scheduler's runs are twelve hours apart.
 *
 * ## Expiry is Firestore's
 *
 * `expireAt` is a Timestamp on every collection but the ledger — TTL policies
 * act only on that type — and a policy on it deletes a document six months
 * after the newest filing it holds; `deploy/collect-politicians.sh` enables
 * them. Reads filter by it too, because TTL can lag a day.
 *
 * Same deny-all rules and the same Admin SDK client as the other datasets;
 * nothing but this process reads these collections. The connection is a
 * parameter so the driver can be tested against an in-memory stand-in.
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
import { historyConfig } from './config';
import type { CongressHistory } from './ports';

/** The part of the Admin SDK this driver uses. */
export interface CongressFirestore {
	collection(name: string): {
		doc(id: string): {
			get(): Promise<{ data(): Record<string, unknown> | undefined }>;
		};
	};
	batch(): {
		set(ref: unknown, data: Record<string, unknown>): unknown;
		commit(): Promise<unknown>;
	};
}

export interface Connection {
	db: CongressFirestore;
	/** `Timestamp.fromMillis`. */
	timestamp(ms: number): unknown;
}

async function connect(): Promise<Connection> {
	const { projectId } = historyConfig();
	const [{ getApps, initializeApp, applicationDefault }, admin] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/firestore')
	]);
	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return {
		db: admin.getFirestore(app) as unknown as CongressFirestore,
		timestamp: (ms) => admin.Timestamp.fromMillis(ms)
	};
}

const FILINGS = 'congressFilings';
const MONTHS = 'congressMonths';
const MEMBERS = 'congressMembers';
const MEMBER_YEARS = 'congressMemberYears';
const LEDGER = 'congressLedger';
const HOUSE = 'house';

/** Documents per batch: a filing can be ~180 KB, and a commit is capped at 10 MiB. */
const BATCH = 20;

/** A Firestore Timestamp, or a number from an earlier write, as epoch ms. */
function millis(value: unknown): number | undefined {
	if (typeof value === 'number') return value;
	if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
		return (value as { toMillis(): number }).toMillis();
	}
	return undefined;
}

export function firestoreCongress(open: () => Promise<Connection> = connect): CongressHistory {
	let connection: Promise<Connection> | undefined;
	const conn = () => (connection ??= open());

	async function read(collection: string, id: string): Promise<Record<string, unknown> | undefined> {
		const { db } = await conn();
		const raw = (await db.collection(collection).doc(id).get()).data();
		return raw && 'expireAt' in raw ? { ...raw, expireAt: millis(raw.expireAt) } : raw;
	}

	const live = <T extends { expireAt: number }>(doc: T | null) => (doc && readableDoc(doc, Date.now()) ? doc : null);

	/** Writes `docs` in batches, in order; `expireAt` becomes a Timestamp. */
	async function write(docs: { collection: string; id: string; data: Record<string, unknown> }[]): Promise<void> {
		const { db, timestamp } = await conn();
		for (let i = 0; i < docs.length; i += BATCH) {
			const batch = db.batch();
			for (const d of docs.slice(i, i + BATCH)) {
				const data = typeof d.data.expireAt === 'number' ? { ...d.data, expireAt: timestamp(d.data.expireAt) } : d.data;
				batch.set(db.collection(d.collection).doc(d.id), data);
			}
			await batch.commit();
		}
	}

	const plain = (o: object) => JSON.parse(JSON.stringify(o)) as Record<string, unknown>;

	return {
		name: 'firestore',
		durable: true,

		async ledger() {
			return unpackLedger(await read(LEDGER, HOUSE));
		},
		async putLedger(ledger) {
			await write([{ collection: LEDGER, id: HOUSE, data: plain(packLedger(ledger)) }]);
		},

		async filing(id) {
			return live(unpackFiling(await read(FILINGS, id)));
		},
		async month(month) {
			return live(unpackMonth(await read(MONTHS, month)));
		},
		async memberYear(member, year) {
			return live(unpackMemberYear(await read(MEMBER_YEARS, `${member}-${year}`)));
		},
		async member(id) {
			return live(unpackMember(await read(MEMBERS, id)));
		},

		async putFilings(filings) {
			// Through JSON so no `undefined` reaches the SDK, which refuses it.
			await write(filings.map((f) => ({ collection: FILINGS, id: f.id, data: plain(f) })));
		},
		async putPacks({ months, memberYears, members }) {
			await write([
				...memberYears.map((y) => ({ collection: MEMBER_YEARS, id: `${y.member}-${y.year}`, data: plain(packMemberYear(y)) })),
				...months.map((m) => ({ collection: MONTHS, id: m.month, data: plain(packMonth(m)) })),
				...members.map((m) => ({ collection: MEMBERS, id: m.member.id, data: plain(packMember(m)) }))
			]);
		}
	};
}
