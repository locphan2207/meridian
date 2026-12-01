import { redirect } from '@sveltejs/kit';
import { TABS, terminal, type TabId } from '$lib/state/terminal.svelte';

/**
 * `/terminal/AAPL/notes`: the terminal with its Notes tab open — where a row
 * of the account page's notes index goes (#321), and the address `notesHref`
 * in `domain/notes.ts` spells, as `../earnings` is the Earnings card's.
 *
 * Until the Notes tab is a drawer tab (#318) there is nothing to select and
 * this opens the name on the tab the reader last chose; once `notes` is in
 * `DRAWER_TABS` it is selected here with no change to this file.
 */
export function load({ params }) {
	const notes = 'notes' as TabId;
	if (TABS.includes(notes)) terminal.selectTab(notes);
	redirect(307, `/terminal/${encodeURIComponent(params.symbol.toUpperCase())}`);
}
