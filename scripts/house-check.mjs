/**
 * Live check — the House Clerk's newest electronic PTRs, read and self-checked.
 *
 *   npm run check:house
 *   npm run check:house -- --count=50
 *
 * `domain/houseReport.ts` reads a filing by position, against one generator's
 * template, and its tests run on saved item arrays — which agree with the
 * parser by construction. Only a live read notices the generator changing.
 * So this loads the app's own modules through Vite, reads this year's index
 * (and last year's, which holds January's late PTRs), takes the newest
 * electronic PTRs by filing date, and reads each one. A filing fails when
 * its rows do not equal its `Filing Status` lines, when the filer block does
 * not read, or when the read itself fails.
 *
 * ~22 requests at the Clerk's gate of two a second. Never in CI.
 */

import { createRequire } from 'node:module';

const require = createRequire(new URL('../package.json', import.meta.url));
const { createServer } = require('vite');

const ROOT = new URL('..', import.meta.url).pathname;
const count = Number(process.argv.find((a) => a.startsWith('--count='))?.slice(8) ?? 20);

const server = await createServer({
	configFile: `${ROOT}vite.config.ts`,
	server: { middlewareMode: true },
	logLevel: 'error'
});

let failed = 0;
try {
	const clerk = await server.ssrLoadModule('/src/lib/server/sources/houseClerk.ts');
	const { readHousePtr } = await server.ssrLoadModule('/src/lib/domain/houseReport.ts');
	const { isElectronicPtr } = await server.ssrLoadModule('/src/lib/domain/congress.ts');

	const year = new Date().getUTCFullYear();
	const entries = [];
	for (const y of [year, year - 1]) {
		const index = await clerk.houseIndex(y);
		// Unreadable blocks are the Clerk's own: withdrawn filings listed with no date.
		console.log(`${y}FD.xml: ${index.entries.length} filings (${index.unreadable} listed without a date or id), ETag ${index.etag}`);
		entries.push(...index.entries);
	}

	const ptrs = entries.filter((e) => e.filingType === 'P');
	const paper = ptrs.filter((e) => !isElectronicPtr(e.docId)).length;
	const newest = ptrs
		.filter((e) => isElectronicPtr(e.docId))
		.sort((a, b) => b.filed.localeCompare(a.filed) || b.docId.localeCompare(a.docId))
		.slice(0, count);
	console.log(`${ptrs.length} PTRs listed, ${paper} on paper; reading the newest ${newest.length} electronic\n`);

	let rows = 0;
	let banded = 0;
	for (const e of newest) {
		const who = `${e.filed} ${e.docId} ${e.first ?? ""} ${e.last} (${e.stateDst ?? "no seat"})`;
		try {
			const items = await clerk.ptrItems(e.year, e.docId);
			const ptr = readHousePtr(e.docId, items);
			rows += ptr.read;
			banded += ptr.rows.filter((r) => r.band !== undefined).length;
			const unread = ptr.rows.filter((r) => r.unread).length;
			const ok = ptr.read === ptr.expected && !ptr.filer.unread;
			if (!ok) failed++;
			console.log(
				`  ${ok ? '\x1b[32mok\x1b[0m  ' : '\x1b[31mFAIL\x1b[0m'} ${who}: ${ptr.read}/${ptr.expected} rows` +
					`, ${ptr.pages} pages${unread ? `, ${unread} with an unread field` : ''}` +
					(ptr.filer.unread ? `, filer block unread ${JSON.stringify(ptr.filer.unread)}` : '')
			);
		} catch (err) {
			failed++;
			console.log(`  \x1b[31mFAIL\x1b[0m ${who}: ${err.status ?? ''} ${err.message}`);
		}
	}
	console.log(`\n${newest.length - failed}/${newest.length} filings self-check · ${rows} rows · ${banded} in a band`);
} catch (e) {
	console.error(`\n\x1b[31mThrew:\x1b[0m ${e?.stack ?? e}`);
	failed++;
} finally {
	await server.close();
	process.exit(failed ? 1 : 0);
}
