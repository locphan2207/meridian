/**
 * Where a name's Notes tab is: `/terminal/AAPL?tab=notes`, with `&note=<id>`
 * to highlight one note. The terminal reads it (`domain/drawerTabs.ts`).
 */
export function notesHref(symbol: string, noteId?: string): string {
	const query = new URLSearchParams({ tab: 'notes' });
	if (noteId) query.set('note', noteId);
	return `/terminal/${encodeURIComponent(symbol.toUpperCase())}?${query}`;
}
