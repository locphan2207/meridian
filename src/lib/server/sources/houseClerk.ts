/**
 * The Clerk of the U.S. House — financial disclosure filings.
 *
 * Two reads, both keyless static files on `disclosures-clerk.house.gov`:
 *
 * - **`public_disc/financial-pdfs/{YEAR}FD.zip`**: the year's index, one
 *   `<Member>` per filing in `{YEAR}FD.xml` (the zip's other entry is a
 *   tab-separated twin, not read). `Year` is the *reporting* year, so an
 *   annual report filed in May and a PTR filed in January for December's
 *   trades sit in the previous year's index. The file is regenerated about
 *   daily and answers an `ETag` and a `Last-Modified`, so `houseIndex` takes
 *   the last ones and a run that finds nothing new costs one conditional GET
 *   and no body.
 * - **`public_disc/ptr-pdfs/{YEAR}/{DocID}.pdf`**: one Periodic Transaction
 *   Report. `ptrItems` turns it into positioned text items for
 *   `domain/houseReport.ts`, which reads them into rows. A paper filing (a
 *   scan with no text layer, `isElectronicPtr` false) is refused here rather
 *   than fetched for nothing: it is never transcribed.
 * - **`public_disc/financial-pdfs/{YEAR}/{DocID}.pdf`**: one annual Financial
 *   Disclosure Report or an amendment to one (index types `O` and `A`), the
 *   same generator. `annualItems` turns it into items for
 *   `domain/houseAnnual.ts`, which reads its Schedule A; a paper report
 *   (`isElectronicAnnual` false) is refused in the same way. Measured 1
 *   November 2026: all 560 annuals and amendments of the 2025 index answered
 *   200 from this path (the PTR path answers 404 for them), median 114 KB,
 *   the largest 1.0 MB and 125 pages.
 *
 * ## Why pdfjs, and only here
 *
 * The rows are read by *position* — the column a string starts in, the line
 * it sits on (`domain/houseReport.ts` says why a text layout loses rows).
 * `pdfjs-dist` gives every string with its page and coordinates and is pure
 * JavaScript, so it runs in the server with no native binary. Its legacy
 * Node build is imported lazily by this file alone, for text: nothing is
 * rendered, so the canvas package it can use for drawing is not needed. The
 * domain never imports it — its tests run on saved item arrays.
 *
 * ## Failures
 *
 * Every request passes the Clerk's gate in `http.ts` (two in flight, two
 * starts a second, a cool-down on a 403 or 429) and fails with the status
 * and words it met. A body that is not a PDF pdfjs can open is a 502 in the
 * same shape: the host answered, with something that is not the filing.
 */

import { isElectronicPtr } from '$lib/domain/congress';
import { isElectronicAnnual } from '$lib/domain/houseAnnual';
import type { TextItem } from '$lib/domain/houseReport';
import { isoDate, upstream, upstreamTagged, UpstreamError } from '../http';
import { unzipEntry } from '../zip';

const BASE = 'https://disclosures-clerk.house.gov/public_disc';
const SOURCE = 'house-clerk';

/** The 2026 index zip is 65 KB and its XML 490 KB; a yearly file is far under these. */
const INDEX_ZIP_LIMIT = 10_000_000;
const INDEX_XML_LIMIT = 50_000_000;
/** The mean PTR is 95 KB; the 722-row one is a few MB. */
const PDF_LIMIT = 30_000_000;

/** One filing as the yearly index lists it. */
export interface HouseIndexEntry {
	/** Surname as filed — `Bresnahan`. */
	last: string;
	/** Given name as filed, with any middle initial — `William P.`. */
	first?: string;
	prefix?: string;
	suffix?: string;
	/** `P` periodic transaction report, `O` annual, `A` amended annual, … */
	filingType: string;
	/** State and district as filed — `CA31`, `AK00`. Absent where the index leaves it empty. */
	stateDst?: string;
	/** The reporting year, which is the year in the PDF's path. */
	year: number;
	/** `YYYY-MM-DD`. */
	filed: string;
	docId: string;
}

