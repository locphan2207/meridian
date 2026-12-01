/**
 * `GET /api/me/notes` — every name the reader has notes on: the count and the
 * newest note, the newest name first (`ApiNoteIndex`). For the rail's icon,
 * ⌘K's "Your notes" and the account page's index (`design/notes.md`, §7).
 *
 * Private data: signed out is a 401, and nothing here is ever cached.
 */

import type { ApiNoteIndex } from '$lib/data/api';
import { accountFailure, privateJson, readNoteIndex } from '$lib/server/accounts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async (event) => {
	try {
		return privateJson((await readNoteIndex(event.locals.session)) satisfies ApiNoteIndex);
	} catch (e) {
		return accountFailure(e);
	}
};
