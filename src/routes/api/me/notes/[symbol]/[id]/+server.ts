/**
 * `/api/me/notes/{SYMBOL}/{id}` — one note.
 *
 * `PATCH` takes `{ text }` and nothing else — any other field is a 422 naming
 * it, because what a note records about its moment is kept as saved — and
 * answers the note with `editedAt` set. `DELETE` answers 204; a name's last
 * note takes the name out of `GET /api/me/notes`. Signed out is a 401; a
 * malformed symbol or an unknown id a 404. Both are writes, so both pay
 * `checkRevoked` in `hooks.server.ts`.
 */

import type { ApiNote } from '$lib/data/api';
import { accountFailure, deleteNote, editNote, privateJson, readBody } from '$lib/server/accounts';
import { recordServerEvent } from '$lib/server/metrics';
import type { RequestHandler } from './$types';

export const prerender = false;

export const PATCH: RequestHandler = async (event) => {
	try {
		const body = await readBody<unknown>(event.request);
		const note = await editNote(event.locals.session, event.params.symbol, event.params.id, body);
		recordServerEvent(event.locals, 'notes.edit');
		return privateJson(note satisfies ApiNote);
	} catch (e) {
		return accountFailure(e);
	}
};

export const DELETE: RequestHandler = async (event) => {
	try {
		await deleteNote(event.locals.session, event.params.symbol, event.params.id);
		recordServerEvent(event.locals, 'notes.delete');
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