export interface HouseIndex {
	entries: HouseIndexEntry[];
	/**
	 * `<Member>` blocks missing a field a filing cannot be found without —
	 * in practice withdrawn (`W`) filings the Clerk lists with an empty
	 * `<FilingDate />`. Skipped, and counted.
	 */
	unreadable: number;
}

export type HouseIndexRead =
	| ({ notModified: false; etag?: string; lastModified?: string } & HouseIndex)
	| { notModified: true };

/** A reporting year the Clerk could hold an index for. Anything else is refused, not clamped. */
function checkYear(year: number): void {
	if (!Number.isInteger(year) || year < 2008 || year > 2100) {
		throw new UpstreamError(SOURCE, 404, `${SOURCE}: no index for year ${year}`);
	}
}

export const indexUrl = (year: number) => `${BASE}/financial-pdfs/${year}FD.zip`;
export const ptrUrl = (year: number, docId: string) => `${BASE}/ptr-pdfs/${year}/${docId}.pdf`;
export const annualUrl = (year: number, docId: string) => `${BASE}/financial-pdfs/${year}/${docId}.pdf`;

/** What an earlier read of an index answered, to make the next one conditional. */
export interface IndexValidators {
	etag?: string;
	lastModified?: string;
}

/**
 * One reporting year's index, or `{ notModified: true }` when it has not
 * changed since `validators` were answered. Both are sent: the Clerk's server
 * honours `If-Modified-Since` and ignores `If-None-Match` (measured 1 November
 * 2026), and the ETag costs nothing to send in case that changes. The `etag`
 * and `lastModified` answered are the ones to send next time.
 */
export async function houseIndex(year: number, validators: IndexValidators = {}): Promise<HouseIndexRead> {
	checkYear(year);
	const answer = await upstreamTagged<Buffer>(indexUrl(year), {
		source: SOURCE,
		accept: 'binary',
		maxBytes: INDEX_ZIP_LIMIT,
		timeoutMs: 30_000,
		...(validators.etag ? { etag: validators.etag } : {}),
		...(validators.lastModified ? { modifiedSince: validators.lastModified } : {})
	});
	if (answer.notModified) return answer;
	let xml: string;
	try {
		xml = unzipEntry(answer.body, `${year}FD.xml`, INDEX_XML_LIMIT).toString('utf8');
	} catch (e) {
		throw new UpstreamError(SOURCE, 502, `${SOURCE} index ${year}: ${(e as Error).message}`);
	}
	return { notModified: false, etag: answer.etag, lastModified: answer.lastModified, ...parseHouseIndex(xml) };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
	return text
		.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e])
		.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
		.replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
		.trim();
}

/**
 * `{YEAR}FD.xml` → entries. The file is a flat list of `<Member>` elements of
 * plain text fields, so it is read with a pattern rather than a DOM. A block
 * missing its name, type, year, date or `DocID` is not guessed at: it is
 * skipped and counted in `unreadable`.
 */
export function parseHouseIndex(xml: string): HouseIndex {
	const entries: HouseIndexEntry[] = [];
	let unreadable = 0;
	for (const [, block] of xml.matchAll(/<Member>([\s\S]*?)<\/Member>/g)) {
		const field = (name: string): string | undefined => {
			const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(block);
			const v = m ? decode(m[1]) : '';
			return v || undefined;
		};
		const last = field('Last');
		const first = field('First');
		const filingType = field('FilingType');
		const year = Number(field('Year'));
		const filed = isoDate(field('FilingDate'));
		const docId = field('DocID');
		if (!last || !filingType || !Number.isInteger(year) || !filed || !docId || !/^\d+$/.test(docId)) {
			unreadable++;
			continue;
		}
		const entry: HouseIndexEntry = {
			last,
			filingType,
			year,
			filed,
			docId
		};
		if (first) entry.first = first;
		const stateDst = field('StateDst');
		if (stateDst) entry.stateDst = stateDst;
		const prefix = field('Prefix');
		const suffix = field('Suffix');
		if (prefix) entry.prefix = prefix;
		if (suffix) entry.suffix = suffix;
		entries.push(entry);
	}
	return { entries, unreadable };
}

