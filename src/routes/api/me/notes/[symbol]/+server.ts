/**
 * `/api/me/notes/{SYMBOL}` — one name's notes.
 *
 * `GET` answers them newest first (`ApiSymbolNotes`); a name with none is an
 * empty list, and a reader without Plus is a 402 before anything is read. `POST` takes `{ text, about, price?, basis?, meridian? }` and
 * answers the note as saved, with the `id` and `writtenAt` the server set.
 * Signed out is a 401; a malformed symbol a 404; a body `domain/notes.ts`
 * refuses, or a 101st note, a 422 naming the field. A write pays
 * `checkRevoked` in `hooks.server.ts`, as every write under `/api/me` does.
 * `DELETE` removes every note on the name, whatever the plan — the account
 * page's way to clear what Plus kept without showing it — 204, or a 404 when
 * there were none.
 */

import type { ApiNote, ApiSymbolNotes } from '$lib/data/api';
import { accountFailure, createNote, deleteSymbolNotes, privateJson, readBody, readSymbolNotes } from '$lib/server/accounts';
import { recordServerEvent } from '$lib/server/metrics';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async (event) => {
	try {
		const notes = await readSymbolNotes(event.locals.session, event.params.symbol);
		return privateJson(notes satisfies ApiSymbolNotes);
	} catch (e) {
		return accountFailure(e);
	}
};

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<unknown>(event.request);
		const note = await createNote(event.locals.session, event.params.symbol, body);
		recordServerEvent(event.locals, 'notes.create');
		return privateJson(note satisfies ApiNote, 201);
	} catch (e) {
		return accountFailure(e);
	}
};

export const DELETE: RequestHandler = async (event) => {
	try {
		await deleteSymbolNotes(event.locals.session, event.params.symbol);
		recordServerEvent(event.locals, 'notes.delete');
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
