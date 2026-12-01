import { exportAccount } from '$lib/data/account';
import type { ApiError } from '$lib/data/api';
import { isApiError } from '$lib/data/api';
import { doneLine, exportFileName, fileDate, listCsv, listCsvName } from '$lib/domain/accountExport';

/**
 * Download your data (design/account.md §7, #326), shared by the Your data
 * row and the avatar menu's item, so either one starts the same download and
 * the row says what the last one held wherever it was started.
 *
 * One read of `GET /api/me/export`, saved as `meridian-account-YYYY-MM-DD.json`
 * on the reader's date. The CSV per list (Decision 10) is built from that same
 * body and offered beside the done line, one link a list, rather than saved
 * with the JSON: a page that saves several files from one click is asked by
 * the browser whether to allow multiple downloads, and a reader who wanted the
 * JSON would meet a permission prompt for files they did not ask for. Building
 * them here costs no second request and no dependency.
 *
 * Saving is the one outside system this module touches: an object URL and an
 * anchor's `download`, revoked once the browser has taken it.
 */

export interface SavedCsv {
	fileName: string;
	text: string;
}

function save(fileName: string, text: string, type: string): void {
	const url = URL.createObjectURL(new Blob([text], { type }));
	const a = document.createElement('a');
	a.href = url;
	a.download = fileName;
	a.rel = 'noopener';
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 0);
}

class AccountExportState {
	busy = $state(false);
	/**
	 * Whose account the last download was, so a later sign-in to another
	 * account in the same tab is never shown the first one's done line.
	 */
	owner = $state<string>();
	/** The last download's done line, absent until one has finished. */
	done = $state<string>();
	/** One CSV a list, from the last download. */
	csvs = $state<SavedCsv[]>([]);
	/** The last attempt's failure, status kept; cleared by the next attempt. */
	failure = $state<ApiError>();

	/** Saves the export; false when it failed, and `failure` says why. */
	async download(): Promise<boolean> {
		if (this.busy) return false;
		this.busy = true;
		this.failure = undefined;

		const result = await exportAccount();
		this.busy = false;
		if (isApiError(result)) {
			this.failure = result;
			return false;
		}

		const date = fileDate(result.exportedAt);
		const fileName = exportFileName(date);
		save(fileName, `${JSON.stringify(result, null, 2)}\n`, 'application/json');
		this.owner = result.user.uid;
		this.done = doneLine(fileName, result);
		this.csvs = result.lists.map((list) => ({
			fileName: listCsvName(list, date),
			text: listCsv(list)
		}));
		return true;
	}

	saveCsv(csv: SavedCsv): void {
		save(csv.fileName, csv.text, 'text/csv');
	}
}

export const accountExport = new AccountExportState();
