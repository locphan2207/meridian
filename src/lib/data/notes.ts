/**
 * The browser's half of `/api/me/notes`: one function per route, each one
 * `fetch` through `account.ts`'s `call`, so a failure is an `ApiError` value
 * with the server's words and status rather than an exception.
 *
 * Signed out every one of these answers 401, which is why
 * `state/notes.svelte.ts` never calls them without an account.
 */

import {
	API,
	type ApiNote,
	type ApiNoteCreate,
	type ApiNoteIndexAnswer,
	type ApiNotePatch,
	type ApiSymbolNotes
} from './api';
import { call } from './account';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const fetchNoteIndex = (signal?: AbortSignal) => call<ApiNoteIndexAnswer>(API.notes(), { signal });

export const fetchNotes = (symbol: string, signal?: AbortSignal) =>
	call<ApiSymbolNotes>(API.symbolNotes(symbol), { signal });

export const postNote = (symbol: string, body: ApiNoteCreate) =>
	call<ApiNote>(API.symbolNotes(symbol), {
		method: 'POST',
		headers: JSON_HEADERS,
		body: JSON.stringify(body)
	});

export const patchNote = (symbol: string, id: string, body: ApiNotePatch) =>
	call<ApiNote>(API.note(symbol, id), {
		method: 'PATCH',
		headers: JSON_HEADERS,
		body: JSON.stringify(body)
	});

/** 204 on success, which `call` answers as `undefined`. */
export const deleteNote = (symbol: string, id: string) => call<void>(API.note(symbol, id), { method: 'DELETE' });

/** Every note on a name, whatever the plan — the account page's delete of what Plus kept. 204 on success. */
export const deleteSymbolNotes = (symbol: string) => call<void>(API.symbolNotes(symbol), { method: 'DELETE' });
