import Bank from 'phosphor-svelte/lib/Bank';
import ChartLine from 'phosphor-svelte/lib/ChartLine';
import Funnel from 'phosphor-svelte/lib/Funnel';
import Layout from 'phosphor-svelte/lib/Layout';
import ListBullets from 'phosphor-svelte/lib/ListBullets';

/**
 * The app's four top-level views, drawn by both the top bar and the phone's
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
 * a different view.
 *
 * The watchlist is not here. It is not a view but the rail beside every view:
 * at desk width it is always on screen, and below 1280 it is a toggle that opens
 * over whatever page is showing. Both bars draw that toggle with
 * `WATCHLIST_ICON`.
 */
export interface Destination {
	label: string;
	short: string;
	href: string;
	/** A pathname starting with this is "on" the view. */
	match: string;
	icon: typeof ChartLine;
}

/**
 * The watchlist's one icon, wherever it is a button. `ListBullets` rather than
 * `List`: a hamburger reads as "menu", and the rail is a list of names. The top
 * bar's 1024–1279 toggle used to draw `List` while the bottom bar drew this, so
 * the same rail had two pictures depending on the window's width.
 */
export const WATCHLIST_ICON = ListBullets;

/** The terminal link carries the selected symbol, so leaving and coming back
 *  returns you to the same name. */
export function destinations(symbol: string): Destination[] {
	return [
		{ label: 'Terminal', short: 'Terminal', href: `/terminal/${symbol}`, match: '/terminal', icon: ChartLine },
		{ label: 'Market map', short: 'Map', href: '/map', match: '/map', icon: Layout },
		{ label: 'Macro', short: 'Macro', href: '/macro', match: '/macro', icon: Bank },
		{ label: 'Screener', short: 'Screener', href: '/screener', match: '/screener', icon: Funnel }
	];
}
