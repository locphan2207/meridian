import { redirect } from '@sveltejs/kit';
import { terminal } from '$lib/state/terminal.svelte';

/**
 * `/terminal/AAPL/earnings`: the terminal with its Earnings tab open — the
 * address the earnings share card prints and Copy link copies (#270).
 *
 * The tab is view state, not a route (`terminal.tab`, kept across a symbol
 * switch), so this selects it and hands over to the terminal's own address.
 * The pages render in the browser only, so this runs there, before the
 * terminal page reads the tab.
 *
 * The query rides along, so Stripe's cancel_url (`…/earnings?checkout=closed`,
 * #364) still reaches the terminal with its marker.
 */
export function load({ params, url }) {
	terminal.selectTab('earnings', { track: false });
	redirect(307, `/terminal/${encodeURIComponent(params.symbol.toUpperCase())}${url.search}`);
}
