/**
 * `/api/me/notes/{SYMBOL}` — one name's notes.
 *
 * `GET` answers them newest first (`ApiSymbolNotes`; on Free, the dated preview); a name with none is an
 * empty list. `POST` takes `{ text, about, price?, basis?, meridian? }` and
 * answers the note as saved, with the `id` and `writtenAt` the server set.
 * Signed out is a 401; a malformed symbol a 404; a body `domain/notes.ts`
 * refuses, or a 101st note, a 422 naming the field. A write pays
 * `checkRevoked` in `hooks.server.ts`, as every write under `/api/me` does.
 */

import type { ApiNote, ApiSymbolNotesAnswer } from '$lib/data/api';
import { accountFailure, createNote, privateJson, readBody, readSymbolNotes } from '$lib/server/accounts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async (event) => {
	try {
		const notes = await readSymbolNotes(event.locals.session, event.params.symbol);
		return privateJson(notes satisfies ApiSymbolNotesAnswer);
	} catch (e) {
		return accountFailure(e);
	}
};

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<unknown>(event.request);
		const note = await createNote(event.locals.session, event.params.symbol, body);
		return privateJson(note satisfies ApiNote, 201);
	} catch (e) {
		return accountFailure(e);
	}
};
