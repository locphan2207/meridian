/**
 * Download your data, pure (design/account.md §7, Decision 10).
 *
 * One JSON file, `meridian-account-YYYY-MM-DD.json`, holding the profile, the
 * preferences, every list and every note in the wire's own shapes; and one CSV
 * a list, a header `symbol` and then a symbol a line, in the list's own order.
 * Both are built from the same `ApiAccountExport` body, so a CSV cannot hold a
 * name the JSON does not.
 *
 * **Whose date.** The file's date is the reader's: the day `exportedAt` falls
 * on in the browser's zone (CLAUDE.md, "every time of day on screen follows the
 * reader's clock"), and the browser names the file it saves. The server's own
 * `Content-Disposition` can only name New York's date, since it has no reader's
 * clock; that header is for a direct `GET` (curl, an opened link) and differs
 * from the browser's name only around midnight in a far zone.
 */

import type { ApiAccountExport, ApiList } from '$lib/data/api';
import { readerClock } from './format';

/** The zone the server dates a file in, having no reader's clock. */
export const SERVER_FILE_ZONE = 'America/New_York';

/** `YYYY-MM-DD` of an instant in a zone; the reader's when no zone is given. */
export function fileDate(ms: number, timeZone?: string): string {
	return readerClock(ms, timeZone).date;
}

/** `meridian-account-2026-11-29.json`. */
export function exportFileName(date: string): string {
	return `meridian-account-${date}.json`;
}

/**
 * A list's id as a file-name part: lower case, letters, digits and hyphens,
 * so no id can put a slash, a quote or a dot-dot into a saved file's name.
 */
function slug(id: string): string {
	return (
		id
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'list'
	);
}

/** `meridian-watchlist-2026-11-29.csv`. */
export function listCsvName(list: Pick<ApiList, 'id'>, date: string): string {
	return `meridian-${slug(list.id)}-${date}.csv`;
}

/** RFC 4180: a field with a comma, a quote or a line break is quoted, quotes doubled. */
function csvField(value: string): string {
	return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * A list as CSV: `symbol`, then one symbol a line in the list's order, CRLF
 * line ends (RFC 4180) and a final line end. An empty list is the header alone.
 */
export function listCsv(list: Pick<ApiList, 'symbols'>): string {
	return ['symbol', ...list.symbols].map((s) => `${csvField(s)}\r\n`).join('');
}

/** How many notes the export holds, across every name. */
export function noteCount(data: Pick<ApiAccountExport, 'notes'>): number {
	return data.notes.reduce((sum, name) => sum + name.notes.length, 0);
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** `a`, `a and b`, `a, b and c`. */
function series(parts: string[]): string {
	if (parts.length < 2) return parts.join('');
	return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * The done line, counted from what was exported: "meridian-account-2026-11-29.json
 * · your profile, preferences, 2 lists and 7 notes". A count of none is left
 * out rather than said as zero, so an account without notes reads "your
 * profile, preferences and 1 list".
 */
export function doneLine(fileName: string, data: Pick<ApiAccountExport, 'lists' | 'notes'>): string {
	const parts = ['your profile', 'preferences'];
	if (data.lists.length > 0) parts.push(count(data.lists.length, 'list', 'lists'));
	const notes = noteCount(data);
	if (notes > 0) parts.push(count(notes, 'note', 'notes'));
	return `${fileName} · ${series(parts)}`;
}
