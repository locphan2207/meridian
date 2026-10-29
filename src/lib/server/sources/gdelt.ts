/**
 * GDELT — the 15-minute Global Knowledge Graph files.
 *
 * Two reads, both keyless static files on `data.gdeltproject.org`:
 *
 * - **`gdeltv2/lastupdate.txt`**: three lines naming the newest files. Only
 *   the GKG line is read, for the newest slot.
 * - **`gdeltv2/{YYYYMMDDHHMM00}.gkg.csv.zip`**: one slot's articles. 3–5 MB
 *   zipped, ~16 MB unzipped, ~1,250 rows. Read whole, reduced by the caller,
 *   never cached: each is read once by the scheduled run and by nothing else.
 *
 * GDELT's *search* API is not used, deliberately. It allows about one request
 * every five seconds per address, and production reaches every upstream from
 * one address — see `domain/newsArchive.ts`. The files have no such limit.
 *
 * ## A 404 is an answer
 *
 * A file can 404 for some minutes after `lastupdate.txt` names it, and a slot
 * GDELT skipped never appears at all. Neither is a failure of the host, so
 * `slotFile` answers `null` for it and the caller decides what the slot means
 * (late, or a gap). Anything else — a 5xx, a timeout — throws, keeps its
 * status and its words, and the run stops rather than recording a gap for a
 * file that exists.
 *
 * The URLs `lastupdate.txt` lists are `http://`, which redirects to `https://`;
 * the files are asked for over https by name directly.
 */

import { newestListed, slotKey } from '$lib/domain/gkg';
import { upstream, UpstreamError } from '../http';
import { unzipFirst } from '../zip';

const BASE = 'https://data.gdeltproject.org/gdeltv2';

/** Above the largest file seen (5.1 MB on 28 October 2026), with room to grow. */
const ZIP_LIMIT = 30_000_000;

/** The newest slot GDELT lists, or `undefined` if the list names none. */
export async function newestSlot(): Promise<number | undefined> {
	const text = await upstream<string>(`${BASE}/lastupdate.txt`, { source: 'gdelt', accept: 'text' });
	return newestListed(text);
}

/** One slot's GKG file as text, or `null` when GDELT does not have it (yet). */
export async function slotFile(slot: number): Promise<string | null> {
	try {
		const zip = await upstream<Buffer>(`${BASE}/${slotKey(slot)}.gkg.csv.zip`, {
			source: 'gdelt',
			accept: 'binary',
			maxBytes: ZIP_LIMIT,
			timeoutMs: 60_000
		});
		return unzipFirst(zip).toString('utf8');
	} catch (e) {
		if (e instanceof UpstreamError && e.status === 404) return null;
		throw e;
	}
}