/* ---- One PTR ------------------------------------------------------------ */

/** An electronic PTR's text items. A paper filing's `DocID` is refused with a 404. */
export async function ptrItems(year: number, docId: string): Promise<TextItem[]> {
	checkYear(year);
	if (!isElectronicPtr(docId)) {
		throw new UpstreamError(SOURCE, 404, `${SOURCE}: ${docId} is not an electronic PTR`);
	}
	return readPdf(ptrUrl(year, docId), docId);
}

/* ---- One annual report ---------------------------------------------------- */

/** An electronic annual report's (or amendment's) text items. A paper report's `DocID` is refused with a 404. */
export async function annualItems(year: number, docId: string): Promise<TextItem[]> {
	checkYear(year);
	if (!isElectronicAnnual(docId)) {
		throw new UpstreamError(SOURCE, 404, `${SOURCE}: ${docId} is not an electronic annual report`);
	}
	return readPdf(annualUrl(year, docId), docId);
}

/** One filing's PDF through the Clerk's gate, as text items; a body pdfjs cannot open is a 502. */
async function readPdf(url: string, docId: string): Promise<TextItem[]> {
	const pdf = await upstream<Buffer>(url, {
		source: SOURCE,
		accept: 'binary',
		maxBytes: PDF_LIMIT,
		timeoutMs: 30_000
	});
	try {
		return await pdfItems(pdf);
	} catch (e) {
		throw new UpstreamError(SOURCE, 502, `${SOURCE} ${docId}: not a readable PDF (${(e as Error).message})`);
	}
}

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let loading: Promise<PdfJs> | undefined;

/**
 * pdfjs, loaded on first use. Its worker module is imported first, which
 * hands the library its parser in-process (`globalThis.pdfjsWorker`) rather
 * than leaving it to resolve a worker file by path at run time — a path a
 * bundler may have moved.
 */
function pdfjs(): Promise<PdfJs> {
	loading ??= (async () => {
		await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
		return import('pdfjs-dist/legacy/build/pdf.mjs');
	})();
	return loading;
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * A PDF's text layer as items, pages in order: the 1-based page, and x and y
 * in points from the page's left and *top* edges, so y grows down the page as
 * the eye reads it. Empty strings are dropped. The
 * generator writes small capitals as their capital followed by NUL padding
 * (`F\0\0\0\0\0 S\0…: New` for "Filing Status: New"); a NUL is not text, so
 * it is removed here, and the domain matches labels on what is left.
 */
export async function pdfItems(bytes: Uint8Array): Promise<TextItem[]> {
	const lib = await pdfjs();
	const doc = await lib.getDocument({
		// pdfjs takes ownership of the buffer it is given, so it gets a copy.
		data: new Uint8Array(bytes),
		isEvalSupported: false,
		disableFontFace: true,
		useSystemFonts: false,
		verbosity: 0
	}).promise;
	try {
		const items: TextItem[] = [];
		for (let p = 1; p <= doc.numPages; p++) {
			const page = await doc.getPage(p);
			const top = page.view[3];
			const left = page.view[0];
			const content = await page.getTextContent();
			for (const item of content.items) {
				if (!('str' in item)) continue;
				const text = item.str.replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
				if (!text) continue;
				items.push({ page: p, x: round(item.transform[4] - left), y: round(top - item.transform[5]), text });
			}
			page.cleanup();
		}
		return items;
	} finally {
		await doc.destroy();
	}
}
