/**
 * The first sheet of an `.xlsx`, as rows of cells — and nothing else.
 *
 * State Street publishes its fund holdings only as a spreadsheet, and a
 * spreadsheet library is a large dependency to take for one sheet of a few
 * hundred rows of text and numbers. An `.xlsx` is a zip of XML parts: the
 * central directory at the end of the archive says where each part is,
 * `inflateRawSync` undoes the compression, and two parts carry everything a
 * table needs — `xl/sharedStrings.xml`, the text, and the first worksheet,
 * which points into it by index.
 *
 * What this deliberately does not do: formulas (a cell's cached value is read,
 * which is what a reader of the file sees), dates (they arrive as serial
 * numbers, and the one date State Street's sheet carries is a string anyway),
 * styles, or any sheet but the first. Each is a reason to reach for a real
 * library, and none of them is in the file this reads.
 *
 * A file that isn't a zip, or a zip without those parts, throws — it is the
 * caller's upstream having changed, and that must surface rather than read as
 * an empty sheet.
 */

import { inflateRawSync } from 'node:zlib';

/** A cell's value: text, a number, or nothing for an empty or error cell. */
export type CellValue = string | number | undefined;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

/** The parts of a zip, by name, still compressed. */
function entries(zip: Buffer): Map<string, () => Buffer> {
	// The end-of-central-directory record is the last 22 bytes, unless the
	// archive carries a trailing comment — so search backwards for it.
	let eocd = -1;
	for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
		if (zip.readUInt32LE(i) === EOCD_SIGNATURE) {
			eocd = i;
			break;
		}
	}
	if (eocd < 0) throw new Error('not a zip archive');

	const count = zip.readUInt16LE(eocd + 10);
	let at = zip.readUInt32LE(eocd + 16);
	const out = new Map<string, () => Buffer>();

	for (let n = 0; n < count; n++) {
		if (zip.readUInt32LE(at) !== CENTRAL_SIGNATURE) throw new Error('corrupt zip directory');
		const method = zip.readUInt16LE(at + 10);
		const size = zip.readUInt32LE(at + 20);
		const nameLen = zip.readUInt16LE(at + 28);
		const extraLen = zip.readUInt16LE(at + 30);
		const commentLen = zip.readUInt16LE(at + 32);
		const local = zip.readUInt32LE(at + 42);
		const name = zip.toString('utf8', at + 46, at + 46 + nameLen);

		out.set(name, () => {
			if (zip.readUInt32LE(local) !== LOCAL_SIGNATURE) throw new Error(`corrupt zip entry ${name}`);
			// The local header's own name and extra lengths, which need not match
			// the directory's copy.
			const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
			const raw = zip.subarray(start, start + size);
			if (method === 0) return raw;
			if (method === 8) return inflateRawSync(raw);
			throw new Error(`zip entry ${name} uses compression method ${method}`);
		});

		at += 46 + nameLen + extraLen + commentLen;
	}

	return out;
}

const XML_ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'"
};

function unescapeXml(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, ref: string) => {
		if (ref[0] === '#') {
			const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
			return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
		}
		return XML_ENTITIES[ref.toLowerCase()] ?? whole;
	});
}

/**
 * The shared-string table. A rich-text string is several `<t>` runs inside
 * one `<si>`, and its text is all of them in order.
 */
function sharedStrings(xml: string): string[] {
	return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(([, si]) =>
		[...si.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(([, t]) => unescapeXml(t)).join('')
	);
}

/** `"C12"` -> 2, the zero-based column. */
function columnOf(ref: string): number {
	let col = 0;
	for (const ch of ref.replace(/\d+$/, '')) col = col * 26 + (ch.charCodeAt(0) - 64);
	return col - 1;
}

/**
 * Every row of the first worksheet, with each cell at its own column index.
 * Empty rows are kept as empty arrays rather than dropped, so a caller that
 * cares where the header block ends can still see the gap.
 */
export function readFirstSheet(file: Buffer): CellValue[][] {
	const parts = entries(file);
	const sheet = parts.get('xl/worksheets/sheet1.xml');
	if (!sheet) throw new Error('workbook has no first sheet');
	const strings = parts.get('xl/sharedStrings.xml');
	const table = strings ? sharedStrings(strings().toString('utf8')) : [];

	const rows: CellValue[][] = [];
	for (const [, body] of sheet()
		.toString('utf8')
		.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
		const row: CellValue[] = [];
		for (const [, attrs, inner] of (body ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
			const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
			if (!ref || !inner) continue;
			const type = /\bt="(\w+)"/.exec(attrs)?.[1] ?? 'n';
			const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];

			let value: CellValue;
			if (type === 's') value = raw === undefined ? undefined : table[Number(raw)];
			else if (type === 'inlineStr')
				value = [...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(([, t]) => unescapeXml(t)).join('');
			else if (type === 'str') value = raw === undefined ? undefined : unescapeXml(raw);
			else if (type === 'n') value = raw === undefined || raw === '' ? undefined : Number(raw);
			// `b` (boolean) and `e` (error) are not in any file this reads.
			else value = undefined;

			row[columnOf(ref)] = typeof value === 'number' && !Number.isFinite(value) ? undefined : value;
		}
		rows.push(row);
	}
	return rows;
}
