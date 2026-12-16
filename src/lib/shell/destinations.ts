import Bank from 'phosphor-svelte/lib/Bank';
import ChartLine from 'phosphor-svelte/lib/ChartLine';
import Funnel from 'phosphor-svelte/lib/Funnel';
import Gavel from 'phosphor-svelte/lib/Gavel';
import Layout from 'phosphor-svelte/lib/Layout';
import ListBullets from 'phosphor-svelte/lib/ListBullets';
import type { PlusFeature } from '$lib/data/api';

/**
 * The app's five top-level views, drawn by both the top bar and the phone's
 * bottom bar.
 *
 * One list, two consumers, so the two bars cannot disagree about what a view is
 * called, which icon stands for it or what counts as being on it. Each bar
 * decides only how to lay them out — the top bar puts the icon beside the label,
 * the bottom bar over it, and the bottom bar uses `short` because a phone has
 * room for one word per tab.
 *
 * The icons, and why these: `Layout` rather than `SquaresFour` for the map,
 * because Phosphor's is a rectangle split into unequal panes, which is what a
 * treemap is, where four equal squares would be a grid — a different picture of
 * a different view. `Gavel` for Congress, rather than `Bank`, which is
 * Macro's: a gavel is the chamber's own mark, and the view is what its
 * members disclosed. It is "Congress" at every width, `label` and `short`
 * alike (#420): it was "Politicians" in the top bar and "Congress" on a phone
 * (eleven characters against five slots at 390px), so a reader who learned
 * one name could not find the other, and "Politicians" promised more than a
 * House-only feed. The route stays `/politicians`. The map is
 * "Map" at every width since #203 (it was "Market map" from 1024 up): the
 * index-fund strip needed the room in the top bar.
 *
 * The watchlist is not here. It is not a view but the rail beside every view:
 * at desk width it is always on screen, and below 1280 it is a toggle before the
 * top bar's logo that opens over whatever page is showing.
 */
export interface Destination {
	label: string;
	short: string;
	href: string;
	/** A pathname starting with this is "on" the view. */
	match: string;
	icon: typeof ChartLine;
	/**
	 * The Meridian Plus feature the view is (#359): the bars mark it PLUS —
	 * a chip beside the word, a dot on the phone's icon — where the reader
	 * lacks it (`plus.locked`). It keeps its place either way.
	 */
	feature?: PlusFeature;
}

/**
 * The watchlist's icon. `ListBullets` rather than `List`: a hamburger reads as
 * "menu", and the rail is a list of names.
 */
export const WATCHLIST_ICON = ListBullets;

/** The terminal link carries the selected symbol, so leaving and coming back
 *  returns you to the same name. */
export function destinations(symbol: string): Destination[] {
	return [
		{ label: 'Terminal', short: 'Terminal', href: `/terminal/${symbol}`, match: '/terminal', icon: ChartLine },
		{ label: 'Map', short: 'Map', href: '/map', match: '/map', icon: Layout },
		{ label: 'Screener', short: 'Screener', href: '/screener', match: '/screener', icon: Funnel },
		{ label: 'Macro', short: 'Macro', href: '/macro', match: '/macro', icon: Bank, feature: 'macro' },
		{ label: 'Congress', short: 'Congress', href: '/politicians', match: '/politicians', icon: Gavel, feature: 'congress' }
	];
}
